import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishShim, shimScript, stableNode } from '../../src/launcher/shim.js'
import { desktop, type DesktopManifest } from '../../src/launcher/desktop.js'

const dirs: string[] = []
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'cmdr-desktop-'))
  dirs.push(d)
  return d
}
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })

describe('the published launcher (shim)', () => {
  it('runs this launcher with absolute, quoted paths', () => {
    const script = shimScript("/opt/node's/bin/node", '/x/dist/bin/cmdr.js')
    expect(script.startsWith('#!/bin/sh\n')).toBe(true)
    expect(script).toContain(`exec '/opt/node'\\''s/bin/node' '/x/dist/bin/cmdr.js' "$@"`)
  })

  it.skipIf(process.platform === 'win32')('is written once, executable, and only rewritten when it changes', () => {
    const home = tmp()
    const entry = join(home, 'cmdr.js')
    writeFileSync(entry, '')
    const target = publishShim(home, entry, '/usr/bin/node')!
    expect(target).toBe(join(home, 'bin', 'cmdr'))
    expect(statSync(target).mode & 0o111).not.toBe(0)
    const first = statSync(target).mtimeMs
    publishShim(home, entry, '/usr/bin/node')
    expect(statSync(target).mtimeMs).toBe(first)
    publishShim(home, entry, '/other/node')
    expect(readFileSync(target, 'utf8')).toContain('/other/node')
  })

  it('is not published when the launcher entry is missing (a development checkout)', () => {
    const home = tmp()
    expect(publishShim(home, join(home, 'nope.js'))).toBeNull()
    expect(existsSync(join(home, 'bin'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('prefers a PATH entry that resolves to this Node (survives upgrades)', () => {
    const dir = tmp()
    const real = join(dir, 'Cellar-node')
    writeFileSync(real, '')
    mkdirSync(join(dir, 'bin'))
    symlinkSync(real, join(dir, 'bin', 'node'))
    expect(stableNode(real, `/nowhere:${join(dir, 'bin')}`)).toBe(join(dir, 'bin', 'node'))
    expect(stableNode(real, '/nowhere')).toBe(real)
  })
})

const onMac = process.platform === 'darwin'

/** A zip holding Cmdr.app (made with ditto, as releases are), and its sha256. */
function appZip(dir: string, marker: string): { zip: string; sha256: string } {
  const app = join(dir, 'src', 'Cmdr.app', 'Contents')
  mkdirSync(app, { recursive: true })
  writeFileSync(join(app, 'marker'), marker)
  const zip = join(dir, `${marker}.zip`)
  spawnSync('ditto', ['-c', '-k', '--keepParent', join(dir, 'src', 'Cmdr.app'), zip])
  rmSync(join(dir, 'src'), { recursive: true, force: true })
  return { zip, sha256: createHash('sha256').update(readFileSync(zip)).digest('hex') }
}

function manifest(version: string, sha256: string): DesktopManifest {
  return { version, app: 'Cmdr.app', platforms: { 'darwin-arm64': { url: 'https://example.invalid/app.zip', sha256 } } }
}

describe('cmdr desktop', () => {
  it('says what to use instead when there is no build for this machine', async () => {
    const lines: string[] = []
    const say = (l: string) => lines.push(l)
    expect(await desktop(null, tmp(), { say })).toBe(1)
    expect(await desktop(manifest('5.0.1', 'x'), tmp(), { say, platform: 'linux-x64' })).toBe(1)
    expect(lines.join('\n')).toContain('cmdr webapp')
  })

  it.skipIf(!onMac)('installs a verified build at a stable path, then opens it', async () => {
    const dir = tmp()
    const { zip, sha256 } = appZip(dir, 'v1')
    const opened: string[] = []
    const deps = {
      say: () => {}, platform: 'darwin-arm64', applicationsDir: join(dir, 'Applications'),
      running: () => false, open: (a: string) => opened.push(a),
      download: async (_url: string, file: string) => {
        writeFileSync(file, readFileSync(zip))
        return sha256
      },
    }
    expect(await desktop(manifest('5.0.1', sha256), join(dir, 'home'), deps)).toBe(0)
    const app = join(dir, 'Applications', 'Cmdr.app')
    expect(readFileSync(join(app, 'Contents', 'marker'), 'utf8')).toBe('v1')
    expect(opened).toEqual([app])
    // Current: opened again without a download.
    let downloads = 0
    expect(await desktop(manifest('5.0.1', sha256), join(dir, 'home'),
      { ...deps, download: async () => { downloads++; return '' } })).toBe(0)
    expect(downloads).toBe(0)
  })

  it.skipIf(!onMac)('installs nothing when the download does not match its checksum', async () => {
    const dir = tmp()
    const { zip } = appZip(dir, 'evil')
    const deps = {
      say: () => {}, platform: 'darwin-arm64', applicationsDir: join(dir, 'Applications'), running: () => false,
      open: () => { throw new Error('must not open') },
      download: async (_url: string, file: string) => {
        writeFileSync(file, readFileSync(zip))
        return createHash('sha256').update(readFileSync(zip)).digest('hex')
      },
    }
    expect(await desktop(manifest('5.0.1', 'f'.repeat(64)), join(dir, 'home'), deps)).toBe(1)
    expect(existsSync(join(dir, 'Applications', 'Cmdr.app'))).toBe(false)
  })

  it.skipIf(!onMac)('does not replace an app that is running', async () => {
    const dir = tmp()
    const lines: string[] = []
    const deps = {
      say: (l: string) => lines.push(l), platform: 'darwin-arm64', applicationsDir: join(dir, 'Applications'),
      running: () => true, open: () => {}, download: async () => { throw new Error('must not download') },
    }
    expect(await desktop(manifest('5.0.2', 'a'.repeat(64)), join(dir, 'home'), deps)).toBe(1)
    expect(lines.join('\n')).toMatch(/quit Cmdr first/)
  })
})
