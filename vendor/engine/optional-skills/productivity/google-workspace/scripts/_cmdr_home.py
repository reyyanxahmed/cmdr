"""Resolve CMDR_HOME for standalone skill scripts.

Skill scripts may run outside the Cmdr process (e.g. system Python,
nix env, CI) where ``cmdr_constants`` is not importable.  This module
provides the same ``get_cmdr_home()`` and ``display_cmdr_home()``
contracts as ``cmdr_constants`` without requiring it on ``sys.path``.

When ``cmdr_constants`` IS available it is used directly so that any
future enhancements (profile resolution, Docker detection, etc.) are
picked up automatically.  The fallback path replicates the core logic
from ``cmdr_constants.py`` using only the stdlib.

All scripts under ``google-workspace/scripts/`` should import from here
instead of duplicating the ``CMDR_HOME = Path(os.getenv(...))`` pattern.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from cmdr_constants import display_cmdr_home
    from cmdr_constants import get_cmdr_home
except (ModuleNotFoundError, ImportError):

    def get_cmdr_home() -> Path:
        """Return the Cmdr home directory (default: ~/.cmdr).

        Mirrors ``cmdr_constants.get_cmdr_home()``."""
        val = os.environ.get("CMDR_HOME", "").strip()
        return Path(val) if val else Path.home() / ".cmdr"

    def display_cmdr_home() -> str:
        """Return a user-friendly ``~/``-shortened display string.

        Mirrors ``cmdr_constants.display_cmdr_home()``."""
        home = get_cmdr_home()
        try:
            return "~/" + home.relative_to(Path.home()).as_posix()
        except ValueError:
            return str(home)
