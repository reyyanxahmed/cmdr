/**
 * cmdr — the launcher.
 *
 * cmdr runs on its engine (vendor/engine, Python). This launcher makes sure the engine's runtime
 * exists (built once per version under ~/.cmdr/runtime) and hands the command line to it. Three
 * commands are the launcher's own:
 *
 *   cmdr update            npm owns cmdr's installs and updates
 *   cmdr uninstall         likewise: says what to run (the engine's uninstaller assumes its own layout)
 *   cmdr runtime [status|reset|path]
 *   cmdr saiyan <goal> …   Super-Saiyan, headless (cmdr_cli.saiyan in the engine)
 *   cmdr desktop | gui     the desktop app, prebuilt per release (desktop.ts); --reinstall, --no-open
 *
 * Everything else — chat, setup, model, doctor, the TUI — is the engine's.
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { cmdrHome, engineRoot as resolveEngineRoot, packaged, packageRoot, packageVersion, runtimeLayout, runtimeRoot, type RuntimeLayout } from './paths.js'
import { moveLegacyV4 } from './legacy.js'
import { buildRuntime, engineEnv, linkEngine, runtimeState } from './runtime.js'
import { desktop, readDesktopManifest } from './desktop.js'
import { publishShim } from './shim.js'
import { ensureUv } from './uv.js'

const MARK = '◭' // cmdr's glyph (the engine uses it too)

export interface LauncherDeps {
  readonly env?: NodeJS.ProcessEnv
  readonly argv?: string[]
  readonly stderr?: (line: string) => void
}

function say(line: string): void {
  process.stderr.write(`${MARK} cmdr: ${line}\n`)
}

/** The engine's runtime, built or relinked if needed. */
export async function prepare(env: NodeJS.ProcessEnv = process.env): Promise<{ layout: RuntimeLayout; engineRoot: string }> {
  const root = packageRoot()
  const version = packageVersion(root)
  const engineRoot = resolveEngineRoot(env, root)
  if (!existsSync(engineRoot)) {
    throw new Error(`the engine is missing from this install (${engineRoot}). Reinstall: npm install -g cmdr-agent`)
  }
  const layout = runtimeLayout(version, env)
  const state = runtimeState(layout, version, engineRoot)
  if (state === 'relink') linkEngine(layout, engineRoot, version)
  if (state === 'missing') {
    const moved = moveLegacyV4(cmdrHome(env))
    if (moved.length) say(`cmdr 4's files (${moved.join(', ')}) are now in ${cmdrHome(env)}/legacy-v4`)
    say(`setting up cmdr ${version}`)
    const uv = await ensureUv(engineRoot, layout.uvDir, env, { log: say })
    await buildRuntime(layout, engineRoot, version, { uv, say }, env)
    say('ready')
  }
  // The desktop app finds cmdr through this launcher (it gets no shell PATH).
  const entry = packaged(root, 'bin', 'cmdr.js')
  if (entry) publishShim(cmdrHome(env), entry)
  return { layout, engineRoot }
}

/** Run the engine with these arguments; resolves with its exit code. */
export function runEngine(layout: RuntimeLayout, args: string[], env: NodeJS.ProcessEnv = process.env,
  module = 'cmdr_cli.main'): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(layout.python, ['-m', module, ...args], { stdio: 'inherit', env: engineEnv(layout, env) })
    // The terminal delivers Ctrl+C to the whole foreground group; the engine handles it.
    const ignore = () => {}
    process.on('SIGINT', ignore)
    process.on('SIGQUIT', ignore)
    const forward = (signal: NodeJS.Signals) => () => { child.kill(signal) }
    const onTerm = forward('SIGTERM')
    const onHup = forward('SIGHUP')
    process.on('SIGTERM', onTerm)
    process.on('SIGHUP', onHup)
    child.on('error', (err) => {
      process.stderr.write(`${MARK} cmdr: could not start the engine: ${err.message}\n`)
      resolve(1)
    })
    child.on('exit', (code, signal) => {
      process.off('SIGINT', ignore)
      process.off('SIGQUIT', ignore)
      process.off('SIGTERM', onTerm)
      process.off('SIGHUP', onHup)
      if (signal) {
        const numbers: Record<string, number> = { SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15, SIGHUP: 1 }
        resolve(128 + (numbers[signal] ?? 1))
      } else {
        resolve(code ?? 1)
      }
    })
  })
}

function update(): number {
  say('cmdr updates through npm: npm install -g cmdr-agent@latest')
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const result = spawnSync(npm, ['install', '-g', 'cmdr-agent@latest'], { stdio: 'inherit' })
  if (result.status === 0) say('updated. The new version sets up its runtime on its first run.')
  return result.status ?? 1
}

function uninstall(env: NodeJS.ProcessEnv): number {
  const home = cmdrHome(env)
  process.stdout.write([
    'cmdr is installed with npm, so npm removes it:',
    '',
    '  npm uninstall -g cmdr-agent',
    '',
    `Your sessions, settings, keys and the engine runtime stay in ${home}.`,
    `Delete that directory too if you want them gone (the runtime alone: ${runtimeRoot(env)}).`,
    '',
  ].join('\n'))
  return 0
}

async function runtime(sub: string | undefined, env: NodeJS.ProcessEnv): Promise<number> {
  const root = packageRoot()
  const version = packageVersion(root)
  const engineRoot = resolveEngineRoot(env, root)
  const layout = runtimeLayout(version, env)
  switch (sub ?? 'status') {
    case 'status': {
      const state = runtimeState(layout, version, engineRoot)
      process.stdout.write([
        `cmdr ${version}`,
        `engine   ${engineRoot}`,
        `runtime  ${layout.venv} (${state})`,
        `log      ${layout.log}`,
        '',
      ].join('\n'))
      return 0
    }
    case 'path':
      process.stdout.write(`${layout.venv}\n`)
      return 0
    case 'reset':
      rmSync(layout.venv, { recursive: true, force: true })
      say(`removed ${layout.venv}; the next run sets it up again`)
      return 0
    default:
      process.stderr.write('usage: cmdr runtime [status|reset|path]\n')
      return 2
  }
}

export async function main(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [first, ...rest] = argv
  try {
    if (first === 'update' || first === 'upgrade') return update()
    if (first === 'uninstall') return uninstall(env)
    if (first === 'runtime') return await runtime(rest[0], env)
    const { layout } = await prepare(env)
    if (first === 'saiyan' || first === 'super-saiyan') return await runEngine(layout, rest, env, 'cmdr_cli.saiyan')
    if (first === 'desktop' || first === 'gui') {
      return await desktop(readDesktopManifest(packageRoot()), cmdrHome(env), { say, localZip: env.CMDR_DESKTOP_ZIP },
        { reinstall: rest.includes('--reinstall'), launch: !rest.includes('--no-open') })
    }
    return await runEngine(layout, argv, env)
  } catch (err) {
    say((err as Error).message)
    return 1
  }
}
