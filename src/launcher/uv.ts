/**
 * uv, the tool that installs the engine's Python and dependencies.
 *
 * The version and the per-platform download are pinned by the engine itself (pm/lock.json, with a
 * sha256 for each artifact); cmdr downloads that exact file once, verifies it, and keeps it under
 * the runtime directory. CMDR_UV names a uv to use instead. A uv already on PATH is the fallback
 * when the pinned download is not possible (offline, a proxy Node cannot use).
 */

import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface UvArtifact {
  readonly version: string
  readonly platform: string
  readonly url: string
  readonly sha256: string
}

/** The pm/lock.json key for this machine, e.g. darwin-arm64, linux-x64-musl, win32-x64. */
export function platformKey(platform: NodeJS.Platform = process.platform, arch: string = process.arch,
  isMusl: () => boolean = detectMusl): string {
  const cpu = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'x64' : arch
  if (platform === 'linux' && isMusl()) return `linux-${cpu}-musl`
  return `${platform}-${cpu}`
}

function detectMusl(): boolean {
  try {
    const report = (process.report?.getReport() ?? {}) as { header?: { glibcVersionRuntime?: string } }
    if (report.header?.glibcVersionRuntime) return false
  } catch { /* fall through */ }
  try {
    return readdirSync('/lib').some(name => name.startsWith('ld-musl-'))
  } catch {
    return false
  }
}

export function pinnedUv(engineRoot: string, key: string = platformKey()): UvArtifact {
  const lock = JSON.parse(readFileSync(join(engineRoot, 'pm', 'lock.json'), 'utf-8'))
  const uv = lock?.packages?.uv
  const artifact = uv?.artifacts?.[key]
  if (!uv?.version || !artifact?.url || !artifact?.sha256) {
    throw new Error(`no pinned uv for ${key} in the engine's pm/lock.json`)
  }
  return { version: uv.version, platform: key, url: artifact.url, sha256: artifact.sha256 }
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

async function download(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  const res = await fetchImpl(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status} for ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

function findBinary(dir: string, name: string): string | undefined {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      const found = findBinary(full, name)
      if (found) return found
    } else if (entry === name) {
      return full
    }
  }
  return undefined
}

function onPath(platform: NodeJS.Platform): string | undefined {
  const probe = spawnSync(platform === 'win32' ? 'where' : 'which', ['uv'], { encoding: 'utf-8' })
  const first = probe.status === 0 ? probe.stdout.split(/\r?\n/).find(Boolean) : undefined
  return first?.trim() || undefined
}

export interface UvDeps {
  readonly fetchImpl?: typeof fetch
  readonly platform?: NodeJS.Platform
  readonly key?: string
  readonly log?: (line: string) => void
}

/** A uv binary to run: CMDR_UV, the verified pinned one, or (failing that) uv on PATH. */
export async function ensureUv(engineRoot: string, uvDir: string, env: NodeJS.ProcessEnv = process.env,
  deps: UvDeps = {}): Promise<string> {
  if (env.CMDR_UV) {
    if (!existsSync(env.CMDR_UV)) throw new Error(`CMDR_UV=${env.CMDR_UV} does not exist`)
    return env.CMDR_UV
  }
  const platform = deps.platform ?? process.platform
  const exe = platform === 'win32' ? 'uv.exe' : 'uv'
  let artifact: UvArtifact
  try {
    artifact = pinnedUv(engineRoot, deps.key)
  } catch (err) {
    const fallback = onPath(platform)
    if (fallback) return fallback
    throw err
  }

  const home = join(uvDir, artifact.version)
  const installed = existsSync(home) ? findBinary(home, exe) : undefined
  if (installed) return installed

  try {
    deps.log?.(`downloading uv ${artifact.version} (${artifact.platform})`)
    const data = await download(artifact.url, deps.fetchImpl ?? fetch)
    const digest = sha256(data)
    if (digest !== artifact.sha256) {
      throw new Error(`uv download failed verification: sha256 ${digest}, expected ${artifact.sha256}`)
    }
    const staging = `${home}.partial-${process.pid}`
    rmSync(staging, { recursive: true, force: true })
    mkdirSync(staging, { recursive: true })
    const archive = join(staging, artifact.url.endsWith('.zip') ? 'uv.zip' : 'uv.tar.gz')
    writeFileSync(archive, data)
    // bsdtar (macOS, Windows 10+) and GNU tar both read .tar.gz; bsdtar also reads .zip.
    execFileSync('tar', ['-xf', archive, '-C', staging], { stdio: 'ignore' })
    rmSync(archive)
    const binary = findBinary(staging, exe)
    if (!binary) throw new Error(`the uv archive for ${artifact.platform} has no ${exe}`)
    if (platform !== 'win32') chmodSync(binary, 0o755)
    rmSync(home, { recursive: true, force: true })
    renameSync(staging, home)
    const final = findBinary(home, exe)
    if (!final) throw new Error('uv disappeared after install')
    return final
  } catch (err) {
    const fallback = onPath(platform)
    if (fallback) {
      deps.log?.(`could not install the pinned uv (${(err as Error).message}); using ${fallback}`)
      return fallback
    }
    throw err
  }
}
