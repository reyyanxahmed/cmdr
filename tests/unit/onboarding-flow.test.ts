import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { checkKey, rankModels } from '../../src/cli/onboarding/key-check.js'
import { detectEnvironment, providerChoices, type Detected } from '../../src/cli/onboarding/flow.js'
import { shouldOnboard } from '../../src/cli/onboarding/index.js'
import { readSettings, updateSettings } from '../../src/config/settings-file.js'
import { getProvider } from '../../src/llm/providers.js'

const dirs: string[] = []
async function tmp() { const d = await mkdtemp(join(tmpdir(), 'cmdr-flow-')); dirs.push(d); return d }
afterEach(async () => { while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true }) })

function fakeFetch(handler: (url: string, init?: RequestInit) => { status: number; body?: unknown } | Error) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> })
    const r = handler(String(url), init)
    if (r instanceof Error) throw r
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status })
  }) as typeof fetch
  return { impl, calls }
}

describe('checkKey', () => {
  it('asks an OpenAI-style provider for /models with a bearer key', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { data: [{ id: 'llama-3.3-70b-versatile' }, { id: 'whisper-large-v3' }] } }))
    const r = await checkKey(getProvider('groq')!, 'gsk-1', { fetchImpl: f.impl })
    expect(r).toEqual({ status: 'valid', models: ['llama-3.3-70b-versatile', 'whisper-large-v3'] })
    expect(f.calls[0].url).toBe('https://api.groq.com/openai/v1/models')
    expect(f.calls[0].headers.Authorization).toBe('Bearer gsk-1')
  })

  it('uses x-api-key and /v1/models for Anthropic', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { data: [{ id: 'claude-sonnet-4-5' }] } }))
    const r = await checkKey(getProvider('anthropic')!, 'sk-ant', { fetchImpl: f.impl })
    expect(r.status).toBe('valid')
    expect(f.calls[0].url).toBe('https://api.anthropic.com/v1/models?limit=100')
    expect(f.calls[0].headers['x-api-key']).toBe('sk-ant')
    expect(f.calls[0].headers.Authorization).toBeUndefined()
  })

  it('strips the models/ prefix Gemini returns', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { data: [{ id: 'models/gemini-2.5-pro' }] } }))
    expect(await checkKey(getProvider('google')!, 'k', { fetchImpl: f.impl })).toEqual({ status: 'valid', models: ['gemini-2.5-pro'] })
  })

  it('tells a rejected key from an unreachable provider', async () => {
    expect((await checkKey(getProvider('openai')!, 'k', { fetchImpl: fakeFetch(() => ({ status: 401 })).impl })).status).toBe('rejected')
    expect((await checkKey(getProvider('openai')!, 'k', { fetchImpl: fakeFetch(() => ({ status: 403 })).impl })).status).toBe('rejected')
    expect((await checkKey(getProvider('openai')!, 'k', { fetchImpl: fakeFetch(() => ({ status: 503 })).impl })).status).toBe('unreachable')
    expect((await checkKey(getProvider('openai')!, 'k', { fetchImpl: fakeFetch(() => new Error('ENOTFOUND')).impl })).status).toBe('unreachable')
  })

  it('times out rather than hanging', async () => {
    const hang = (async (_u: string, init?: RequestInit) => new Promise((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })) as typeof fetch
    const r = await checkKey(getProvider('openai')!, 'k', { fetchImpl: hang, timeoutMs: 50 })
    expect(r).toMatchObject({ status: 'unreachable' })
  })

  it('does not guess an endpoint it does not have', async () => {
    const before = process.env.AZURE_OPENAI_ENDPOINT
    delete process.env.AZURE_OPENAI_ENDPOINT
    delete process.env.CMDR_AZURE_BASE_URL
    const f = fakeFetch(() => ({ status: 200 }))
    expect((await checkKey(getProvider('azure')!, 'k', { fetchImpl: f.impl })).status).toBe('unchecked')
    expect(f.calls).toHaveLength(0)
    if (before !== undefined) process.env.AZURE_OPENAI_ENDPOINT = before
  })
})

describe('rankModels', () => {
  it('puts the preferred model first and non-chat models last', () => {
    expect(rankModels(['whisper-1', 'gpt-4o-mini', 'text-embedding-3', 'gpt-5', 'gpt-4.1'], 'gpt-4.1'))
      .toEqual(['gpt-4.1', 'gpt-5', 'gpt-4o-mini', 'text-embedding-3', 'whisper-1'])
  })
})

describe('detectEnvironment and providerChoices', () => {
  it('finds keys once per variable and a running Ollama', async () => {
    const saved = { ...process.env }
    try {
      for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN$/.test(k)) delete process.env[k]
      process.env.OPENAI_API_KEY = 'x'
      const f = fakeFetch(() => ({ status: 200, body: { models: [{ name: 'qwen3-coder:latest' }] } }))
      const d = await detectEnvironment('http://localhost:11434/', f.impl)
      expect(d.keyed).toEqual([{ provider: 'openai', envVar: 'OPENAI_API_KEY' }])
      expect(d.ollama).toEqual({ url: 'http://localhost:11434', reachable: true, models: ['qwen3-coder:latest'] })
    } finally {
      process.env = saved
    }
  })

  it('reports Ollama offline when it does not answer', async () => {
    const d = await detectEnvironment('http://localhost:1', fakeFetch(() => new Error('ECONNREFUSED')).impl)
    expect(d.ollama.reachable).toBe(false)
  })

  const none: Detected = { keyed: [], ollama: { url: 'u', reachable: false, models: [] } }

  it('lists what is ready first, then featured providers, then local Ollama', () => {
    const d: Detected = { keyed: [{ provider: 'deepseek', envVar: 'DEEPSEEK_API_KEY' }], ollama: { url: 'u', reachable: true, models: ['a'] } }
    const list = providerChoices(d)
    expect(list.slice(0, 3).map(c => [c.provider, c.badge])).toEqual([['deepseek', 'key found'], ['ollama', 'running'], ['anthropic', undefined]])
    expect(new Set(list.map(c => c.provider)).size).toBe(list.length)
    expect(providerChoices(none).at(-1)).toMatchObject({ provider: 'ollama', badge: 'local' })
  })

  it('searches every provider, best match first, and never offers the oauth portal', () => {
    expect(providerChoices(none, 'gro').map(c => c.provider).slice(0, 2)).toEqual(['groq', 'xai'])
    expect(providerChoices(none, 'cerebras').map(c => c.provider)).toEqual(['cerebras'])
    expect(providerChoices(none, 'studio').map(c => c.provider)).toContain('lmstudio')
    expect(providerChoices(none, 'portal')).toEqual([])
  })
})

describe('settings.json', () => {
  it('merges writers instead of overwriting each other', async () => {
    const home = await tmp()
    await updateSettings({ provider: 'groq', model: 'm', theme: 'nord', onboarded: true }, home)
    await updateSettings({ allowedTools: ['bash'], permissionMode: 'normal' }, home)
    expect(await readSettings(home)).toEqual({
      provider: 'groq', model: 'm', theme: 'nord', onboarded: true, allowedTools: ['bash'], permissionMode: 'normal',
    })
    await updateSettings({ theme: undefined }, home)
    expect((await readSettings(home)).theme).toBeUndefined()
  })

  it('survives a corrupt file', async () => {
    const home = await tmp()
    await mkdir(join(home, '.cmdr'), { recursive: true })
    await writeFile(join(home, '.cmdr', 'settings.json'), '{not json')
    expect(await readSettings(home)).toEqual({})
    await updateSettings({ provider: 'openai' }, home)
    expect(JSON.parse(await readFile(join(home, '.cmdr', 'settings.json'), 'utf-8'))).toEqual({ provider: 'openai' })
  })
})

describe('shouldOnboard', () => {
  it('runs once, in a terminal, outside CI, unless skipped', async () => {
    const home = await tmp()
    expect(await shouldOnboard({ interactive: true, home, env: {} })).toBe(true)
    expect(await shouldOnboard({ interactive: false, home, env: {} })).toBe(false)
    expect(await shouldOnboard({ interactive: true, home, env: { CI: 'true' } })).toBe(false)
    expect(await shouldOnboard({ interactive: true, home, env: { CMDR_SKIP_ONBOARDING: '1' } })).toBe(false)
    await updateSettings({ onboarded: true }, home)
    expect(await shouldOnboard({ interactive: true, home, env: {} })).toBe(false)
  })
})

describe('PermissionManager and settings.json', () => {
  it('saving an always-allow keeps the provider, model and theme', async () => {
    // A temporary home, passed in: vitest workers cannot redirect os.homedir().
    const home = await tmp()
    await updateSettings({ provider: 'groq', model: 'm', theme: 'nord', onboarded: true, permissionMode: 'yolo' }, home)
    const { PermissionManager } = await import('../../src/core/permissions.js')
    const pm = new PermissionManager('normal', { home })
    await pm.loadSettings()
    expect(pm.getMode()).toBe('yolo') // the wizard's choice is applied at start
    await (pm as unknown as { saveSettings(): Promise<void> }).saveSettings()
    expect(await readSettings(home)).toMatchObject({ provider: 'groq', model: 'm', theme: 'nord', onboarded: true, permissionMode: 'yolo' })
  })
})
