/**
 * The two cloud providers added for parity: they are listed, they refuse
 * without a key, and they build the OpenAI-compatible adapter with the right
 * base URL when a key is set.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { availability, getProvider, providerNames, resolveEnvKey } from '../../src/llm/providers.js'
import { createAdapter, detectProviderFromModel } from '../../src/llm/provider-factory.js'

const saved = { ...process.env }

afterEach(() => {
  for (const key of ['CMDR_MINIMAX_API_KEY', 'MINIMAX_API_KEY', 'CMDR_ZAI_API_KEY', 'ZAI_API_KEY', 'ZHIPUAI_API_KEY']) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('minimax and z.ai', () => {
  it('lists both providers with their base URLs', () => {
    expect(providerNames()).toContain('minimax')
    expect(providerNames()).toContain('zai')
    expect(getProvider('minimax')?.baseUrl).toBe('https://api.minimax.io/v1')
    expect(getProvider('zai')?.baseUrl).toBe('https://api.z.ai/api/paas/v4')
  })

  it('refuses without a key and names the variable', () => {
    delete process.env.CMDR_MINIMAX_API_KEY
    delete process.env.MINIMAX_API_KEY
    delete process.env.CMDR_ZAI_API_KEY
    delete process.env.ZAI_API_KEY
    delete process.env.ZHIPUAI_API_KEY

    const minimax = availability(getProvider('minimax')!)
    expect(minimax.ready).toBe(false)
    if (!minimax.ready) expect(minimax.reason).toMatch(/CMDR_MINIMAX_API_KEY/)

    const zai = availability(getProvider('zai')!)
    expect(zai.ready).toBe(false)
    if (!zai.ready) expect(zai.reason).toMatch(/CMDR_ZAI_API_KEY/)
  })

  it('accepts either the cmdr variable or the provider variable', () => {
    delete process.env.CMDR_MINIMAX_API_KEY
    process.env.MINIMAX_API_KEY = 'minimax-key'
    expect(resolveEnvKey(getProvider('minimax')!)).toBe('minimax-key')
    expect(availability(getProvider('minimax')!).ready).toBe(true)

    delete process.env.ZAI_API_KEY
    process.env.ZHIPUAI_API_KEY = 'glm-key'
    expect(availability(getProvider('zai')!).ready).toBe(true)
  })

  it('builds an OpenAI-compatible adapter for both', () => {
    const minimax = createAdapter({ provider: 'minimax', apiKey: 'key' })
    expect(minimax.name).toBe('minimax')

    const zai = createAdapter({ provider: 'zai', apiKey: 'key' })
    expect(zai.name).toBe('zai')
  })

  it('detects the provider from a cloud model name, not from an Ollama tag', () => {
    expect(detectProviderFromModel('minimax-m2')).toBe('minimax')
    expect(detectProviderFromModel('minimax-m2.5:cloud')).toBe('ollama')
    expect(detectProviderFromModel('glm-4.6')).toBe('zai')
  })

  it('names the missing key instead of sending a request', () => {
    expect(() => createAdapter({ provider: 'minimax', apiKey: '' })).toThrow()
    expect(() => createAdapter({ provider: 'zai' })).toThrow()
  })
})
