import { describe, it, expect, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile, mkdir, readFile, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { resolveStartup, readSavedChoice } from '../../src/llm/startup-resolve.js'
import { PROVIDERS } from '../../src/llm/providers.js'
import { parseEnvFile, loadCmdrEnv, saveToCmdrEnv } from '../../src/config/api-key-store.js'
import { runOnboarding, type OnboardingIO } from '../../src/cli/onboarding.js'
import { DEFAULT_CONFIG } from '../../src/config/defaults.js'

const dirs: string[] = []
async function tmp(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), 'cmdr-start-'))
  dirs.push(d)
  return d
}
afterEach(async () => {
  while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
})

describe('resolveStartup', () => {
  it('falls back to Ollama only when nothing else is known', () => {
    expect(resolveStartup({})).toEqual({ provider: 'ollama', model: undefined, source: 'fallback' })
  })

  it('every hosted provider with a key starts on itself, not on Ollama', () => {
    // Regression: providers whose default model does not name them (groq,
    // together, openrouter, …) used to be re-resolved to Ollama by the REPL.
    for (const spec of PROVIDERS.filter(p => p.kind === 'direct')) {
      const choice = resolveStartup({ keyed: spec.name })
      expect(choice.provider, spec.name).toBe(spec.name)
      expect(choice.model, spec.name).toBe(spec.defaultModel)
    }
  })

  it('no built-in default pins a provider', () => {
    expect((DEFAULT_CONFIG as { defaultProvider?: string }).defaultProvider).toBeUndefined()
  })

  it('applies flag > env > explicit model > saved > key', () => {
    const saved = { provider: 'groq', model: 'llama-3.3-70b-versatile' }
    expect(resolveStartup({ flagProvider: 'anthropic', envProvider: 'openai', saved, keyed: 'xai' }).provider).toBe('anthropic')
    expect(resolveStartup({ envProvider: 'openai', saved, keyed: 'xai' }).provider).toBe('openai')
    expect(resolveStartup({ flagModel: 'claude-sonnet-4-5', saved, keyed: 'xai' })).toMatchObject({ provider: 'anthropic', source: 'model' })
    expect(resolveStartup({ saved, keyed: 'xai' })).toEqual({ provider: 'groq', model: 'llama-3.3-70b-versatile', source: 'saved' })
    expect(resolveStartup({ keyed: 'xai' })).toMatchObject({ provider: 'xai', source: 'key' })
  })

  it('uses the saved model only for the provider it was saved with', () => {
    const saved = { provider: 'groq', model: 'llama-3.3-70b-versatile' }
    expect(resolveStartup({ flagProvider: 'openai', saved }).model).toBe('gpt-5')
  })

  it('ignores an unknown provider name instead of crashing on it', () => {
    expect(resolveStartup({ flagProvider: 'nope', keyed: 'openai' }).provider).toBe('openai')
  })
})

describe('readSavedChoice', () => {
  it('reads what cmdr setup writes, and lets toml override it', async () => {
    const home = await tmp()
    const cwd = await tmp()
    await mkdir(join(home, '.cmdr'), { recursive: true })
    await writeFile(join(home, '.cmdr', 'settings.json'), JSON.stringify({ provider: 'groq', model: 'm1', permissions: {} }))
    expect(await readSavedChoice(cwd, home)).toEqual({ provider: 'groq', model: 'm1' })

    await writeFile(join(cwd, '.cmdr.toml'), 'defaultProvider = "deepseek"\ndefaultModel = "deepseek-chat"\n')
    expect(await readSavedChoice(cwd, home)).toEqual({ provider: 'deepseek', model: 'deepseek-chat' })
  })

  it('derives the provider from a saved model alone', async () => {
    const home = await tmp()
    await mkdir(join(home, '.cmdr'), { recursive: true })
    await writeFile(join(home, '.cmdr', 'config.toml'), 'defaultModel = "qwen3-coder:latest"\n')
    expect(await readSavedChoice(await tmp(), home)).toEqual({ provider: 'ollama', model: 'qwen3-coder:latest' })
  })

  it('is empty with nothing saved', async () => {
    expect(await readSavedChoice(await tmp(), await tmp())).toEqual({ provider: undefined, model: undefined })
  })
})

describe('~/.cmdr/env', () => {
  it('parses the shell forms', () => {
    expect(parseEnvFile([
      '# cmdr', 'export A_KEY="x1"', 'B_KEY=x2', "set -gx C_KEY 'x3'", '$env:D_KEY = "x4"', 'garbage line',
    ].join('\n'))).toEqual({ A_KEY: 'x1', B_KEY: 'x2', C_KEY: 'x3', D_KEY: 'x4' })
  })

  it('saves owner-only, loads back, and never overrides the environment', async () => {
    const home = await tmp()
    const name = `CMDR_TEST_KEY_${Date.now()}`
    await saveToCmdrEnv(name, 'secret-1', home)
    await saveToCmdrEnv(name, 'secret-2', home)
    const file = await readFile(join(home, '.cmdr', 'env'), 'utf-8')
    expect(file.match(new RegExp(`^export ${name}=`, 'gm'))?.length).toBe(1) // replaced, not appended
    expect(file).toContain('secret-2')
    expect(file).not.toContain('secret-1')
    expect((await stat(join(home, '.cmdr', 'env'))).mode & 0o777).toBe(0o600)

    delete process.env[name]
    expect(await loadCmdrEnv(home)).toBe(1)
    expect(process.env[name]).toBe('secret-2')
    process.env[name] = 'from-shell'
    await loadCmdrEnv(home)
    expect(process.env[name]).toBe('from-shell')
    delete process.env[name]
  })
})

describe('runOnboarding', () => {
  function io(answers: string[]): OnboardingIO & { out: string[]; secrets: number } {
    const out: string[] = []
    const state = { out, secrets: 0 }
    return Object.assign(state, {
      print: (l: string) => { out.push(l) },
      ask: async () => answers.shift() ?? '',
      askSecret: async () => { state.secrets++; return answers.shift() ?? '' },
    })
  }

  it('saves the key and the choice, and returns them', async () => {
    const home = await tmp()
    const before = process.env.CMDR_GROQ_API_KEY
    try {
      const t = io(['groq', 'gsk-test', ''])
      const result = await runOnboarding(t, { ollamaUrl: 'http://localhost:11434', home })
      expect(result).toMatchObject({ provider: 'groq', model: 'llama-3.3-70b-versatile' })
      expect(t.secrets).toBe(1)
      expect(await readFile(join(home, '.cmdr', 'env'), 'utf-8')).toContain('CMDR_GROQ_API_KEY="gsk-test"')
      expect(JSON.parse(await readFile(join(home, '.cmdr', 'settings.json'), 'utf-8'))).toEqual({ provider: 'groq', model: 'llama-3.3-70b-versatile' })
      expect(t.out.join('\n')).not.toContain('gsk-test')
    } finally {
      if (before === undefined) delete process.env.CMDR_GROQ_API_KEY
      else process.env.CMDR_GROQ_API_KEY = before
    }
  })

  it('accepts a number and a custom model', async () => {
    const home = await tmp()
    const before = process.env.CMDR_OPENAI_API_KEY
    try {
      const result = await runOnboarding(io(['1', 'sk-x', 'gpt-5-mini']), { ollamaUrl: 'u', home })
      expect(result).toMatchObject({ provider: 'openai', model: 'gpt-5-mini' })
    } finally {
      if (before === undefined) delete process.env.CMDR_OPENAI_API_KEY
      else process.env.CMDR_OPENAI_API_KEY = before
    }
  })

  it('re-asks on an unknown name and leaves cleanly on Enter, saving nothing', async () => {
    const home = await tmp()
    const t = io(['not-a-provider', ''])
    expect(await runOnboarding(t, { ollamaUrl: 'u', home })).toBeNull()
    expect(t.out.join('\n')).toContain('is not a hosted provider')
    await expect(stat(join(home, '.cmdr'))).rejects.toThrow()
  })
})
