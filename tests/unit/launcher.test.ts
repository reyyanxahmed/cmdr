import { describe, expect, it, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { engineRoot, runtimeLayout, runtimeRoot, cmdrHome } from '../../src/launcher/paths.js'
import { ensureUv, pinnedUv, platformKey, sha256 } from '../../src/launcher/uv.js'
import {
  cleanEnv, engineEnv, removeOtherVersions, runtimeState, syncArgs, uvEnv,
} from '../../src/launcher/runtime.js'
import { looksLikeV4Sessions, moveLegacyV4 } from '../../src/launcher/legacy.js'
import { main } from '../../src/launcher/index.js'

const dirs: string[] = []
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'cmdr-launcher-'))
  dirs.push(d)
  return d
}
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }) })

function engineAt(dir: string): string {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'pyproject.toml'), '[project]\nname = "cmdr-agent"\n')
  return dir
}

describe('paths', () => {
  it('prefers the staged engine, then the vendored one, unless CMDR_ENGINE_ROOT says otherwise', () => {
    const root = tmp()
    expect(engineRoot({}, root)).toBe(join(root, 'vendor', 'engine')) // nothing there yet: the checkout default
    engineAt(join(root, 'vendor', 'engine'))
    expect(engineRoot({}, root)).toBe(join(root, 'vendor', 'engine'))
    engineAt(join(root, 'dist', 'engine'))
    expect(engineRoot({}, root)).toBe(join(root, 'dist', 'engine'))
    engineAt(join(root, 'engine')) // the launcher running from dist/, where dist/ is the package root
    expect(engineRoot({}, root)).toBe(join(root, 'engine'))
    expect(engineRoot({ CMDR_ENGINE_ROOT: '/elsewhere' }, root)).toBe('/elsewhere')
  })

  it('keeps the runtime under the engine home, and never claims the engine\'s CMDR_RUNTIME_DIR', () => {
    expect(runtimeRoot({ CMDR_HOME: '/h' })).toBe('/h/runtime')
    expect(runtimeRoot({ CMDR_HOME: '/h', CMDR_RUNTIME_DIR: '/engine-tools' })).toBe('/h/runtime')
    expect(runtimeRoot({ CMDR_ENGINE_RUNTIME: '/r' })).toBe('/r')
    expect(cmdrHome({ CMDR_HOME: '/h' })).toBe('/h')
  })

  it('gives each cmdr version its own virtualenv', () => {
    const a = runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: '/r' }, 'darwin')
    expect(a.venv).toBe('/r/engine-5.0.0')
    expect(a.python).toBe('/r/engine-5.0.0/bin/python')
    expect(runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: '/r' }, 'win32').python).toBe(join('/r/engine-5.0.0', 'Scripts', 'python.exe'))
  })
})

describe('uv', () => {
  it('maps this machine onto the pin keys', () => {
    expect(platformKey('darwin', 'arm64', () => false)).toBe('darwin-arm64')
    expect(platformKey('linux', 'x64', () => false)).toBe('linux-x64')
    expect(platformKey('linux', 'arm64', () => true)).toBe('linux-arm64-musl')
    expect(platformKey('win32', 'x64', () => false)).toBe('win32-x64')
  })

  it('reads the engine\'s own pin (the real lock file)', () => {
    const pin = pinnedUv(join(process.cwd(), 'vendor', 'engine'), 'linux-x64')
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pin.url).toMatch(/^https:\/\/github\.com\/astral-sh\/uv\/releases\//)
    expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  function fakeEngine(archive: Buffer, key = 'darwin-arm64', url = 'https://example.invalid/uv.tar.gz'): string {
    const engine = engineAt(join(tmp(), 'engine'))
    mkdirSync(join(engine, 'pm'))
    writeFileSync(join(engine, 'pm', 'lock.json'), JSON.stringify({
      packages: { uv: { version: '9.9.9', artifacts: { [key]: { url, sha256: sha256(archive) } } } },
    }))
    return engine
  }

  function uvArchive(): Buffer {
    const src = tmp()
    mkdirSync(join(src, 'uv-pkg'))
    writeFileSync(join(src, 'uv-pkg', 'uv'), '#!/bin/sh\necho fake uv\n')
    const out = join(tmp(), 'uv.tar.gz')
    expect(spawnSync('tar', ['-czf', out, '-C', src, 'uv-pkg']).status).toBe(0)
    return readFileSync(out)
  }

  it('downloads the pinned archive once, verifies it, and installs the binary', async () => {
    const archive = uvArchive()
    const engine = fakeEngine(archive)
    const uvDir = join(tmp(), 'uv')
    let downloads = 0
    const fetchImpl = (async () => { downloads++; return new Response(archive) }) as unknown as typeof fetch
    const first = await ensureUv(engine, uvDir, {}, { fetchImpl, key: 'darwin-arm64', platform: 'darwin' })
    expect(first).toBe(join(uvDir, '9.9.9', 'uv-pkg', 'uv'))
    expect(spawnSync(first).stdout.toString()).toContain('fake uv')
    const again = await ensureUv(engine, uvDir, {}, { fetchImpl, key: 'darwin-arm64', platform: 'darwin' })
    expect(again).toBe(first)
    expect(downloads).toBe(1)
  })

  it('never installs an archive whose hash does not match the pin', async () => {
    const engine = fakeEngine(uvArchive())
    const uvDir = join(tmp(), 'uv')
    const tampered = (async () => new Response(Buffer.from('not the pinned file'))) as unknown as typeof fetch
    const logs: string[] = []
    try {
      await ensureUv(engine, uvDir, {}, { fetchImpl: tampered, key: 'darwin-arm64', platform: 'darwin', log: l => logs.push(l) })
    } catch (err) {
      expect((err as Error).message).toMatch(/verification/)
    }
    // Whatever happened next (a uv on PATH may stand in), the bad archive was not installed.
    expect(existsSync(join(uvDir, '9.9.9'))).toBe(false)
    if (logs.length > 1) expect(logs.join('\n')).toMatch(/verification/)
  })

  it('uses CMDR_UV when set', async () => {
    const fake = join(tmp(), 'my-uv')
    writeFileSync(fake, '')
    expect(await ensureUv('/no/engine', '/no/dir', { CMDR_UV: fake })).toBe(fake)
    await expect(ensureUv('/no/engine', '/no/dir', { CMDR_UV: '/does/not/exist' })).rejects.toThrow(/does not exist/)
  })
})

describe('runtime', () => {
  it('is missing until a marker for this version exists, and relinks when the package moves', () => {
    const layout = runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: tmp() }, 'darwin')
    expect(runtimeState(layout, '5.0.0', '/pkg/engine')).toBe('missing')
    mkdirSync(join(layout.venv, 'bin'), { recursive: true })
    writeFileSync(layout.python, '')
    writeFileSync(layout.marker, JSON.stringify({ version: '5.0.0', engineRoot: '/pkg/engine', createdAt: 'x' }))
    expect(runtimeState(layout, '5.0.0', '/pkg/engine')).toBe('ready')
    expect(runtimeState(layout, '5.0.0', '/moved/engine')).toBe('relink')
    expect(runtimeState(layout, '5.1.0', '/pkg/engine')).toBe('missing')
  })

  it('syncs exactly the locked runtime dependencies, without building into the package', () => {
    expect(syncArgs('/e')).toEqual(['sync', '--project', '/e', '--frozen', '--no-dev', '--no-install-project'])
  })

  it('keeps every uv write under the runtime directory and uses managed Python', () => {
    const layout = runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: '/r' }, 'darwin')
    const env = uvEnv(layout, { PATH: '/bin', VIRTUAL_ENV: '/users/venv' })
    expect(env.UV_PROJECT_ENVIRONMENT).toBe('/r/engine-5.0.0')
    expect(env.UV_PYTHON_INSTALL_DIR).toBe('/r/python')
    expect(env.UV_CACHE_DIR).toBe('/r/cache')
    expect(env.UV_PYTHON_PREFERENCE).toBe('only-managed')
    expect(env.UV_NO_CONFIG).toBe('1')
    expect('VIRTUAL_ENV' in env).toBe(false)
  })

  it('runs the engine isolated from the user\'s Python setup, on cmdr\'s Node', () => {
    const layout = runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: '/r' }, 'darwin')
    const env = engineEnv(layout, { PATH: '/bin', PYTHONPATH: '/x', PYTHONHOME: '/y' })
    expect(env.PYTHONPYCACHEPREFIX).toBe('/r/pycache')
    expect(env.PYTHONNOUSERSITE).toBe('1')
    expect(env.CMDR_NODE).toBe(process.execPath)
    expect('PYTHONPATH' in env || 'PYTHONHOME' in env).toBe(false)
    expect(engineEnv(layout, { CMDR_NODE: '/my/node' }).CMDR_NODE).toBe('/my/node')
    // No key ever reaches a child as the string "undefined".
    expect(Object.values(cleanEnv({ A: 'a', B: undefined }))).toEqual(['a'])
  })

  it('removes other versions\' runtimes, and only those', () => {
    const root = tmp()
    for (const name of ['engine-4.9.0', 'engine-5.0.0', 'python', 'uv']) mkdirSync(join(root, name))
    const layout = runtimeLayout('5.0.0', { CMDR_ENGINE_RUNTIME: root }, 'darwin')
    expect(removeOtherVersions(layout)).toEqual(['engine-4.9.0'])
    expect(readdirSync(root).sort()).toEqual(['engine-5.0.0', 'python', 'uv'])
  })
})

describe('cmdr 4 files', () => {
  it('moves cmdr 4\'s own files aside once, and leaves the engine\'s alone', () => {
    const home = tmp()
    mkdirSync(join(home, 'sessions'))
    writeFileSync(join(home, 'sessions', 's1.json'), JSON.stringify({ id: 's1', messages: [] }))
    writeFileSync(join(home, 'settings.json'), '{}')
    writeFileSync(join(home, 'env'), 'export X=1\n')
    writeFileSync(join(home, 'config.yaml'), 'model: {}\n')
    expect(moveLegacyV4(home).sort()).toEqual(['env', 'sessions', 'settings.json'])
    expect(readdirSync(home).sort()).toEqual(['config.yaml', 'legacy-v4'])
    expect(existsSync(join(home, 'legacy-v4', 'sessions', 's1.json'))).toBe(true)
    writeFileSync(join(home, 'env'), 'again\n')
    expect(moveLegacyV4(home)).toEqual([]) // once only
  })

  it('does not take the engine\'s own sessions directory', () => {
    const home = tmp()
    mkdirSync(join(home, 'sessions'))
    writeFileSync(join(home, 'sessions', 'transcript.json'), JSON.stringify({ turns: [] }))
    expect(looksLikeV4Sessions(join(home, 'sessions'))).toBe(false)
    expect(moveLegacyV4(home)).toEqual([])
    expect(existsSync(join(home, 'sessions', 'transcript.json'))).toBe(true)
  })
})

describe('cmdr runtime', () => {
  it('reports and resets the runtime without starting the engine', async () => {
    const root = tmp()
    const env = { ...process.env, CMDR_ENGINE_RUNTIME: root }
    mkdirSync(join(root, 'engine-anything'), { recursive: true })
    const layout = runtimeLayout(JSON.parse(readFileSync('package.json', 'utf-8')).version, env)
    mkdirSync(layout.venv, { recursive: true })
    expect(await main(['runtime', 'status'], env)).toBe(0)
    expect(await main(['runtime', 'reset'], env)).toBe(0)
    expect(existsSync(layout.venv)).toBe(false)
    expect(await main(['runtime', 'nonsense'], env)).toBe(2)
  })

  it('answers uninstall itself and deletes nothing', async () => {
    const home = tmp()
    writeFileSync(join(home, 'config.yaml'), 'x')
    expect(await main(['uninstall'], { ...process.env, CMDR_HOME: home })).toBe(0)
    expect(existsSync(join(home, 'config.yaml'))).toBe(true)
  })
})
