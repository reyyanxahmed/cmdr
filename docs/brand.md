# Brand policy

cmdr ships under one name. That is a rule with a test behind it, not a
convention.

## The rule

The upstream engine's brand token may appear in exactly two places:

- `THIRD_PARTY_NOTICES.md` — the MIT notice, which must travel with the code;
- `vendor/engine/LICENSE` — the upstream licence file, byte-for-byte.

Everywhere else — source, docs, README, CLI help, error strings, environment
variables, config paths, package names, window titles, release notes, commit
messages, PR titles, issue titles — the product is **cmdr**.

## Enforced by

| Where | What it does |
| --- | --- |
| `tests/brand/brand-guard.test.ts` | `npm test` fails on any occurrence outside the allowlist |
| `tools/brand-check.mjs` | `npm run brand`, the same scan without the test runner, used by CI |
| `tools/brand-allowlist.json` | The two licence paths, each with a reason |
| `.github/workflows/ci.yml` | Runs both, plus a stale-matrix check, on every push and PR |

Third-party model tags on the model registry (for example a tag naming the
upstream's own model) are not branding; the guard sets them aside by pattern
rather than by file, so a new tag does not need a new exception.

## Renaming the vendored tree

`tools/rebrand.py` performs the pass over a copied tree:

```bash
python3 tools/rebrand.py --root vendor/engine              # dry run, prints the plan
python3 tools/rebrand.py --root vendor/engine --apply      # rewrite in place
python3 tools/rebrand.py --root vendor/engine --apply --json /tmp/rebrand.json
```

It renames paths (longest identifier first, so `..._agent` becomes `engine`
rather than `cmdr_agent`), rewrites text with the same table, skips binaries by
extension and NUL sniff, and exits non-zero if anything survives. `npm test`
covers it against a fixture tree.

What it cannot fix on its own — anything that phones home:

- update checks, diagnostics uploads and telemetry must point at cmdr or nowhere;
- plugin catalogue, skills hub and install scripts must resolve to cmdr-owned
  URLs, never the upstream publisher's;
- OAuth client registrations must be cmdr's own. The upstream licence forbids
  reusing its client ID, and a fork's client will not carry its grants.

Those are code changes, not renames. They belong to the milestone that touches
the subsystem, and `THIRD_PARTY_NOTICES.md` records the licence constraint so the
reason stays visible.

## The graphics

The wordmark has three forms, and they are one drawing:

| Source | Where | What |
| --- | --- | --- |
| `assets/cmdr-banner.txt` | README, terminal | the banner exactly as the terminal prints it |
| `assets/cmdr-glyphs.json` | the outlines | the Menlo glyphs for `█ ╔ ╗ ╚ ╝ ║ ═`, extracted once |
| `assets/cmdr-banner.svg` | README, web | the banner as SVG paths |
| `assets/cmdr-mark.svg` | the desktop header | the wordmark on a 512 tile |
| `assets/cmdr-favicon.svg` | the desktop tab | the first letter on a 64 tile |

`npm run assets` composes the three SVGs from the text and the outlines; it
needs `npm run build` first, which the script does itself. `npm run assets --
--check` writes nothing and fails when a file is stale, and CI runs it. Nothing
is fetched and nothing is redrawn by eye: each path is a glyph the terminal
draws, flipped to SVG's y axis around its baseline.

The mascot (`cmdr mascot`) and the rain (`cmdr rain`) are pure animation in the
terminal itself: the mascot has three lines per frame, one loop per effort level, and the rain
falls in columns with a head and a fading tail. Both are skipped where there is
no terminal to draw them in; the mascot prints its frames instead.

## Release gate

Before publishing, `npm run brand` must print `brand: clean`, and the release
notes must not name the upstream. Provenance is one sentence in
`THIRD_PARTY_NOTICES.md`, which is a licence obligation rather than marketing.
