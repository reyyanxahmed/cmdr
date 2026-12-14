/**
 * Hosted gateway: configured or refused, never a silent local fallback.
 */

import { describe, expect, it } from 'vitest'
import { gatewayConfig, gatewayExecute } from '../../src/tools/gateway.js'

describe('hosted gateway', () => {
  it('names the missing URL', async () => {
    const result = await gatewayConfig({ url: '', token: '' })
    expect(result.ready).toBe(false)
    if (!result.ready) {
      expect(result.reason).toMatch(/not configured/)
      expect(result.action).toMatch(/CMDR_GATEWAY_URL/)
    }
  })

  it('names the missing portal sign-in', async () => {
    const result = await gatewayConfig({
      url: 'https://gateway.example.test',
      loadTokensImpl: async () => null,
    })
    expect(result.ready).toBe(false)
    if (!result.ready) {
      expect(result.reason).toMatch(/Signed out/)
      expect(result.action).toMatch(/sign in/)
    }
  })

  it('uses the portal token when there is no environment token', async () => {
    const result = await gatewayConfig({
      url: 'https://gateway.example.test/',
      loadTokensImpl: async () => ({
        accessToken: 'token',
        tokenType: 'Bearer',
        scope: '',
      }),
    })
    expect(result.ready).toBe(true)
    if (result.ready) {
      expect(result.config.url).toBe('https://gateway.example.test')
      expect(result.config.token).toBe('token')
    }
  })

  it('executes a tool with the bearer token', async () => {
    const requests: { url: string; init?: RequestInit }[] = []
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      requests.push({ url, init })
      return new Response(JSON.stringify({ data: { ok: true } }), { status: 200 })
    }) as typeof fetch

    const result = await gatewayExecute('bash', { command: 'ls' }, {
      url: 'https://gateway.example.test',
      token: 'secret',
      fetchImpl,
    })

    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ ok: true })
    expect(requests[0].url).toBe('https://gateway.example.test/v1/tools/execute')
    expect((requests[0].init?.headers as Record<string, string>).authorization).toBe('Bearer secret')
  })

  it('reports the gateway’s error instead of pretending success', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: 'policy denied' }), { status: 403 })) as typeof fetch
    const result = await gatewayExecute('bash', {}, { url: 'https://gateway.example.test', token: 't', fetchImpl })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/policy denied/)
  })

  it('does not execute when it is not configured', async () => {
    const result = await gatewayExecute('bash', {}, { url: '', token: '' })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/CMDR_GATEWAY_URL/)
  })
})
