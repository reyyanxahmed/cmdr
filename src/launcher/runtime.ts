/**
 * The engine's Python runtime: one virtualenv per cmdr version under ~/.cmdr/runtime.
 *
 * Built once by `uv sync` from the engine's own lockfile (--frozen: exactly the versions upstream
 * tested; --no-dev: no test tooling). The engine itself is not installed into it — that would
 * build inside the package directory, which a global npm install makes read-only — it is put on
 * the path with a .pth file instead, the same way an editable install works.
 */

import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { packaged, packageRoot, type RuntimeLayout } from './paths.js'

export interface ReadyMarker {
  readonly version: string
  readonly engineRoot: string
  readonly createdAt: string
}

export function readMarker(layout: RuntimeLayout): ReadyMarker | null {
  try {
    return JSON.parse(readFileSync(layout.marker, 'utf-8')) as ReadyMarker
  } catch {
    return null
  }
}

export type RuntimeState = 'ready' | 'relink' | 'missing'

/** ready: run it. relink: built for this version, but the package moved. missing: build it. */
export function runtimeState(layout: RuntimeLayout, version: string, engineRoot: string): RuntimeState {
  const marker = readMarker(layout)
  if (!marker || marker.version !== version || !existsSync(layout.python)) return 'missing'
  return marker.engineRoot === engineRoot ? 'ready' : 'relink'
}

/** Drop keys set to undefined: a child would otherwise see the string "undefined". */
export function cleanEnv(env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) as NodeJS.ProcessEnv
}

/** Environment for uv: everything it writes stays under the runtime directory. */
export function uvEnv(layout: RuntimeLayout, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return cleanEnv({
    ...base,
    UV_PROJECT_ENVIRONMENT: layout.venv,
    UV_PYTHON_INSTALL_DIR: layout.pythonInstalls,
    UV_CACHE_DIR: layout.uvCache,
    UV_NO_CONFIG: '1',            // a user's uv.toml must not reshape the engine's environment
    UV_PYTHON_DOWNLOADS: 'automatic',
    // uv's own Python builds, as the engine's installer uses: a system Python varies too much.
    UV_PYTHON_PREFERENCE: 'only-managed',
    VIRTUAL_ENV: undefined,       // an activated venv in the user's shell is not ours
  })
}

export function syncArgs(engineRoot: string): string[] {
  return ['sync', '--project', engineRoot, '--frozen', '--no-dev', '--no-install-project']
}

function sitePackages(python: string): string {
  const probe = spawnSync(python, ['-c', 'import sysconfig; print(sysconfig.get_paths()["purelib"])'],
    { encoding: 'utf-8' })
  if (probe.status !== 0) throw new Error(`the runtime's Python does not start: ${probe.stderr || probe.error}`)
  return probe.stdout.trim()
}

/** Point the virtualenv at the engine tree (and only at it). */
export function linkEngine(layout: RuntimeLayout, engineRoot: string, version: string): void {
  // The engine on the path, then its compatibility aliases (upstream module names, for plugins).
  writeFileSync(join(sitePackages(layout.python), 'cmdr_engine.pth'), `${engineRoot}\nimport cmdr_compat\n`, 'utf-8')
  const marker: ReadyMarker = { version, engineRoot, createdAt: new Date().toISOString() }
  writeFileSync(layout.marker, `${JSON.stringify(marker, null, 2)}\n`, 'utf-8')
}

function tail(path: string, lines = 30): string {
  try {
    return readFileSync(path, 'utf-8').trimEnd().split('\n').slice(-lines).join('\n')
  } catch {
    return ''
  }
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv, log: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(log, { flags: 'a' })
    out.write(`\n$ ${cmd} ${args.join(' ')}\n`)
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.pipe(out, { end: false })
    child.stderr.pipe(out, { end: false })
    child.on('error', reject)
    child.on('close', code => out.end(() => resolve(code ?? 1)))
  })
}

export interface BuildDeps {
  readonly uv: string
  readonly say?: (line: string) => void
}

/** Build (or rebuild) the runtime for this version. Throws with the tail of the log on failure. */
export async function buildRuntime(layout: RuntimeLayout, engineRoot: string, version: string,
  deps: BuildDeps, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  mkdirSync(layout.root, { recursive: true })
  // A half-built venv from an interrupted run is not trusted: start it over.
  rmSync(layout.venv, { recursive: true, force: true })
  deps.say?.('installing the engine\'s Python and dependencies (first run only, about a minute)')
  const code = await run(deps.uv, syncArgs(engineRoot), uvEnv(layout, env), layout.log)
  if (code !== 0) {
    throw new Error(`could not set up the engine runtime (uv exited ${code}). The end of ${layout.log}:\n${tail(layout.log)}`)
  }
  linkEngine(layout, engineRoot, version)
  const check = spawnSync(layout.python, ['-c', 'import cmdr_cli.main'],
    { encoding: 'utf-8', env: engineEnv(layout, env) })
  if (check.status !== 0) {
    rmSync(layout.marker, { force: true })
    throw new Error(`the engine does not import in its runtime:\n${(check.stderr || '').trim().split('\n').slice(-15).join('\n')}`)
  }
  removeOtherVersions(layout)
}

/** Runtimes of other cmdr versions, once this one works. */
export function removeOtherVersions(layout: RuntimeLayout): string[] {
  const removed: string[] = []
  const keep = basename(layout.venv)
  if (!existsSync(layout.root)) return removed
  for (const entry of readdirSync(layout.root)) {
    if (entry.startsWith('engine-') && entry !== keep) {
      rmSync(join(layout.root, entry), { recursive: true, force: true })
      removed.push(entry)
    }
  }
  return removed
}

/** Environment the engine runs with. */
export function engineEnv(layout: RuntimeLayout, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return cleanEnv({
    ...base,
    // Bytecode goes to the runtime directory, never into the (read-only) package.
    PYTHONPYCACHEPREFIX: layout.pycache,
    // A user's ~/.local site-packages must not shadow the locked dependencies.
    PYTHONNOUSERSITE: '1',
    VIRTUAL_ENV: layout.venv,
    PYTHONHOME: undefined,
    PYTHONPATH: undefined,
    // The TUI is a Node program: run it on the Node running cmdr (the bundle targets node20)
    // rather than having the engine download a second one. A CMDR_NODE the user set wins.
    CMDR_NODE: base.CMDR_NODE ?? process.execPath,
    // The browser app (`cmdr webapp`) ships prebuilt in the package; the engine serves it as is.
    CMDR_WEBAPP_DIST: base.CMDR_WEBAPP_DIST ?? packagedWebapp(),
  })
}

/** The prebuilt webapp bundle (dist/webapp), when this package has one. */
export function packagedWebapp(root: string = packageRoot()): string | undefined {
  const index = packaged(root, 'webapp', 'index.html')
  return index ? dirname(index) : undefined
}
