"""Resolve CMDR_HOME for standalone skill scripts.

Skill scripts may run outside the Cmdr process (system Python, nix env,
CI) where ``cmdr_constants`` is not importable.  This module provides the
same ``get_cmdr_home()`` contract without requiring it on ``sys.path``.

When ``cmdr_constants`` IS available it is used directly so profile
resolution and any future enhancements are picked up automatically.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from cmdr_constants import get_cmdr_home
except (ModuleNotFoundError, ImportError):

    def get_cmdr_home() -> Path:
        """Return the Cmdr home directory (default: ``~/.cmdr``)."""
        val = os.environ.get("CMDR_HOME", "").strip()
        return Path(val) if val else Path.home() / ".cmdr"
