# vendor/engine

The v4 engine, vendored at the baseline recorded in `parity/pin.json` and renamed
to cmdr, so that one brand covers the whole distribution.

This directory is empty until the vendoring step runs. It is not committed with
its payload: the tree is large and is reproduced from the pin rather than tracked
as a submodule, which also keeps the upstream URL out of `.gitmodules`.

## Filling it

```bash
# 1. Point at a checkout of the baseline commit (see parity/pin.json).
export CMDR_ENGINE_SRC=/path/to/checkout
git -C "$CMDR_ENGINE_SRC" rev-parse HEAD   # must equal the commit in parity/pin.json

# 2. Copy, without history.
rsync -a --exclude .git "$CMDR_ENGINE_SRC"/ vendor/engine/

# 3. Rename everything to cmdr.
python3 tools/rebrand.py --root vendor/engine            # review the plan
python3 tools/rebrand.py --root vendor/engine --apply

# 4. Prove it.
npm run brand
```

`tools/rebrand.py` leaves `vendor/engine/LICENSE` alone: that file is listed in
`tools/brand-allowlist.json` because the MIT notice has to stay as it is.

## What the rename does not cover

The pass fixes names. It does not fix anything that reaches the network on the
vendor's behalf — update checks, diagnostics, telemetry, catalogue and hub URLs,
OAuth clients. Those are removed or repointed by hand, in the milestone that
touches the subsystem. See `docs/brand.md`.

## Running without it

cmdr's own runtime does not import anything from this directory. Features that
depend on the engine degrade to a clear message from `src/engine/` rather than a
crash: the bridge reports the vendored tree as absent and the affected toolsets
are dropped from the registry.
