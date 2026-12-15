#!/usr/bin/env bash
# Regenerate vendor/engine from the pin: the upstream tree at the pinned commit, renamed to cmdr
# (tools/rebrand.py + tools/brand-exemptions.json), with cmdr's patches (vendor/patches/*.patch)
# applied in order, then the brand-image overlay (vendor/overlay/engine). The result is a pure function of those inputs, so CI can regenerate it and
# compare with what is committed.
#
#   CMDR_ENGINE_SRC=/path/to/upstream/checkout tools/vendor-engine.sh          # regenerate
#   CMDR_ENGINE_SRC=/path/to/upstream/checkout tools/vendor-engine.sh --check  # compare only
#
# The checkout only needs the pinned commit (git fetch --depth 1 origin <commit> is enough).
# Upgrading upstream: change parity/pin.json, run this, fix any patch that no longer applies
# (regenerate it from a worktree with `git format-patch`), run the engine's tests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PIN="$ROOT/parity/pin.json"
OUT="$ROOT/vendor/engine"
PATCHES="$ROOT/vendor/patches"
CHECK=0
[ "${1:-}" = "--check" ] && CHECK=1

SRC="${CMDR_ENGINE_SRC:?set CMDR_ENGINE_SRC to a checkout of the upstream engine}"
COMMIT="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$PIN")"
git -C "$SRC" cat-file -e "${COMMIT}^{commit}" 2>/dev/null || {
  echo "vendor-engine: $SRC does not have the pinned commit $COMMIT (git fetch --depth 1 origin $COMMIT)" >&2
  exit 1
}

WORK="$(mktemp -d "${TMPDIR:-/tmp}/cmdr-engine.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
TREE="$WORK/engine"
mkdir -p "$TREE"

echo "vendor-engine: extracting $COMMIT"
git -C "$SRC" archive "$COMMIT" | tar -x -C "$TREE"

echo "vendor-engine: renaming"
python3 "$ROOT/tools/rebrand.py" --root "$TREE" --apply

for patch in "$PATCHES"/*.patch; do
  [ -e "$patch" ] || continue
  echo "vendor-engine: applying $(basename "$patch")"
  (cd "$TREE" && git apply --whitespace=nowarn "$patch")
done

# Binary brand images (tools/brand-icons.py) replace upstream's artwork file for file: a rename
# cannot change pixels, and binary patches would be opaque.
OVERLAY="$ROOT/vendor/overlay/engine"
if [ -d "$OVERLAY" ]; then
  echo "vendor-engine: applying overlay ($(find "$OVERLAY" -type f | wc -l | tr -d ' ') files)"
  cp -R "$OVERLAY/." "$TREE/"
fi

if [ "$CHECK" = 1 ]; then
  if diff -r -q --strip-trailing-cr -x install-stamp.json -x node_modules -x .venv -x __pycache__ -x tui_dist "$TREE" "$OUT" >"$WORK/diff.txt"; then
    echo "vendor-engine: vendor/engine matches the pin, the rename and the patches"
    exit 0
  fi
  echo "vendor-engine: vendor/engine differs from what the pin, the rename and the patches produce:" >&2
  head -40 "$WORK/diff.txt" >&2
  echo "Run tools/vendor-engine.sh (without --check) and commit the result, or record the change as a patch." >&2
  exit 1
fi

echo "vendor-engine: replacing vendor/engine"
rm -rf "$OUT"
mv "$TREE" "$OUT"
echo "vendor-engine: done ($(find "$OUT" -type f | wc -l | tr -d ' ') files)"
