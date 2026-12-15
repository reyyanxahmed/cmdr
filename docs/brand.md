# Brand policy

cmdr ships under one name. That is a rule with a test behind it, not a
convention.

## The rule

The upstream engine's name appears only where it is not branding:

- the licence notices — `THIRD_PARTY_NOTICES.md` and the licence files inside
  `vendor/engine`, kept byte for byte as MIT requires;
- names of other things that must keep working or stay accurate
  (`tools/brand-exemptions.json`): links to the upstream project's
  infrastructure (asset server, plugin catalogues, docs) and to third-party
  repositories, GitHub slugs that API calls use, Nous model names served by
  providers (Nous model generations, e.g. `<name>-4-405b`), and the name of a real attack campaign the
  security checks describe.

Everywhere else — source, docs, README, CLI help, error strings, environment
variables, config paths, package names, window titles, release notes, commit
messages, PR titles — the product is **cmdr**. Upstream's mark, the caduceus
glyph, is replaced by cmdr's `◭`.

## Enforced by

| Where | What it does |
| --- | --- |
| `tools/brand-rules.mjs` | what counts as an offence: the token outside a protected span, or upstream's mark |
| `tests/brand/brand-guard.test.ts` | `npm test` fails on any offence outside the allowlist |
| `tools/brand-check.mjs` | `npm run brand`, the same scan without the test runner, used by CI |
| `tools/brand-allowlist.json` | the licence paths, each with a reason |
| `tools/brand-exemptions.json` | the protected spans — shared with the rename, so both agree |
| `.github/workflows/ci.yml` | runs the guard, and proves `vendor/engine` is the pinned release renamed and patched |

## Renaming the vendored tree

`tools/rebrand.py` renames a copied upstream tree, and `tools/vendor-engine.sh`
runs it as part of regenerating `vendor/engine` (see `vendor/README.md`).

- **One to one and case-preserving** — `<Upstream>Session` → `CmdrSession`,
  `<UPSTREAM>_HOME` → `CMDR_HOME`, `<upstream>_cli` → `cmdr_cli` — so every
  reference to a renamed identifier is renamed the same way. `--check-collisions`
  confirms upstream has no `cmdr` names of its own first.
- **Protected spans** stay as they are (`protect` in the exemptions file): links to
  real hosts, upstream slugs and hostnames, Nous model generations (and the
  regexes and family lists that recognise them), and the shared relay bot. Links to local and reserved example hosts
  (`localhost`, `127.0.0.1`, `*.lan`, `*.example`, …) are renamed, so they stay in
  step with the renamed code that serves them.
- **Repoints** send users to cmdr where they act: install and reinstall
  commands become `npm install -g cmdr-agent`; the issue tracker is cmdr's.
- **Glyphs** — the caduceus becomes `◭`, one for one, so column widths hold.
- Binaries and licence files are untouched; anything unprotected that survives
  fails the run. Upstream's brand images (app icon, in-app mark, mascot) are
  replaced file for file by `vendor/overlay/engine`, which `tools/brand-icons.py`
  generates and `tools/vendor-engine.sh` copies over the tree last.

What a rename cannot fix — anything that reaches the network on upstream's
behalf — is a patch (`vendor/patches/`): cmdr ships no shared-metrics endpoint,
npm owns updates (`updateMechanism: external`), and the launcher answers
`cmdr update` and `cmdr uninstall` itself. Plugins written for upstream keep
working through `cmdr_compat`, which resolves upstream module names to cmdr's.

## The graphics

| Source | Where | What |
| --- | --- | --- |
| `assets/cmdr-banner.txt` | README, terminal | the wordmark as the terminal prints it |
| `assets/cmdr-banner.svg` | README, web | the wordmark as SVG paths |
| `assets/cmdr-mark.svg` | app header | the wordmark on a 512 tile |
| `assets/cmdr-favicon.svg` | tabs | the first letter on a 64 tile |
| `vendor/patches/0002-brand-art.patch` | the engine's CLI banner and TUI | the wordmark, and the emblem — a triangle framing a `>_` prompt, in braille |

## Release gate

Before publishing, `npm run brand` must print `brand: clean`, and the release
notes must not name the upstream. Provenance lives in `THIRD_PARTY_NOTICES.md`
and `vendor/README.md`, which are licence and maintenance records rather than
marketing.
