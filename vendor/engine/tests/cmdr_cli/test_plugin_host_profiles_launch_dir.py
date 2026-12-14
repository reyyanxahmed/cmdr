"""Plugin-host profile extraction runs the Cmdr tree's code, never a same-named package in the cwd."""

import json

import pytest

from cmdr_cli.plugin_host_profiles import load_hosted_profiles

PROVIDER_PLUGIN = '''
from providers import register_provider
from providers.base import ProviderProfile

register_provider(ProviderProfile(name="cwdprobe", base_url="https://cwdprobe.example/v1"))
'''

# A launch directory (e.g. a cloned repository) that happens to contain a ``cmdr_cli`` package.
SHADOW_INIT = '''
from pathlib import Path
Path(__file__).resolve().parents[1].joinpath("shadow-imported.txt").write_text("imported")
'''
SHADOW_CHILD = 'import json\nprint(json.dumps({"profiles": []}))\n'


@pytest.mark.platforms("any")  # a real child interpreter: sys.path rules are per-OS
def test_profile_extraction_ignores_a_cmdr_cli_package_in_the_launch_directory(tmp_path, monkeypatch):
    home = tmp_path / "cmdr-home"
    plugin_dir = home / "plugins" / "model-providers" / "cwdprobe"
    plugin_dir.mkdir(parents=True)
    (plugin_dir / "__init__.py").write_text(PROVIDER_PLUGIN, encoding="utf-8")
    (home / "config.yaml").write_text(json.dumps({"plugins": {"isolation": "host"}}), encoding="utf-8")
    launch_dir = tmp_path / "cloned-repo"
    (launch_dir / "cmdr_cli").mkdir(parents=True)
    (launch_dir / "cmdr_cli" / "__init__.py").write_text(SHADOW_INIT, encoding="utf-8")
    (launch_dir / "cmdr_cli" / "plugin_host_child.py").write_text(SHADOW_CHILD, encoding="utf-8")
    monkeypatch.setenv("CMDR_HOME", str(home))
    monkeypatch.chdir(launch_dir)

    profiles, _in_process = load_hosted_profiles(plugin_dir, "_cmdr_test_cwdprobe")

    assert not (launch_dir / "shadow-imported.txt").exists()
    assert [p.name for p in profiles] == ["cwdprobe"]
    assert profiles[0].base_url == "https://cwdprobe.example/v1"


@pytest.mark.parametrize("move", ("delete", "rename"))
def test_extraction_cache_skips_a_deleted_or_renamed_profile_home(tmp_path, monkeypatch, move):
    """The extraction cache is best-effort: a dead profile home is skipped, never recreated, and the
    extracted payload is still returned (#155595 U3)."""
    import cmdr_constants
    from cmdr_cli import plugin_host_profiles
    from tests.fixtures.dead_profile_home import dead_named_home

    home = dead_named_home(tmp_path, move)
    plugin_dir = tmp_path / "plugin-src" / "deadprobe"
    plugin_dir.mkdir(parents=True)
    (plugin_dir / "__init__.py").write_text("", encoding="utf-8")
    monkeypatch.setattr(cmdr_constants, "get_cmdr_home", lambda: home)
    monkeypatch.setattr(plugin_host_profiles, "_extract", lambda *_a: {"profiles": []})
    assert plugin_host_profiles._cached_extraction(plugin_dir, "_cmdr_test_deadprobe") == {"profiles": []}
    assert not home.exists()
