"""Sibling launch-home check: _is_routed_home compares through the cmdr_home_key cache.

terminal_backends.local._is_routed_home is named alongside profile_env.is_process_home by
cmdr_constants.pin_process_cmdr_home as a launch-home identity check; both must share the
one identity seam (cmdr_constants.cmdr_home_key), not a raw Path.resolve() round-trip per
call (#145022)."""

import pathlib

import pytest

from cmdr_constants import reset_cmdr_home_key_cache
from terminal_backends.local import _is_routed_home


@pytest.fixture
def resolve_calls(monkeypatch):
    calls = []
    real = pathlib.Path.resolve

    def counting(self, *args, **kwargs):
        calls.append(str(self))
        return real(self, *args, **kwargs)

    monkeypatch.setattr(pathlib.Path, "resolve", counting)
    return calls


def _launch_home(tmp_path, monkeypatch):
    home = tmp_path / "launch"
    home.mkdir()
    monkeypatch.setenv("CMDR_HOME", str(home))
    reset_cmdr_home_key_cache()
    return home


def test_warm_routed_home_comparison_pays_no_syscalls(tmp_path, monkeypatch, resolve_calls):
    home = _launch_home(tmp_path, monkeypatch)
    assert _is_routed_home(home) is False  # cold: resolves populate the resolved-key cache
    resolve_calls.clear()
    for _ in range(3):
        assert _is_routed_home(home) is False
    assert resolve_calls == []
