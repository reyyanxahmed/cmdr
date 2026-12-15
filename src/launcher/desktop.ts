/**
 * `cmdr desktop` (alias `gui`): cmdr's desktop app, prebuilt.
 *
 * Each release builds the engine's desktop app (vendor/engine/apps/desktop) in CI and attaches it
 * to the GitHub release; the npm package carries its URL and sha256 (dist/desktop.json). This
 * command installs that build at a stable path (~/Applications/Cmdr.app, so a Dock pin survives
 * updates), replaces it when cmdr's version moves on, and opens it. The app finds cmdr's engine
 * through the launcher published at $CMDR_HOME/bin/cmdr (shim.ts).
 */

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:https'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface DesktopBuild {
  readonly url: string
  readonly sha256: string
  readonly size?: number
}

export interface DesktopManifest {
  readonly version: string
  readonly app: string
  readonly platforms: Record<string, DesktopBuild>
}

export interface DesktopDeps {
  readonly say: (line: string) => void
  readonly download?: (url: string, file: string, say: (line: string) => void) => Promise<string>
  readonly open?: (app: string) => void
  readonly running?: (app: string) => boolean
  readonly applicationsDir?: string
  readonly platform?: string
  /** A local build to install instead of downloading (CMDR_DESKTOP_ZIP; development and testing). */
  readonly localZip?: string
}

export function readDesktopManifest(packageRoot: string): DesktopManifest | null {
  for (const file of [join(packageRoot, 'desktop.json'), join(packageRoot, 'dist', 'desktop.json')]) {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as DesktopManifest
    } catch {
      // next
    }
  }
  return null
}

/** Download `url` to `file` (following redirects); resolves with the file's sha256. */
export function download(url: string, file: string, say: (line: string) => void, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    get(url, { headers: { 'user-agent': 'cmdr-launcher' } }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume()
        download(new URL(res.headers.location, url).toString(), file, say, redirects - 1).then(resolve, reject)
        return
      }
      if (status !== 200) {
        res.resume()
        reject(new Error(`download failed: HTTP ${status} for ${url}`))
        return
      }
      const total = Number(res.headers['content-length'] ?? 0)
      const hash = createHash('sha256')
      const out = createWriteStream(file)
      let received = 0
      let shown = 0
      res.on('data', (chunk: Buffer) => {
        hash.update(chunk)
        received += chunk.length
        const percent = total ? Math.floor((received / total) * 100) : 0
        if (total && percent >= shown + 20) {
          shown = percent - (percent % 20)
          say(`downloading the desktop app… ${shown}%`)
        }
      })
      res.pipe(out)
      out.on('finish', () => resolve(hash.digest('hex')))
      out.on('error', reject)
      res.on('error', reject)
    }).on('error', reject)
  })
}

function isRunning(app: string): boolean {
  const result = spawnSync('pgrep', ['-f', `${app}/Contents/MacOS/`], { encoding: 'utf8' })
  return result.status === 0 && result.stdout.trim().length > 0
}

function openApp(app: string): void {
  spawn('open', [app], { detached: true, stdio: 'ignore' }).unref()
}

interface Installed {
  readonly version: string
  readonly sha256: string
}

function readInstalled(file: string): Installed | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Installed
  } catch {
    return null
  }
}

/**
 * Make sure this version's app is installed, then open it. Returns an exit code.
 * `reinstall` replaces an app that is already current.
 */
export async function desktop(manifest: DesktopManifest | null, home: string, deps: DesktopDeps,
  { reinstall = false, launch = true }: { reinstall?: boolean; launch?: boolean } = {}): Promise<number> {
  const platform = deps.platform ?? `${process.platform}-${process.arch}`
  const build = manifest?.platforms[platform]
  if (!manifest || !build) {
    deps.say(manifest
      ? `the desktop app is built for Apple Silicon Macs (darwin-arm64) so far, not ${platform}.`
      : 'this cmdr build has no desktop app (dist/desktop.json is missing).')
    deps.say('`cmdr webapp` opens the same app in your browser.')
    return 1
  }
  const applications = deps.applicationsDir ?? join(homedir(), 'Applications')
  const app = join(applications, manifest.app)
  const record = join(home, 'desktop', 'installed.json')
  const installed = readInstalled(record)
  const current = !reinstall && existsSync(app) && installed?.version === manifest.version && installed.sha256 === build.sha256

  if (!current) {
    if ((deps.running ?? isRunning)(app)) {
      deps.say(`quit ${manifest.app.replace(/\.app$/, '')} first, then run \`cmdr desktop\` again to update it to ${manifest.version}.`)
      return 1
    }
    const work = join(home, 'desktop')
    mkdirSync(work, { recursive: true })
    const zip = join(work, `${manifest.version}.zip`)
    deps.say(`installing the desktop app ${manifest.version} in ${applications}`)
    const digest = deps.localZip
      ? (copyFileSync(deps.localZip, zip), createHash('sha256').update(readFileSync(zip)).digest('hex'))
      : await (deps.download ?? download)(build.url, zip, deps.say)
    if (!deps.localZip && digest !== build.sha256) {
      rmSync(zip, { force: true })
      deps.say(`the download does not match its checksum (${digest.slice(0, 12)}… ≠ ${build.sha256.slice(0, 12)}…); nothing was installed.`)
      return 1
    }
    const staging = mkdtempSync(join(work, 'staging-'))
    try {
      const unzip = spawnSync('ditto', ['-x', '-k', zip, staging], { stdio: 'inherit' })
      if (unzip.status !== 0 || !existsSync(join(staging, manifest.app))) {
        deps.say('could not unpack the desktop app; nothing was installed.')
        return 1
      }
      // Downloaded by cmdr, not a browser: no quarantine flag is set, but clear any to be sure.
      spawnSync('xattr', ['-dr', 'com.apple.quarantine', join(staging, manifest.app)], { stdio: 'ignore' })
      mkdirSync(applications, { recursive: true })
      const previous = `${app}.previous-${process.pid}`
      if (existsSync(app)) renameSync(app, previous)
      renameSync(join(staging, manifest.app), app)
      rmSync(previous, { recursive: true, force: true })
      writeFileSync(record, JSON.stringify({ version: manifest.version, sha256: deps.localZip ? digest : build.sha256 }, null, 2) + '\n')
    } finally {
      rmSync(staging, { recursive: true, force: true })
      rmSync(zip, { force: true })
    }
    deps.say(`installed ${app}`)
  }
  if (launch) (deps.open ?? openApp)(app)
  return 0
}
