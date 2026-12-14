# vendor/ — the engine cmdr runs on

cmdr's runtime is an MIT-licensed upstream agent engine (Python), vendored at the release pinned in
[`parity/pin.json`](../parity/pin.json), renamed to cmdr, and carrying a few cmdr changes. The npm
package's `cmdr` command is a small launcher (`src/launcher/`) that prepares the engine's runtime
and hands it the command line. Licence and provenance: [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

| Path | What it is | Edited by hand? |
|---|---|---|
| `engine/` | upstream at the pinned commit, renamed, with the patches applied | **No** — regenerate it |
| `patches/*.patch` | cmdr's changes to the engine, applied in order | Yes |
| `../tools/rebrand.py` | the rename (case-preserving and one-to-one: `<Upstream>Session` → `CmdrSession`) | Yes |
| `../tools/brand-exemptions.json` | what the rename keeps (URLs, upstream slugs, model names), repoints (install commands, issue tracker) and swaps (the caduceus glyph) | Yes |

## Regenerate

```bash
git clone --filter=blob:none <upstream repository> /tmp/engine-src   # once
CMDR_ENGINE_SRC=/tmp/engine-src tools/vendor-engine.sh               # extract, rename, patch
CMDR_ENGINE_SRC=/tmp/engine-src tools/vendor-engine.sh --check       # CI: committed tree is current
git add -f vendor/engine     # -f: cmdr's .gitignore patterns (dist/, *.pdf) match upstream files
npm run brand                # the brand guard covers the vendored tree too
```

The output depends only on the pin, the rename rules and the patches, so `--check` can prove that
`engine/` was not edited by hand.

## The patches

| Patch | Change |
|---|---|
| `0001-super-saiyan` | `/saiyan <goal> --verify <cmd>` (an alias of `/goal`) and `cmdr saiyan` headless, on the engine's goal loop: gates get 25 retries so the turn budget, not three failures, ends a run (`cmdr_cli/saiyan.py`) |
| `0002-brand-art` | cmdr's wordmark and emblem in the CLI banner and the TUI |
| `0003-compat-aliases` | `cmdr_compat`: code written for the upstream engine (plugins from upstream catalogs) imports it by upstream module names; those resolve to the renamed modules |
| `0004-identity` | no shared-metrics endpoint (upstream's would receive cmdr users' metrics), no maker credit in the banner, the product named "cmdr" |

Each patch touches as little upstream code as it can; new behaviour lives in cmdr-owned files.

### Changing or adding a patch

Patches are cut from the pipeline's own output, so their context matches what they apply to:

```bash
cp -R vendor/engine /tmp/work && cd /tmp/work && git init -q && git add -A && git commit -qm base
# edit, run the engine's tests (uv sync --all-groups --frozen && scripts/run_tests.sh <paths>)
git commit -am "cmdr: <what>" && git format-patch -1 --stdout HEAD > <cmdr>/vendor/patches/000N-<what>.patch
```

## Upgrading upstream

1. Point `parity/pin.json` at the new release (commit and tag).
2. `tools/rebrand.py --root <checkout> --check-collisions`: the rename stays one-to-one only while
   upstream has no `cmdr` identifiers of its own.
3. `tools/vendor-engine.sh`. A patch that no longer applies is redone against the new output.
4. Audit new network endpoints and install instructions (`tools/brand-exemptions.json`).
5. Run the engine's suite (`npm run test:engine`) and compare with the same suite on the unrenamed
   release: the rename must not change a result.

## Packaging

`npm run build` stages `dist/engine` from `engine/` (`scripts/build-engine.mjs`): the runtime files
only (no tests, desktop/docs apps or other channels' packaging), the project metadata, an install
stamp (`updateMechanism: external` — npm owns updates) and the terminal UI bundle built with the
engine's own builder. On first run the launcher installs the engine's locked dependencies and a
managed Python with the engine's pinned `uv` (verified by sha256) into `~/.cmdr/runtime`.
