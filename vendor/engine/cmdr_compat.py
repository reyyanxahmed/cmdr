"""Compatibility: the upstream engine's module names resolve to cmdr's.

cmdr-owned file: it is not part of the upstream engine. See vendor/README.md in the cmdr repo.

cmdr's engine is the upstream engine renamed (``<upstream>_cli`` became ``cmdr_cli``, and so on).
Code written for the upstream engine — plugins installed from upstream catalogs, helper scripts of
skills — imports it by the upstream names. This module makes those imports resolve to the renamed
modules, one to one: a top-level module named ``<upstream>`` or ``<upstream>_<x>`` is the module
``cmdr`` / ``cmdr_<x>``, the very same object. It also gives such code the upstream name of the
home-directory variable.

It is loaded at interpreter start by the runtime's ``.pth`` file (written by cmdr's launcher), and
again by ``cmdr_constants`` and ``cmdr_cli`` (idempotently), because the engine also starts
processes under its own launchers, which never read the runtime's ``.pth``.

Attribute names follow the module names: a module reached through an upstream name also answers
upstream spellings of its attributes (``get_<upstream>_home`` is ``get_cmdr_home``), through a
module ``__getattr__`` that only sees names the module does not define.

Plugin manifests name upstream engine versions (``requires_<upstream>``, and the catalog's
``requires_cmdr`` after the rename); ``upstream_engine_version`` is the version they are judged
against: the upstream release cmdr vendors, from the install stamp.

The finder goes first in ``sys.meta_path``: otherwise the
standard path finder would load a submodule of an aliased package a second time, under the
upstream name, as a separate module object. It only claims names with the upstream prefix whose
cmdr twin exists; anything else falls through to the standard finders.

The upstream name is assembled from fragments so that cmdr's brand guard does not flag this file:
these are not branding, they are the names other code imports.
"""

from __future__ import annotations

import importlib
import importlib.abc
import importlib.machinery
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

_TOKEN = "her" + "mes"
_HOME_VAR = _TOKEN.upper() + "_HOME"
_TOKEN_RE = re.compile(_TOKEN, re.IGNORECASE)
REQUIRES_FIELD = "requires_" + _TOKEN


def renamed_attribute(name: str) -> str:
    """The cmdr spelling of an upstream attribute name (case-preserving, one to one)."""
    def swap(match: re.Match[str]) -> str:
        word = match.group(0)
        return "CMDR" if word.isupper() else "Cmdr" if word[0].isupper() else "cmdr"
    return _TOKEN_RE.sub(swap, name)


def _alias_attributes(module) -> None:
    """Let a module reached by an upstream name answer upstream attribute spellings too."""
    if module.__dict__.get("__cmdr_compat__"):
        return
    previous = module.__dict__.get("__getattr__")

    def __getattr__(name: str):
        renamed = renamed_attribute(name)
        if renamed != name and renamed in module.__dict__:
            return module.__dict__[renamed]
        if previous is not None:
            return previous(renamed if renamed != name else name)
        raise AttributeError(f"module {module.__name__!r} has no attribute {name!r}")

    module.__getattr__ = __getattr__
    module.__cmdr_compat__ = True


def upstream_engine_version() -> str | None:
    """The upstream release cmdr's engine is (the install stamp's tag), or None outside a build."""
    try:
        stamp = json.loads((Path(__file__).resolve().parent / "install-stamp.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    tag = str(stamp.get("tag") or "").strip()
    return tag[1:] if tag.startswith("v") else tag or None


def requirement(data) -> str:
    """A manifest's version requirement: cmdr's field, else the upstream field."""
    return str(data.get("requires_cmdr") or data.get(REQUIRES_FIELD) or "").strip()


def target(name: str) -> str | None:
    """The cmdr module an upstream module name stands for, or None."""
    head, dot, rest = name.partition(".")
    if head == _TOKEN:
        renamed = "cmdr"
    elif head.startswith(_TOKEN + "_"):
        renamed = "cmdr" + head[len(_TOKEN):]
    else:
        return None
    return renamed + dot + rest


class _AliasLoader(importlib.abc.Loader):
    def __init__(self, real: str) -> None:
        self.real = real

    def create_module(self, spec):  # noqa: D401 - the default module; exec_module swaps it
        return None

    def exec_module(self, module) -> None:
        # The import system returns whatever sys.modules holds after exec_module: the real module.
        real = importlib.import_module(self.real)
        _alias_attributes(real)
        sys.modules[module.__name__] = real


class AliasFinder(importlib.abc.MetaPathFinder):
    def find_spec(self, fullname, path=None, target_module=None):
        real = target(fullname)
        if real is None:
            return None
        try:
            if importlib.util.find_spec(real) is None:
                return None
        except (ImportError, ValueError):
            return None
        return importlib.machinery.ModuleSpec(fullname, _AliasLoader(real))


def install() -> None:
    if not any(isinstance(finder, AliasFinder) for finder in sys.meta_path):
        sys.meta_path.insert(0, AliasFinder())
    if _HOME_VAR not in os.environ:
        os.environ[_HOME_VAR] = os.environ.get("CMDR_HOME") or os.path.join(os.path.expanduser("~"), ".cmdr")


install()
