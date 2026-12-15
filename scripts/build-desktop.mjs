#!/usr/bin/env node
/**
 * Build cmdr's desktop app (the engine's Electron app, vendor/engine/apps/desktop) for this Mac,
 * the way the engine builds it, and pack it for a release:
 *
 *   dist/desktop/Cmdr-<version>-mac-arm64.zip    the app, ad-hoc signed
 *   dist/desktop/build.json                      { version, file, sha256, size }
 *
 * Steps: the workspace's locked dependencies (pinned pnpm), the locked Electron binary
 * (scripts/build/electron-runtime.mjs), the renderer and main process (`pnpm run build`), then
 * electron-builder for an unpacked .app. There is no Apple developer identity: the app is signed
 * ad hoc, which Apple Silicon requires, and not notarized. `cmdr desktop` downloads it itself, so
 * no quarantine flag is set and Gatekeeper does not block it.
 *
 * The update feed stays unset (no CLOUDFLARE_R2_PUBLIC_URL), so the app never updates itself:
 * `cmdr desktop` installs the build that matches the installed cmdr.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const source = join(root, 'vendor', 'engine')
const app = join(source, 'apps', 'desktop')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const lock = JSON.parse(readFileSync(join(source, 'pm', 'lock.json'), 'utf-8'))
const pnpm = `pnpm@${lock.packages.pnpm.version}`
const say = line => console.log(`build-desktop: ${line}`)

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error(`the desktop app is built on Apple Silicon Macs (this is ${process.platform}-${process.arch})`)
}

const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
delete env.CLOUDFLARE_R2_PUBLIC_URL
const run = (cmd, args, cwd = source) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env })
const pn = (args, cwd = source) => run('npx', ['-y', pnpm, ...args], cwd)

say(`dependencies (${pnpm})`)
pn(['install', '--frozen-lockfile', '--filter', './apps/desktop...'])
say('Electron')
run(process.execPath, ['scripts/build/electron-runtime.mjs', '--source', '.'])
say('renderer and main process')
pn(['run', 'build'], app)
say('package')
rmSync(join(app, 'release'), { recursive: true, force: true })
pn(['run', 'builder', '--mac', '--dir', '--publish', 'never', `-c.extraMetadata.version=${pkg.version}`], app)

const bundle = join(app, 'release', 'mac-arm64', 'Cmdr.app')
if (!existsSync(bundle)) throw new Error(`electron-builder produced no ${bundle}`)
say('ad-hoc signature')
run('codesign', ['--force', '--deep', '--sign', '-', bundle], root)
run('codesign', ['--verify', '--deep', '--strict', bundle], root)

const outDir = join(root, 'dist', 'desktop')
mkdirSync(outDir, { recursive: true })
const file = `Cmdr-${pkg.version}-mac-arm64.zip`
const zip = join(outDir, file)
rmSync(zip, { force: true })
run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, zip], root)
const sha256 = createHash('sha256').update(readFileSync(zip)).digest('hex')
const info = { version: pkg.version, file, sha256, size: statSync(zip).size }
writeFileSync(join(outDir, 'build.json'), `${JSON.stringify(info, null, 2)}\n`)
say(`${file} (${(info.size / 1e6).toFixed(1)} MB, sha256 ${sha256.slice(0, 12)}…)`)
