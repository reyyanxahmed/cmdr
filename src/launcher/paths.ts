/**
 * Where things are. The engine ships inside the npm package (read-only once installed globally);
 * everything cmdr writes — the uv binary, Python, the virtualenv, bytecode — goes under the
 * runtime directory in the user's home.
 */

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The package root: the directory holding package.json (works from src/ and from dist/). */
export function packageRoot(from: string = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(from)
  for (let i = 0; i < 6; i++) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, 'utf-8')).name === 'cmdr-agent') return dir
      } catch { /* keep looking */ }
    }
    dir = dirname(dir)
  }
  throw new Error(`cmdr: cannot find the cmdr-agent package above ${from}`)
}

/** A file the package ships, under the package root or its dist/ (tsc copies package.json there). */
export function packaged(root: string, ...parts: string[]): string | undefined {
  return [join(root, ...parts), join(root, 'dist', ...parts)].find((path) => existsSync(path))
}

export function packageVersion(root: string = packageRoot()): string {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')).version as string
}

/**
 * The engine: the staged copy a published package ships (dist/engine), else the vendored tree of a
 * checkout (vendor/engine). CMDR_ENGINE_ROOT points at another tree.
 */
export function engineRoot(env: NodeJS.ProcessEnv = process.env, root?: string): string {
  if (env.CMDR_ENGINE_ROOT) return resolve(env.CMDR_ENGINE_ROOT)
  const base = root ?? packageRoot()
  const candidates = [join(base, 'engine'), join(base, 'dist', 'engine'), join(base, 'vendor', 'engine')]
  return candidates.find(dir => existsSync(join(dir, 'pyproject.toml'))) ?? candidates[candidates.length - 1]
}

/** The engine's home (~/.cmdr, or CMDR_HOME as the engine reads it). */
export function cmdrHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.CMDR_HOME ? resolve(env.CMDR_HOME) : join(homedir(), '.cmdr')
}

/**
 * ~/.cmdr/runtime, or CMDR_ENGINE_RUNTIME. (Not CMDR_RUNTIME_DIR: the engine already uses that name
 * to relocate its own tool store.)
 */
export function runtimeRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.CMDR_ENGINE_RUNTIME ? resolve(env.CMDR_ENGINE_RUNTIME) : join(cmdrHome(env), 'runtime')
}

export interface RuntimeLayout {
  readonly root: string
  /** One virtualenv per cmdr version: an upgrade never runs against the previous dependencies. */
  readonly venv: string
  readonly python: string
  readonly marker: string
  readonly uvDir: string
  readonly pythonInstalls: string
  readonly uvCache: string
  readonly pycache: string
  readonly log: string
}

export function runtimeLayout(version: string, env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform): RuntimeLayout {
  const root = runtimeRoot(env)
  const venv = join(root, `engine-${version}`)
  return {
    root,
    venv,
    python: platform === 'win32' ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python'),
    marker: join(venv, '.cmdr-ready.json'),
    uvDir: join(root, 'uv'),
    pythonInstalls: join(root, 'python'),
    uvCache: join(root, 'cache'),
    pycache: join(root, 'pycache'),
    log: join(root, 'setup.log'),
  }
}
