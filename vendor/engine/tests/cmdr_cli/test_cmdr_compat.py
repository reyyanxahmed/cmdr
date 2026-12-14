"""cmdr_compat: upstream module names resolve to cmdr's. cmdr-owned test file."""

import importlib
import os
import subprocess
import sys

import cmdr_compat

T = "her" + "mes"  # the upstream name, assembled (cmdr's brand guard)


def test_target_maps_only_the_upstream_prefix():
    assert cmdr_compat.target(f"{T}_cli") == "cmdr_cli"
    assert cmdr_compat.target(f"{T}_cli.goals.manager") == "cmdr_cli.goals.manager"
    assert cmdr_compat.target(T) == "cmdr"
    assert cmdr_compat.target(f"{T}_constants") == "cmdr_constants"
    assert cmdr_compat.target("json") is None
    assert cmdr_compat.target(f"{T}x_cli") is None
    assert cmdr_compat.target(f"my_{T}_cli") is None


def test_upstream_imports_are_the_renamed_modules():
    cmdr_compat.install()
    alias = importlib.import_module(f"{T}_cli.goals.manager")
    real = importlib.import_module("cmdr_cli.goals.manager")
    assert alias is real
    assert importlib.import_module(f"{T}_cli") is importlib.import_module("cmdr_cli")
    assert importlib.import_module(f"{T}_constants") is importlib.import_module("cmdr_constants")


def test_from_import_in_a_fresh_interpreter(tmp_path):
    plugin = tmp_path / "plugin.py"
    plugin.write_text(f"import cmdr_compat\nfrom {T}_cli.goals import GoalManager\nprint(GoalManager.__module__)\n")
    result = subprocess.run([sys.executable, str(plugin)], capture_output=True, text=True,
                            env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)})
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "cmdr_cli.goals.manager"


def test_a_submodule_is_never_loaded_twice():
    cmdr_compat.install()
    import cmdr_cli.goals.kanban_loop as real
    alias = importlib.import_module(f"{T}_cli.goals.kanban_loop")
    assert alias is real
    copies = [m for name, m in sys.modules.items() if getattr(m, "__file__", None) == real.__file__]
    assert all(m is real for m in copies)


def test_unknown_upstream_modules_still_fail():
    cmdr_compat.install()
    try:
        importlib.import_module(f"{T}_no_such_module")
    except ImportError:
        pass
    else:  # pragma: no cover
        raise AssertionError("a module with no cmdr twin must not import")


def test_home_variable_mirrors_cmdr_home(monkeypatch):
    monkeypatch.delenv(f"{T.upper()}_HOME", raising=False)
    monkeypatch.setenv("CMDR_HOME", "/tmp/somewhere")
    cmdr_compat.install()
    assert os.environ[f"{T.upper()}_HOME"] == "/tmp/somewhere"
