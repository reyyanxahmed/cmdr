#!/usr/bin/env node
/**
 * The npm distribution adapter: stage the engine that ships in the cmdr-agent package.
 *
 *   vendor/engine (renamed upstream + cmdr patches, committed)  ->  dist/engine
 *
 * The engine runs from a source layout (upstream does not build wheels; its installer, Docker and
 * Nix all run the source tree). Staging copies the runtime files, drops what never runs on a user's
 * machine (tests, the desktop/docs apps, CI and packaging for other channels), removes nested
 * .gitignore files (npm would otherwise apply upstream's ignore rules to the package), and adds what
 * a packaged release carries:
 *
 *   - <name>.dist-info   the project's metadata, written by the engine's own assembler
 *                        (scripts/build/agent.py write_metadata), as its other distributions do
 *   - install-stamp.json version + provenance; updateMechanism "external" (npm owns updates)
 *   - cmdr_cli/tui_dist  the terminal UI bundle, built with the engine's own builder (tui.mjs)
 *   - dist/webapp        the browser app (`cmdr webapp`), compiled by the engine's own Webapp
 *                        builder; the launcher hands it to the engine as CMDR_WEBAPP_DIST, the
 *                        engine's switch for a packaged bundle, served as is
 *
 * CMDR_SKIP_TUI=1 skips the TUI build (the engine then offers its classic CLI); CMDR_SKIP_WEBAPP=1
 * skips the browser app (`cmdr webapp` then says it has no bundle).
 */

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const source = join(root, 'vendor', 'engine')
const out = join(root, 'dist', 'engine')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const pin = JSON.parse(readFileSync(join(root, 'parity', 'pin.json'), 'utf-8'))
const say = line => console.log(`build-engine: ${line}`)

/** Top-level entries that never run on a user's machine. */
const DROP_TOP = new Set([
  // Checked: nothing at runtime imports these (bots/ is imported by the gateway, so it stays).
  'tests', 'tests-js', 'apps', 'website', 'evals', 'contributors', 'docker', 'nix',
  '.github', '.devcontainer', 'flake.nix', 'flake.lock', 'Dockerfile', 'docker-compose.yml',
  'docker-compose.windows.yml', 'justfile', 'lefthook.yml', 'oxlint.config.shared.mts',
  'node_modules', '.venv', 'setup-cmdr.sh', 'setup-cmdr.ps1', 'activate', 'activate.fish', 'activate.ps1',
])
/** Anywhere in the tree. */
const DROP_ANY = new Set(['node_modules', '__pycache__', '.venv', '.pytest_cache', '.ruff_cache',
  '.gitignore', '.npmignore', '.gitattributes'])

function stage() {
  if (!existsSync(join(source, 'pyproject.toml'))) {
    throw new Error('vendor/engine is empty: run tools/vendor-engine.sh first (see vendor/README.md)')
  }
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  let files = 0
  for (const entry of readdirSync(source)) {
    if (DROP_TOP.has(entry) || DROP_ANY.has(entry)) continue
    cpSync(join(source, entry), join(out, entry), {
      recursive: true,
      filter: (path) => {
        const name = path.split(sep).pop()
        if (DROP_ANY.has(name) || name.endsWith('.pyc')) return false
        // ui-tui sources are only needed to build the bundle, which ships as cmdr_cli/tui_dist.
        const rel = relative(source, path).split(sep).join('/')
        if (rel === 'ui-tui' || rel.startsWith('ui-tui/')) return false
        if (statSync(path).isFile()) files++
        return true
      },
    })
  }
  say(`staged ${files} files`)
}

function metadata() {
  const script = 'import sys; from pathlib import Path; from scripts.build.agent import write_metadata; '
    + 'write_metadata(Path(sys.argv[1]), Path(sys.argv[2]))'
  execFileSync('python3', ['-c', script, join(source, 'pyproject.toml'), out],
    { cwd: source, stdio: 'inherit', env: { ...process.env, PYTHONPATH: source, PYTHONDONTWRITEBYTECODE: '1' } })
  say('wrote the project metadata (dist-info)')
}

function stamp() {
  const data = {
    schemaVersion: 2,
    commit: pin.commit,
    commitDate: null,
    branch: null,
    builtAt: new Date().toISOString(),
    dirty: false,
    source: 'build',
    distribution: null,
    updateMechanism: 'external',
    baseVersion: pkg.version,
    displayVersion: pkg.version,
    distance: null,
    payload: 'bootstrap',
    tag: pin.tag ?? null,
  }
  writeFileSync(join(out, 'install-stamp.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf-8')
  say(`stamped ${pkg.version} (engine ${pin.tag ?? pin.commit.slice(0, 12)}, updates: npm)`)
}

function tui() {
  if (process.env.CMDR_SKIP_TUI === '1') {
    say('CMDR_SKIP_TUI=1: no terminal UI bundle')
    return
  }
  const { pnpm, run } = pnpmRunner()
  say(`building the terminal UI with ${pnpm}`)
  // The TUI and its in-repo packages (the build compiles @cmdr/ink from source).
  run(['install', '--frozen-lockfile', '--filter', './ui-tui...', '--filter', './ui-tui/packages/*...'])
  run(['--dir', 'ui-tui', 'run', 'build'])
  const built = join(source, 'ui-tui', 'dist')
  if (!existsSync(join(built, 'entry.js'))) throw new Error('the TUI build produced no ui-tui/dist/entry.js')
  const dest = join(out, 'cmdr_cli', 'tui_dist')
  rmSync(dest, { recursive: true, force: true })
  cpSync(built, dest, { recursive: true })
  say('bundled the terminal UI into cmdr_cli/tui_dist')
}

function pnpmRunner() {
  const lock = JSON.parse(readFileSync(join(source, 'pm', 'lock.json'), 'utf-8'))
  const pnpm = `pnpm@${lock.packages.pnpm.version}`
  return { pnpm, run: args => execFileSync('npx', ['-y', pnpm, ...args], { cwd: source, stdio: 'inherit' }) }
}

async function webapp() {
  if (process.env.CMDR_SKIP_WEBAPP === '1') {
    say('CMDR_SKIP_WEBAPP=1: no browser app bundle')
    return
  }
  const { pnpm, run } = pnpmRunner()
  say(`building the browser app with ${pnpm}`)
  // The Desktop renderer's locked dependencies; the browser bundle never runs Electron.
  run(['install', '--frozen-lockfile', '--filter', './apps/desktop...'])
  const builder = join(source, 'scripts', 'build', 'webapp.mjs')
  const { buildWebapp } = await import(pathToFileURL(builder).href)
  const built = join(source, 'apps', 'desktop', 'dist-webapp')
  // Compiled in place: the checkout is the workspace (the engine's builder supports both).
  await buildWebapp({ source, workspace: source, out: built })
  if (!existsSync(join(built, 'index.html'))) throw new Error('the browser app build produced no index.html')
  const dest = join(root, 'dist', 'webapp')
  rmSync(dest, { recursive: true, force: true })
  cpSync(built, dest, { recursive: true })
  rmSync(built, { recursive: true, force: true })
  say('bundled the browser app into dist/webapp')
}

stage()
metadata()
stamp()
tui()
await webapp()
