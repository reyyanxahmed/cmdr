"""Targeted retry of stale source CLI launchers (``migrate --repair-dangling-shims``)."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.cmdr_cli.bundle_migration_test_support import _fake_bundle_root, _seed_cmdr_home


@pytest.fixture
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    import cmdr_cli.bundle_migration.launchers as launchers_mod
    import cmdr_cli.bundle_migration.shim_repair as repair_mod

    fake_home, home = _seed_cmdr_home(tmp_path, monkeypatch)
    original = launchers_mod._candidate_shim_paths
    # Only ever look at launcher locations inside this test's scratch home.
    monkeypatch.setattr(
        repair_mod,
        "_candidate_shim_paths",
        lambda h, p: [c for c in original(h, p) if str(c).startswith(str(tmp_path))],
    )
    return tmp_path, fake_home, home


def _win_cmd(home: Path, name: str, checkout: Path) -> Path:
    shim = home / "bin" / name
    shim.parent.mkdir(exist_ok=True)
    shim.write_text(
        f"@echo off\r\n\"C:\\python.exe\" -I -c \"sys.path.insert(0, '{checkout}')\" %*\r\n", encoding="utf-8"
    )
    return shim


def _available(_platform: str, _shim: Path) -> None:
    return None


def _repair(home: Path, platform: str, fn=_available):
    from cmdr_cli.bundle_migration.shim_repair import repair_dangling_source_shims

    return repair_dangling_source_shims(cmdr_home=home, platform=platform, cli_available_fn=fn)


def test_locked_windows_cmd_stays_failed_then_unlocked_retry_cleans(env, monkeypatch):
    _, _, home = env
    shim = _win_cmd(home, "cmdr.cmd", home / "cmdr-agent")
    real_unlink = Path.unlink

    def locked(path, *a, **kw):
        if path == shim:
            raise PermissionError("simulated sharing violation")
        return real_unlink(path, *a, **kw)

    with monkeypatch.context() as m:
        m.setattr(Path, "unlink", locked)
        first = _repair(home, "win32")
    assert first.ok is False and first.status == "failed"
    assert str(shim) in (first.error or "") and shim.exists()
    assert any("simulated sharing violation" in w for w in first.warnings)

    second = _repair(home, "win32")
    assert second.ok is True and second.status == "cleaned_dangling_shims"
    assert second.removed_shims == (str(shim),) and not shim.exists()

    third = _repair(home, "win32")
    assert third.ok is True and third.status == "nothing_to_migrate"


def test_healthy_launchers_and_bundle_links_are_never_removed(env):
    tmp_path, fake_home, home = env
    kept_checkout = tmp_path / "kept-checkout"
    kept_checkout.mkdir()
    healthy_cmd = _win_cmd(home, "cmdr.cmd", kept_checkout)
    assert _repair(home, "win32").status == "nothing_to_migrate"
    assert healthy_cmd.exists()

    bundle = _fake_bundle_root(tmp_path)
    (bundle / "bin").mkdir()
    (bundle / "bin" / "cmdr").write_text("#!/bin/sh\n", encoding="utf-8")
    local_bin = fake_home / ".local" / "bin"
    local_bin.mkdir(parents=True)
    os.symlink(bundle / "bin" / "cmdr", local_bin / "cmdr")
    os.symlink(bundle / "bin" / "missing-acp", local_bin / "cmdr-acp")  # a dangling BUNDLE link is not ours
    result = _repair(home, "linux")
    assert result.ok is True and result.status == "nothing_to_migrate"
    assert (local_bin / "cmdr").is_symlink() and (local_bin / "cmdr-acp").is_symlink()


def test_dangling_posix_source_link_is_removed_but_healthy_one_kept(env):
    tmp_path, fake_home, home = env
    local_bin = fake_home / ".local" / "bin"
    local_bin.mkdir(parents=True)
    os.symlink(home / "cmdr-agent" / "venv" / "bin" / "cmdr", local_bin / "cmdr")
    live = tmp_path / "live-checkout" / "venv" / "bin"
    live.mkdir(parents=True)
    (live / "cmdr-acp").write_text("#!/bin/sh\n", encoding="utf-8")
    os.symlink(live / "cmdr-acp", local_bin / "cmdr-acp")

    command = _payload_command(tmp_path)
    result = _repair_posix(home, command.parent)
    assert result.ok is True and result.status == "cleaned_dangling_shims"
    assert result.removed_shims == (str(local_bin / "cmdr"),)
    assert os.readlink(local_bin / "cmdr") == str(command)
    assert os.readlink(local_bin / "cmdr-acp") == str(live / "cmdr-acp")


def _link(local_bin: Path, name: str, target: Path) -> Path:
    local_bin.mkdir(parents=True, exist_ok=True)
    os.symlink(target, local_bin / name)
    return local_bin / name


def _inspect(tmp_path: Path, home: Path, monkeypatch, platform="linux"):
    import cmdr_cli.bundle_migration.inspect as inspect_mod
    import cmdr_cli.bundle_migration.launchers as launchers_mod
    from cmdr_cli.bundle_migration.inspect import inspect_source_install

    original = launchers_mod._candidate_shim_paths
    monkeypatch.setattr(
        inspect_mod, "_candidate_shim_paths", lambda h, p: [c for c in original(h, p) if str(c).startswith(str(tmp_path))]
    )
    bundle = tmp_path / "Applications" / "cmdr.app" / "Contents" / "Resources" / "agent-payload" / "cmdr-agent"
    bundle = bundle if bundle.is_dir() else _fake_bundle_root(tmp_path)
    return inspect_source_install(home, running_bundle_root=bundle, platform=platform).to_dict()


@pytest.mark.parametrize("case", ["active_unrelated_root_missing_venv", "missing_unrelated_root", "retained_checkout"])
def test_unmanaged_or_retained_targets_are_never_repaired(case, env, monkeypatch):
    tmp_path, fake_home, home = env
    if case == "active_unrelated_root_missing_venv":
        root = tmp_path / "project"
        (root / "src").mkdir(parents=True)  # the project is real and in use; only its venv launcher is gone
    elif case == "missing_unrelated_root":
        root = tmp_path / "gone-project"
    else:
        root = home / "cmdr-agent"
        root.mkdir()  # the managed checkout was kept, so its launcher is not ours to remove
    shim = _link(fake_home / ".local" / "bin", "cmdr", root / "venv" / "bin" / "cmdr")

    report = _inspect(tmp_path, home, monkeypatch)
    assert str(shim) in report["dangling_shims"] and report["repairable_shims"] == []
    result = _repair(home, "linux")
    assert result.ok is True and result.status == "nothing_to_migrate"
    assert shim.is_symlink() and os.readlink(shim) == str(root / "venv" / "bin" / "cmdr")


@pytest.mark.parametrize("venv", ["venv", ".venv"])
def test_managed_missing_target_is_reported_repairable_and_removed(env, monkeypatch, venv):
    tmp_path, fake_home, home = env
    shim = _link(fake_home / ".local" / "bin", "cmdr", home / "cmdr-agent" / venv / "bin" / "cmdr")
    report = _inspect(tmp_path, home, monkeypatch)
    assert report["repairable_shims"] == [str(shim)] and str(shim) in report["dangling_shims"]
    command = _payload_command(tmp_path)
    result = _repair_posix(home, command.parent)
    assert result.ok is True and result.removed_shims == (str(shim),) and os.readlink(shim) == str(command)
    assert _inspect(tmp_path, home, monkeypatch)["repairable_shims"] == []


def test_ownership_requires_own_user_folder(env, tmp_path):
    from cmdr_cli.bundle_migration.launchers import is_repairable_managed_shim

    _, fake_home, home = env
    target = home / "cmdr-agent" / "venv" / "bin" / "cmdr"
    system_like = _link(tmp_path / "usr-local-bin", "cmdr", target)
    assert is_repairable_managed_shim(system_like, home, "linux") is False
    # ~/.local/bin that resolves into another home is not this user's folder.
    other_bin = tmp_path / "otherhome" / ".local" / "bin"
    _link(other_bin, "cmdr", target)
    (fake_home / ".local").mkdir()
    os.symlink(other_bin, fake_home / ".local" / "bin")
    assert is_repairable_managed_shim(fake_home / ".local" / "bin" / "cmdr", home, "linux") is False
    assert _repair(home, "linux").status == "nothing_to_migrate"
    assert (other_bin / "cmdr").is_symlink()


def test_unlink_revalidates_ownership(env):
    from cmdr_cli.bundle_migration.shim_repair import _unlink_stale_shim

    _, fake_home, home = env
    shim = _link(fake_home / ".local" / "bin", "cmdr", home / "cmdr-agent" / "venv" / "bin" / "cmdr")
    (home / "cmdr-agent").mkdir()  # the checkout came back after the scan
    assert _unlink_stale_shim(shim, "linux", home) is None
    assert shim.is_symlink()


def test_unavailable_secondary_cli_does_not_block_main_cli(env):
    _, fake_home, home = env
    local_bin = fake_home / ".local" / "bin"
    venv_bin = home / "cmdr-agent" / "venv" / "bin"
    main = _link(local_bin, "cmdr", venv_bin / "cmdr")
    acp = _link(local_bin, "cmdr-acp", venv_bin / "cmdr-acp")

    command = _payload_command(env[0])
    result = _repair_posix(home, command.parent, lambda _p, s: "no acp launcher" if s.name == "cmdr-acp" else None)
    assert result.ok is False and result.status == "failed"
    assert result.removed_shims == (str(main),) and os.readlink(main) == str(command)
    assert os.readlink(acp) == str(venv_bin / "cmdr-acp")
    assert str(acp) in (result.error or "") and "no acp launcher" in (result.error or "")


def test_renamed_exe_never_overwrites_an_earlier_backup(env, monkeypatch):
    from zipfile import ZipFile

    from cmdr_cli._launchers import _launcher_script

    _, _, home = env
    exe = home / "bin" / "cmdr.exe"
    exe.parent.mkdir()
    with ZipFile(exe, "w") as archive:
        archive.writestr("__main__.py", _launcher_script("cmdr", home / "cmdr-agent", None))
    stale = exe.read_bytes()
    earlier = exe.with_name(f"cmdr.exe.migrated.{os.getpid()}")
    earlier.write_bytes(b"earlier")
    real_unlink = Path.unlink
    monkeypatch.setattr(
        Path, "unlink", lambda path, *a, **kw: (_ for _ in ()).throw(PermissionError("in use")) if path == exe else real_unlink(path, *a, **kw)
    )
    result = _repair(home, "win32")
    assert result.ok is True and not exe.exists()
    assert earlier.read_bytes() == b"earlier"
    assert exe.with_name(f"cmdr.exe.migrated.{os.getpid()}.1").read_bytes() == stale


def test_unproven_bundled_cli_fails_closed_and_keeps_launcher(env):
    _, _, home = env
    shim = _win_cmd(home, "cmdr.cmd", home / "cmdr-agent")
    result = _repair(home, "win32", lambda _p, _s: "alias is off")
    assert result.ok is False and result.status == "failed"
    assert "alias is off" in (result.error or "") and shim.exists()


def test_windows_availability_requires_own_package_alias(monkeypatch, tmp_path):
    import cmdr_cli.gateway_windows_store as store
    import cmdr_platform.resolver.windows_package as pkg
    from cmdr_cli.bundle_migration.shim_repair import bundled_cli_unavailable_reason

    shim = tmp_path / "cmdr.cmd"
    monkeypatch.setenv("LOCALAPPDATA", r"C:\Users\u\AppData\Local")
    monkeypatch.setattr(store, "_alias_name", lambda: "cmdr-canary")
    monkeypatch.setattr(pkg, "package_full_name", lambda _p, _e: None)
    assert "installed Cmdr package" in bundled_cli_unavailable_reason("win32", shim)

    monkeypatch.setattr(pkg, "package_full_name", lambda _p, _e: "Nous.Cmdr_1.2.3.0_x64__abc123")
    seen: list[str] = []
    monkeypatch.setattr(pkg, "alias_present", lambda p: seen.append(p) or False)
    assert "off or missing" in bundled_cli_unavailable_reason("win32", shim)
    monkeypatch.setattr(pkg, "alias_present", lambda p: seen.append(p) or True)
    assert bundled_cli_unavailable_reason("win32", shim) is None
    # The per-package alias folder, never a versioned package folder.
    assert seen[-1].endswith(r"WindowsApps\Nous.Cmdr_abc123\cmdr-canary.exe")


def test_posix_availability_requires_running_payload_launcher(monkeypatch, tmp_path):
    import pm.environments as pm_env
    from cmdr_cli.bundle_migration.shim_repair import bundled_cli_unavailable_reason

    shim = tmp_path / "cmdr"
    monkeypatch.setattr(pm_env, "payload_command_dir", lambda _root: None)
    assert "bundled payload" in bundled_cli_unavailable_reason("darwin", shim)
    payload_bin = tmp_path / "payload-bin"
    payload_bin.mkdir()
    monkeypatch.setattr(pm_env, "payload_command_dir", lambda _root: payload_bin)
    assert "no cmdr launcher" in bundled_cli_unavailable_reason("linux", shim)
    (payload_bin / "cmdr").write_text("#!/bin/sh\n", encoding="utf-8")
    (payload_bin / "cmdr").chmod(0o644)
    assert "not executable" in bundled_cli_unavailable_reason("linux", shim)
    (payload_bin / "cmdr").chmod(0o755)
    assert bundled_cli_unavailable_reason("linux", shim) is None


@pytest.mark.parametrize(
    "argv",
    [
        ["migrate", "--yes", "--json", "--repair-dangling-shims"],
        ["migrate", "--json", "--keep-checkout", "--repair-dangling-shims"],
        ["migrate", "--yes", "--json", "--keep-checkout", "--repair-dangling-shims", "--source-root", "/x"],
        ["migrate", "--yes", "--json", "--keep-checkout", "--repair-dangling-shims", "--force-stop"],
    ],
)
def test_cli_flag_refuses_anything_that_could_reach_full_migration(argv, monkeypatch, capsys):
    import cmdr_cli.bundle_migration.cli as cli_mod
    import cmdr_cli.bundle_migration.shim_repair as repair_mod
    from cmdr_cli.bundle_migration.__main__ import main

    def boom(**_kw):
        raise AssertionError("must not run")

    monkeypatch.setattr(cli_mod, "migrate_from_source", boom)
    monkeypatch.setattr(repair_mod, "repair_dangling_source_shims", boom)
    assert main(argv) == 2
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False and payload["status"] == "refused"


@pytest.mark.parametrize(("ok", "code"), [(True, 0), (False, 1)])
def test_cli_flag_runs_only_the_repair_and_keeps_failure_visible(ok, code, monkeypatch, capsys):
    import cmdr_cli.bundle_migration.cli as cli_mod
    import cmdr_cli.bundle_migration.shim_repair as repair_mod
    from cmdr_cli.bundle_migration.__main__ import main
    from cmdr_cli.bundle_migration.models import MigrationResult

    monkeypatch.setattr(cli_mod, "migrate_from_source", lambda **_kw: pytest.fail("full migration ran"))
    monkeypatch.setattr(
        repair_mod,
        "repair_dangling_source_shims",
        lambda **_kw: MigrationResult(
            ok=ok,
            status="cleaned_dangling_shims" if ok else "failed",
            source_root=None,
            deleted_checkout=False,
            error=None if ok else "Stale CLI launcher(s) still present: x",
        ),
    )
    assert main(["migrate", "--yes", "--json", "--keep-checkout", "--repair-dangling-shims"]) == code
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is ok and payload["deleted_checkout"] is False
    if not ok:
        assert "still present" in payload["error"]


def _payload_command(tmp_path: Path, name: str = "cmdr") -> Path:
    command = tmp_path / "agent-payload" / "bin" / name
    command.parent.mkdir(parents=True, exist_ok=True)
    command.write_text("#!/bin/sh\necho bundled\n", encoding="utf-8")
    command.chmod(0o755)
    return command


def _repair_posix(home: Path, payload_bin: Path, fn=_available):
    from cmdr_cli.bundle_migration.shim_repair import repair_dangling_source_shims

    return repair_dangling_source_shims(
        cmdr_home=home, platform="linux", cli_available_fn=fn, bundled_command_fn=lambda s: payload_bin / s.name
    )


@pytest.mark.parametrize("suffix", [".ps1", ".cmd", ""], ids=["powershell", "cmd", "posix"])
def test_custom_wrapper_mentioning_managed_command_survives_inspection_and_repair(env, monkeypatch, suffix):
    tmp_path, fake_home, home = env
    platform = "win32" if suffix else "linux"
    shim = (home / "bin" if suffix else fake_home / ".local" / "bin") / f"cmdr{suffix}"
    shim.parent.mkdir(parents=True)
    managed = home / "cmdr-agent"
    other = tmp_path / "other-checkout" / "bin" / "cmdr.exe"
    if suffix == ".ps1":
        stale = f'& "{managed}/.cmdr/bin/cmdr.exe" @args\n'
        custom = f'# & "{managed}/venv/Scripts/cmdr.exe" @args\n& "{other}" @args\n'
    elif suffix == ".cmd":
        stale = f'@echo off\n"{managed}/venv/Scripts/cmdr.exe" %*\n'
        custom = f'@echo off\nrem "{managed}/venv/Scripts/cmdr.exe" %*\n"{other}" %*\n'
    else:
        stale = f'#!/bin/sh\nexec "{managed}/.cmdr/bin/cmdr" "$@"\n'
        custom = f'#!/bin/sh\nprintf "%s" "{managed}/.cmdr/bin/cmdr"\nexec /bin/echo custom "$@"\n'
    payload_bin = _payload_command(tmp_path).parent

    def change_wrapper(_platform, path):
        # The launcher changed between the locked scan and the final ownership check.
        path.write_bytes(custom.encode())

    shim.write_bytes(custom.encode())
    shim.chmod(0o755)
    assert _inspect(tmp_path, home, monkeypatch, platform)["repairable_shims"] == []
    result = _repair(home, platform) if suffix else _repair_posix(home, payload_bin)
    assert result.status == "nothing_to_migrate" and shim.read_bytes() == custom.encode()

    shim.write_bytes(stale.encode())
    assert _inspect(tmp_path, home, monkeypatch, platform)["repairable_shims"] == [str(shim)]
    if suffix:
        _repair(home, platform, change_wrapper)
    else:
        _repair_posix(home, payload_bin, change_wrapper)
    assert shim.is_file() and not shim.is_symlink() and shim.read_bytes() == custom.encode()


def test_windows_forwarder_and_minted_cmd_are_repaired(env, monkeypatch):
    from cmdr_cli import _launchers

    tmp_path, _, home = env
    managed = home / "cmdr-agent"
    bin_dir = home / "bin"
    bin_dir.mkdir()
    monkeypatch.setattr(_launchers, "_is_windows", lambda: True)
    monkeypatch.setattr(_launchers, "_load_script_maker", lambda: None)
    monkeypatch.setattr(_launchers, "_store_script_maker", lambda _py: None)
    cmd = _launchers.mint_launcher("cmdr", managed, bin_dir, tmp_path / "Python Tools" / "python.exe", None)
    assert cmd is not None and cmd == bin_dir / "cmdr.cmd"
    ps1 = bin_dir / "cmdr.ps1"
    ps1.write_text(f"& '{managed}/venv/Scripts/cmdr.exe' @args\nexit $LASTEXITCODE\n", encoding="utf-8-sig")
    # Discovery can decode the embedded checkout even in a commented-out .cmd.
    original = cmd.read_bytes()
    cmd.write_bytes(original.replace(b'"', b'rem "', 1) + b'"C:\\other\\cmdr.exe" %*\r\n')
    assert _inspect(tmp_path, home, monkeypatch, "win32")["repairable_shims"] == [str(ps1)]
    cmd.write_bytes(original)
    assert _inspect(tmp_path, home, monkeypatch, "win32")["repairable_shims"] == [str(cmd), str(ps1)]
    assert _repair(home, "win32").removed_shims == (str(cmd), str(ps1))
    assert not cmd.exists() and not ps1.exists()


def test_commented_managed_path_in_working_custom_wrapper_is_never_repaired(env, monkeypatch):
    from cmdr_cli.bundle_migration.launchers import is_repairable_managed_shim

    tmp_path, fake_home, home = env
    working = tmp_path / "working-cmdr"
    working.write_text("#!/bin/sh\necho custom \"$@\"\n", encoding="utf-8")
    working.chmod(0o755)
    shim = fake_home / ".local" / "bin" / "cmdr"
    shim.parent.mkdir(parents=True)
    body = f'#!/bin/sh\n# exec {home}/cmdr-agent/.cmdr/bin/cmdr "$@"\nexec {working} --profile work "$@"\n'
    shim.write_text(body, encoding="utf-8")
    shim.chmod(0o755)
    payload_bin = _payload_command(tmp_path).parent

    assert is_repairable_managed_shim(shim, home, "linux") is False
    assert _inspect(tmp_path, home, monkeypatch)["repairable_shims"] == []
    result = _repair_posix(home, payload_bin)
    assert result.ok is True and result.status == "nothing_to_migrate"
    assert shim.read_bytes() == body.encode() and not shim.is_symlink()


@pytest.mark.parametrize("entry", [".cmdr/bin/cmdr", "venv/bin/cmdr", "venv/bin/python"])
def test_real_managed_wrapper_is_replaced_by_bundled_command(env, monkeypatch, entry):
    tmp_path, fake_home, home = env
    shim = fake_home / ".local" / "bin" / "cmdr"
    shim.parent.mkdir(parents=True)
    managed = home / "cmdr-agent"
    command_line = f"{managed}/{entry}"
    if entry == "venv/bin/python":
        command_line = f'"{managed}/{entry}" "{managed}/cmdr"'
    prefix = "unset PYTHONPATH\nunset PYTHONHOME\n" if entry.startswith("venv/") else ""
    shim.write_text(f'#!/bin/sh\n{prefix}exec {command_line} "$@"\n', encoding="utf-8")
    shim.chmod(0o755)
    command = _payload_command(tmp_path)

    assert _inspect(tmp_path, home, monkeypatch)["repairable_shims"] == [str(shim)]
    result = _repair_posix(home, command.parent)
    assert result.ok is True and result.status == "cleaned_dangling_shims"
    assert shim.is_symlink() and os.readlink(shim) == str(command) and os.access(shim, os.X_OK)


def test_failed_staging_keeps_stale_launcher_then_retry_replaces_it(env, monkeypatch):
    import cmdr_cli.bundle_migration.shim_repair as repair_mod

    tmp_path, fake_home, home = env
    local_bin = fake_home / ".local" / "bin"
    shim = _link(local_bin, "cmdr", home / "cmdr-agent" / "venv" / "bin" / "cmdr")
    command = _payload_command(tmp_path)

    # Symlink creation and the atomic rename are the two real failure points at the new boundary.
    for fault in ("symlink", "replace"):
        def boom(*_a, **_kw):
            raise OSError(95, f"simulated {fault} failure")

        with monkeypatch.context() as m:
            m.setattr(repair_mod.os, fault, boom)
            failed = _repair_posix(home, command.parent)
        assert failed.ok is False and failed.status == "failed" and str(shim) in (failed.error or "")
        assert any(f"simulated {fault} failure" in w for w in failed.warnings)
        # The stale launcher stays as retry evidence and no staged link is left behind.
        assert shim.is_symlink() and os.readlink(shim) == str(home / "cmdr-agent" / "venv" / "bin" / "cmdr")
        assert sorted(p.name for p in local_bin.iterdir()) == ["cmdr"]

    retry = _repair_posix(home, command.parent)
    assert retry.ok is True and retry.status == "cleaned_dangling_shims" and retry.removed_shims == (str(shim),)
    assert os.readlink(shim) == str(command) and sorted(p.name for p in local_bin.iterdir()) == ["cmdr"]
    assert _repair_posix(home, command.parent).status == "nothing_to_migrate"


def test_non_executable_bundled_command_fails_closed(env, tmp_path):
    _, fake_home, home = env
    shim = _link(fake_home / ".local" / "bin", "cmdr", home / "cmdr-agent" / "venv" / "bin" / "cmdr")
    command = _payload_command(tmp_path)
    command.chmod(0o644)
    result = _repair_posix(home, command.parent)
    assert result.ok is False and shim.is_symlink() and os.readlink(shim) != str(command)
    assert len(list(shim.parent.iterdir())) == 1
