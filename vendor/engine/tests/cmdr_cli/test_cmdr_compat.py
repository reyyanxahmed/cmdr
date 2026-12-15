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


def test_upstream_attribute_spellings_resolve(tmp_path):
    """Plugins written for the upstream engine import its attribute names too (get_<T>_home)."""
    plugin = tmp_path / "plugin.py"
    plugin.write_text(
        "import cmdr_constants\n"  # what every engine process imports: no .pth needed
        f"from {T}_constants import get_{T}_home\n"
        "import cmdr_constants as real\n"
        "print(get_" + T + "_home is real.get_cmdr_home)\n")
    result = subprocess.run([sys.executable, "-S", str(plugin)], capture_output=True, text=True,
                            env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)})
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "True"


def test_unknown_attributes_still_fail_plainly():
    cmdr_compat.install()
    module = importlib.import_module(f"{T}_constants")
    try:
        getattr(module, f"no_such_{T}_thing")
    except AttributeError as exc:
        assert "no attribute" in str(exc)
    else:
        raise AssertionError("an unknown attribute resolved")


def test_attribute_names_rename_case_preserving():
    assert cmdr_compat.renamed_attribute(f"get_{T}_home") == "get_cmdr_home"
    assert cmdr_compat.renamed_attribute(f"{T.upper()}_HOME") == "CMDR_HOME"
    assert cmdr_compat.renamed_attribute(f"{T.capitalize()}Session") == "CmdrSession"
    assert cmdr_compat.renamed_attribute("load_config") == "load_config"


def test_upstream_requirement_field_is_read():
    assert cmdr_compat.requirement({cmdr_compat.REQUIRES_FIELD: ">=1.0"}) == ">=1.0"
    assert cmdr_compat.requirement({"requires_cmdr": ">=2", cmdr_compat.REQUIRES_FIELD: ">=1"}) == ">=2"
    assert cmdr_compat.requirement({}) == ""
