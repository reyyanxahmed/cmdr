# Handoff: the desktop app and the e2e audit (branch `feat/desktop-app`)

Written for the next Claude session. Work on this branch only. Delete this file when you open the PR.

## Context

- cmdr 5.0.0 is on npm (PR #12 merged). It runs the upstream engine. The engine is vendored in
  `vendor/engine`, renamed by `tools/rebrand.py`, and patched by `vendor/patches/*.patch`. See
  `vendor/README.md` and `docs/brand.md`.
- The user asked for an audit of everything and for the app (not the CLI) to work end to end.
  Their decisions:
  1. **Delivery:** a prebuilt desktop app. Each release builds it in CI and attaches it to the
     GitHub release. `cmdr desktop` downloads it, checks its sha256, and installs it.
  2. **Look:** the same design as upstream's app, but with cmdr's own app icon and imagery.
     cmdr's mark is an upward triangle in the gradient `#7CFF5B` → `#22D3EE`, its left half
     tinted like the ◭ glyph, framing `>_`, on the dark tile `#0d1117`.
- House rules:
  - Never write the upstream product name in repo text, commits or PR titles. The brand guard
    (`npm run brand`) fails on it; write `<upstream>` instead.
  - Never test against the user's real `~/.cmdr` or the upstream app's home folder. Use a scratch
    `HOME`, plus `CMDR_HOME`.
  - The user's personal details stay private.
  - Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Done on this branch (tested on an Apple Silicon Mac)

| Piece | Where | Status |
|---|---|---|
| Desktop app build: deps → Electron → renderer → electron-builder → ad-hoc codesign → zip | `scripts/build-desktop.mjs` | builds `dist/desktop/Cmdr-<v>-mac-arm64.zip` (~147 MB) |
| Manifest the launcher trusts (url, sha256) | `scripts/desktop-manifest.mjs` → `dist/desktop.json` | works |
| `cmdr desktop` / `gui` | `src/launcher/desktop.ts` | installs to `~/Applications/Cmdr.app` (stable path, so a Dock pin survives updates), verifies the sha256, refuses while the app is running, and records `$CMDR_HOME/desktop/installed.json`. Flags: `--reinstall`, `--no-open`. `CMDR_DESKTOP_ZIP=<zip>` installs a local build |
| Launcher shim for the app | `src/launcher/shim.ts` | writes `$CMDR_HOME/bin/cmdr` (absolute node path plus `dist/bin/cmdr.js`). The app finds it through its "published launcher" rung. Verified from a Dock-like bare PATH |
| Browser app (`cmdr webapp`) | `scripts/build-engine.mjs` (new `webapp()` step) → `dist/webapp`; the launcher sets `CMDR_WEBAPP_DIST` (`runtime.ts`) | verified: headless Chrome signs in and shows the app |
| The app never runs upstream's installer | patch `0008` | without it, first run downloaded upstream's `install.sh` from GitHub |
| Upstream plugins load | patch `0009` (compat in every process, attribute aliases, `requires_<upstream>`) | the 5 default plugins that failed now load; 825 plugin tests pass |
| No "share usage stats" prompt in the apps | patch `0010` | built into the package and app; **not yet re-checked visually** |
| cmdr brand images (31 files: icns/ico/png, the macOS 26 `icon.icon`, the in-app mark, favicon, connecting-overlay art, nav-badge glyph, mascot sprites) | `tools/brand-icons.py` → `vendor/overlay/engine`, applied last by `tools/vendor-engine.sh` | in the tree; the second app build has them |
| Unit tests | `tests/unit/desktop-shim.test.ts` (8) | pass |

The desktop chat flow was verified end to end against a mock model: the app found the engine,
started the gateway, sent a message and got the reply.

## Next, in order

1. **Re-check the rebuilt app visually.** Expect the ◭ badge in the top-left logo and no
   "Share usage stats?" card in the sidebar.
   ```sh
   npm run build && node scripts/build-desktop.mjs && node scripts/desktop-manifest.mjs
   export SCRATCH=$(mktemp -d)
   HOME=$SCRATCH CMDR_DESKTOP_ZIP=$PWD/dist/desktop/Cmdr-*-mac-arm64.zip node dist/bin/cmdr.js desktop --no-open
   env -i HOME=$SCRATCH CMDR_HOME=$SCRATCH/.cmdr CMDR_DESKTOP_USER_DATA_DIR=$SCRATCH/userdata \
     PATH=/usr/bin:/bin USER=$USER TMPDIR=$TMPDIR \
     $SCRATCH/Applications/Cmdr.app/Contents/MacOS/Cmdr --remote-debugging-port=9334 &
   ```
   Screenshot with playwright-core (`vendor/engine/node_modules/.pnpm/playwright-core@*/…`):
   `chromium.connectOverCDP('http://127.0.0.1:9334')`, then the first page's `screenshot()`.
   **Do not call `browser.close()`: it closes the app's window. Exit the process instead.**
   For a chat test: click "New chat", then type into
   `[contenteditable="true"][role="textbox"]:visible` and press Enter. Point the scratch home at
   any OpenAI-compatible endpoint with `cmdr config set model.provider custom`,
   `model.base_url …` and `model.default …`, plus `OPENAI_API_KEY` in `$SCRATCH/.cmdr/.env`.
   Also open Settings → About, Cmdr Market, Connections and the boot/connecting overlay, and look
   for any remaining upstream imagery or text.
2. **Release CI for the app** (`.github/workflows/publish.yml`):
   - Add a `macos-14` (arm64) job that runs `npm ci`, `npm run build` and
     `node scripts/build-desktop.mjs`, then uploads `dist/desktop/*` as an artifact.
   - In the publish job: download that artifact into `dist/desktop/` and run
     `node scripts/desktop-manifest.mjs` (writes `dist/desktop.json`) **before** `npm publish`.
     Attach the zip to the GitHub release (`gh release create … dist/desktop/*.zip`).
   - The manifest URL is `…/releases/download/v<version>/Cmdr-<version>-mac-arm64.zip`, so the
     release must exist with that asset. Consider creating the release before `npm publish` so
     there is no window where the URL 404s.
   - Never set `CLOUDFLARE_R2_PUBLIC_URL`: leaving it unset keeps the app's self-update feed off,
     so the launcher owns updates.
   - The webapp step in `build-engine.mjs` runs `pnpm install --filter ./apps/desktop...` (about
     1 GB). It needs Node ≥ 26; the publish job already uses Node 26. Check the `launcher` CI job
     (Node 20/22) doesn't run `npm run build`; if it does, set `CMDR_SKIP_WEBAPP=1` there.
3. **Managed tools.** Every engine start prints "install out of sync (ffmpeg, node, npm, pnpm,
   ripgrep …)": `pm.activate()` expects tools that upstream's installer provisions. Either have the
   launcher install the pinned tools into `$CMDR_HOME/tools` on first run (ripgrep at least; the
   agent's search uses it), or quiet the check for `updateMechanism: external`. Start reading at
   `cmdr_cli/venv_sync.py::check_runtime` and `pm/`.
4. **Small issues:**
   - The gateway banner box is misaligned after the rename (`◭ Cmdr Gateway Starting...`; the
     name lost two characters).
   - `cmdr --version` says "Install method: unknown" (`cmdr_cli/config.py::detect_install_method`
     doesn't know the npm stamp).
   - `cmdr saiyan` is missing from `--help`.
5. **Retire cmdr 4 leftovers:** `desktop/` (old Electron shell, dead API) and `src/vscode` (still
   targets cmdr 4).
6. **Release:** CHANGELOG entry, version bump (5.1.0), PR, merge. Then verify a real
   `npm i -g cmdr-agent` and `cmdr desktop` on a clean user.

## How to work on the engine

- **Never edit `vendor/engine` and leave it.** Make the change, then save it as a patch:
  ```sh
  git diff --relative=vendor/engine -- <files>
  ```
  Put a mail-style header on it (copy one from `vendor/patches/0008-…`) and save it as the next
  `vendor/patches/00NN-*.patch`.
- **Regenerate and check.** You need an upstream checkout at the pin (`parity/pin.json`; a
  `git fetch --depth 1 origin <commit>` is enough):
  ```sh
  CMDR_ENGINE_SRC=<checkout> tools/vendor-engine.sh           # regenerate
  CMDR_ENGINE_SRC=<checkout> tools/vendor-engine.sh --check   # verify
  ```
  `vendor-engine.sh` **replaces `vendor/engine` wholesale, including `node_modules`**. Move
  `vendor/engine/node_modules` aside first to avoid a 1 GB re-install.
- **Brand images:** edit `tools/brand-icons.py`, then run it with a Python that has Pillow and
  resvg-py (cmdr's runtime does: `~/.cmdr/runtime/engine-<v>/bin/python tools/brand-icons.py`),
  then regenerate.
- **Engine tests without the 2-hour suite:** run the runtime's Python with `-S` (so the npm
  install's `.pth` can't shadow the tree), with `PYTHONPATH=vendor/engine:<pytest dir>:<runtime
  site-packages>` and a scratch `HOME`. Install pytest, pytest-asyncio and hypothesis into a scratch
  dir with `uv pip install --target`, and put `uv` on PATH.
- **Full upstream suite (before a release):** run it in a copy with a scratch `HOME`, using
  `scripts/run_tests.sh -rfE`. Compare failing IDs with unmodified upstream at the pin, mapping
  upstream names through the rename. Count `ERROR` lines as well as `FAILED`.

## Traps already hit

- **The packaged Electron app ignores `HOME`.** Without `CMDR_HOME` and
  `CMDR_DESKTOP_USER_DATA_DIR` it writes to the real `~/.cmdr` and
  `~/Library/Application Support/Cmdr`. `open` drops env vars, so launch the binary directly.
- **`tsc` copies `package.json` into `dist/`, so `packageRoot()` is `dist/`.** Locate shipped
  files with `packaged(root, …)` (`src/launcher/paths.ts`), which tries both layouts.
- **The engine starts its gateway with its own interpreter** (`$CMDR_HOME/tools/python-…`), not
  the runtime venv. A `.pth` file is not enough for anything that must load everywhere.
- **The desktop main process probes `cmdr --version`** for "Install directory:". The shim must
  answer quickly; first run is slow, and the published-launcher rung tolerates the timeout.
- **zsh doesn't split `$VAR` into words:** use arrays (`"${FILES[@]}"`).
- **Disk:**
  - The desktop build takes about 3 GB (`node_modules` 1.2 GB, `release` 300 MB, zips).
  - The full test suite needs 3 GB or more free.
  - The earlier Mac ran out of disk and memory: clean scratch folders as you go.
