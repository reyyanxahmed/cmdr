# Contributing to cmdr

Thanks for your interest in contributing.

cmdr has two parts: a small TypeScript **launcher** (`bin/`, `src/launcher/`) that npm installs,
and the **engine** it runs (`vendor/engine`, Python), which is a pinned upstream release renamed
to cmdr plus cmdr's patches. Read [vendor/README.md](vendor/README.md) before touching the engine.

## Setup

```bash
git clone https://github.com/reyyanxahmed/cmdr.git
cd cmdr
npm install
npm run build          # Node 26 for the TUI build (the launcher itself runs on Node 20+)
node dist/bin/cmdr.js  # first run sets up the engine runtime in ~/.cmdr/runtime
```

`uv` and `python3` (3.11+) are needed to build. To try a change without touching your real
profile, run with `CMDR_HOME=$(mktemp -d)`.

## Checks

```bash
npm run lint           # typecheck the launcher
npm test               # launcher, rename and brand tests
npm run brand          # the brand guard over the whole tree
npm run test:engine    # the engine's own suite (long; its runner uses .engine-test-home/)
```

CI runs all of these except the full engine suite, plus a check that `vendor/engine` is exactly
the pinned release, renamed and patched.

## Changing the engine

Never edit `vendor/engine` directly — CI will reject it. Changes go in `vendor/patches/` as patch
files cut from the pipeline's output; `vendor/README.md` shows how. Keep patches small: put new
behaviour in cmdr-owned files (for example `cmdr_cli/saiyan.py`) and touch upstream files only to
hook it in, marked with a `# cmdr:` comment.

## Brand

The product is **cmdr** everywhere. Don't name the upstream project in code, docs, commits or PR
titles; `npm run brand` enforces it and [docs/brand.md](docs/brand.md) explains what is exempt.

## Reporting issues

Open an issue with your OS, Node version, `cmdr --version`, and the output of `cmdr doctor`.
For a setup problem, include the tail of `~/.cmdr/runtime/setup.log`.
