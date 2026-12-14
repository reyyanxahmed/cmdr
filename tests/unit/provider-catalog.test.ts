/**
 * The provider catalogue: 50+ providers with a key, and Ollama as one optional
 * local entry — not the thing everything else depends on.
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  PROVIDERS,
  availability,
  defaultModelFor,
  detectProviderFromModel,
  firstKeyedProvider,
  getProvider,
  providerNames,
} from '../../src/llm/providers.js'
import { createAdapter } from '../../src/llm/provider-factory.js'
import { OllamaAdapter } from '../../src/llm/ollama.js'

const saved = { ...process.env }

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in saved)) delete process.env[key]
  }
  for (const [key, value] of Object.entries(saved)) process.env[key] = value
})

describe('provider catalogue', () => {
  it('reaches the 50 mark, with unique names', () => {
    expect(PROVIDERS.length).toBeGreaterThanOrEqual(50)
    const names = providerNames()
    expect(new Set(names).size).toBe(names.length)
  })

  it('gives every direct provider a key, a default model and a way to reach it', () => {
    for (const spec of PROVIDERS) {
      expect(['direct', 'local', 'oauth']).toContain(spec.kind)
      expect(spec.label.length).toBeGreaterThan(1)
      if (spec.kind === 'direct') {
        expect(spec.envKeys?.length ?? 0).toBeGreaterThan(0)
        expect(spec.defaultModel).toBeTruthy()
        expect(Boolean(spec.baseUrl || spec.endpointEnv)).toBe(true)
      }
      if (spec.kind === 'local') expect(spec.baseUrl).toBeTruthy()
    }
  })

  it('includes Mistral, Codex and the hosts cmdr already had', () => {
    for (const name of ['mistral', 'codex', 'openai', 'anthropic', 'google', 'groq', 'deepseek', 'openrouter', 'xai', 'zai', 'minimax', 'ollama']) {
      expect(getProvider(name)).toBeDefined()
    }
    expect(getProvider('mistral')?.baseUrl).toBe('https://api.mistral.ai/v1')
    expect(getProvider('codex')?.defaultModel).toBe('gpt-5-codex')
  })

  it('makes Ollama one local provider, not a requirement', () => {
    expect(getProvider('ollama')?.kind).toBe('local')
    expect(availability(getProvider('ollama')!).ready).toBe(true)
    expect(PROVIDERS.filter(spec => spec.kind === 'local').length).toBeGreaterThanOrEqual(2)
  })

  it('builds an adapter for a keyed provider and for Anthropic', () => {
    const mistral = createAdapter({ provider: 'mistral', apiKey: 'test' })
    expect(mistral.name).toBe('mistral')
    const anthropic = createAdapter({ provider: 'anthropic', apiKey: 'test' })
    expect(anthropic.name).toBe('anthropic')
    const ollama = createAdapter({ provider: 'ollama', ollamaUrl: 'http://localhost:11434' })
    expect(ollama).toBeInstanceOf(OllamaAdapter)
  })

  it('refuses an unknown provider with the catalogue in the message', () => {
    expect(() => createAdapter({ provider: 'nope' })).toThrow(/Unknown provider/)
    expect(() => createAdapter({ provider: 'nope' })).toThrow(/openai/)
  })

  it('finds the first key present, and names the missing variable', () => {
    delete process.env.CMDR_OPENROUTER_API_KEY
    delete process.env.OPENROUTER_API_KEY
    const state = availability(getProvider('openrouter')!)
    expect(state.ready).toBe(false)
    if (!state.ready) expect(state.action).toContain('OPENROUTER_API_KEY')

    process.env.OPENROUTER_API_KEY = 'test'
    expect(firstKeyedProvider()).toBeDefined()
    expect(availability(getProvider('openrouter')!).ready).toBe(true)
  })

  it('suggests a provider from a model, and prefers an Ollama tag', () => {
    expect(detectProviderFromModel('claude-sonnet-4-5')).toBe('anthropic')
    expect(detectProviderFromModel('mistral-large-latest')).toBe('mistral')
    expect(detectProviderFromModel('gpt-5-codex')).toBe('openai')
    expect(detectProviderFromModel('qwen3-coder:latest')).toBe('ollama')
    expect(detectProviderFromModel('some-local:7b')).toBe('ollama')
    expect(defaultModelFor('mistral')).toBe('mistral-large-latest')
  })
})
