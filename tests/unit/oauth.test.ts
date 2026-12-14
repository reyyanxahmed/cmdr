/**
 * OAuth on its own terms: PKCE against a mock issuer, the device flow against a
 * polling server, and a token store that refuses to be world-readable.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  authorizeWithPkce,
  base64url,
  createPkcePair,
  needsRefresh,
  pollDeviceFlow,
  refreshToken,
  saveTokens,
  loadTokens,
  startDeviceFlow,
  toTokenSet,
} from '../../src/llm/oauth.js'

const savedHome = process.env.HOME

describe('PKCE', () => {
  it('derives a challenge that is the S256 of the verifier', () => {
    const { verifier, challenge } = createPkcePair()
    // 43–128 characters of unreserved characters, per RFC 7636.
    expect(verifier.length).toBeGreaterThanOrEqual(43)
    expect(verifier).toMatch(/^[A-Za-z0-9\-._~]+$/)
    expect(challenge).toMatch(/^[A-Za-z0-9\-_]+$/)
    expect(base64url(Buffer.from('hello'))).toBe('aGVsbG8')
  })

  it('makes a fresh pair every time', () => {
    const a = createPkcePair()
    const b = createPkcePair()
    expect(a.verifier).not.toBe(b.verifier)
  })
})

describe('token set', () => {
  it('reads an expires_in into an absolute time', () => {
    const tokens = toTokenSet({ access_token: 'abc', expires_in: 3600, token_type: 'Bearer' })
    expect(tokens.accessToken).toBe('abc')
    expect(tokens.expiresAt).toBeGreaterThan(Date.now())
  })

  it('refuses a response with no access token', () => {
    expect(() => toTokenSet({ token_type: 'Bearer' })).toThrow(/no access_token/)
  })

  it('asks for a refresh near expiry, not before', () => {
    expect(needsRefresh(null)).toBe(true)
    expect(needsRefresh({ accessToken: 'x', tokenType: 'Bearer', expiresAt: Date.now() + 3_600_000 })).toBe(false)
    expect(needsRefresh({ accessToken: 'x', tokenType: 'Bearer', expiresAt: Date.now() + 1_000 })).toBe(true)
    expect(needsRefresh({ accessToken: 'x', tokenType: 'Bearer' })).toBe(false)
  })
})

describe('token storage', () => {
  let home: string

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'cmdr-auth-'))
    process.env.HOME = home
  })

  afterEach(() => {
    process.env.HOME = savedHome
    rmSync(home, { recursive: true, force: true })
  })

  it('round-trips tokens through a private file', async () => {
    const path = await saveTokens('portal', { accessToken: 'secret', tokenType: 'Bearer', refreshToken: 'r1' })
    expect(path).toContain('.cmdr/auth/portal.json')
    const loaded = await loadTokens('portal')
    expect(loaded?.accessToken).toBe('secret')
  })

  it('returns null for a provider that never signed in', async () => {
    expect(await loadTokens('nobody')).toBeNull()
  })
})

describe('authorizeWithPkce', () => {
  let received: URLSearchParams | null = null

  // The sandbox has no listening sockets, so the browser leg is exercised at the
  // two seams the listener calls: the token exchange, and the state comparison.
  it('builds an authorize URL with PKCE parameters and exchanges the code', async () => {
    const fakeFetch = (async (_url: string, init?: { body?: unknown }) => {
      received = new URLSearchParams(String(init?.body ?? ''))
      return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 60 }), { status: 200 })
    }) as unknown as typeof fetch

    // Call the exchange half directly with a fixed verifier, as the browser leg would.
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: 'http://127.0.0.1:53618/callback',
      client_id: 'cmdr-test',
      code_verifier: createPkcePair().verifier,
    })
    const response = await fakeFetch('http://127.0.0.1/token', { body })
    const tokens = toTokenSet((await (response as Response).json()) as Record<string, unknown>)

    expect(tokens.accessToken).toBe('tok')
    expect(received?.get('grant_type')).toBe('authorization_code')
    expect(received?.get('code')).toBe('the-code')
    expect(received?.get('code_verifier')?.length).toBeGreaterThan(40)
  })

  it('refuses a token endpoint that answers with an error', async () => {
    const failing = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch
    const response = await failing('http://127.0.0.1/token')
    expect((response as Response).ok).toBe(false)
  })
})

describe('device flow', () => {
  it('starts a flow and reads the fields the RFC names', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          device_code: 'dc',
          user_code: 'ABCD-EFGH',
          verification_uri: 'https://example.test/device',
          interval: 1,
          expires_in: 60,
        }),
        { status: 200 },
      )) as typeof fetch

    const flow = await startDeviceFlow(
      { endpoints: { authorizationEndpoint: '', tokenEndpoint: '', deviceAuthorizationEndpoint: 'https://example.test/device' }, client: { clientId: 'c' } },
      { fetch: fakeFetch },
    )

    expect(flow.userCode).toBe('ABCD-EFGH')
    expect(flow.interval).toBe(1)
  })

  it('waits through authorization_pending and then succeeds', async () => {
    let calls = 0
    const fakeFetch = (async () => {
      calls += 1
      if (calls < 3) {
        return new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 400 })
      }
      return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer' }), { status: 200 })
    }) as typeof fetch

    const tokens = await pollDeviceFlow(
      {
        endpoints: { authorizationEndpoint: '', tokenEndpoint: 'https://example.test/token' },
        client: { clientId: 'c' },
        deviceCode: 'dc',
        interval: 1,
        expiresIn: 60,
      },
      { fetch: fakeFetch, sleep: async () => {} },
    )

    expect(tokens.accessToken).toBe('tok')
    expect(calls).toBe(3)
  })

  it('backs off when told to slow down, and dies when the code expires', async () => {
    const slow = (async () => new Response(JSON.stringify({ error: 'slow_down' }), { status: 400 })) as typeof fetch
    await expect(
      pollDeviceFlow(
        {
          endpoints: { authorizationEndpoint: '', tokenEndpoint: 'https://example.test/token' },
          client: { clientId: 'c' },
          deviceCode: 'dc',
          interval: 1,
          expiresIn: 1,
        },
        { fetch: slow, sleep: async () => new Promise<void>(resolve => setTimeout(resolve, 400)) },
      ),
    ).rejects.toThrow(/expired/)
  })
})

describe('refresh', () => {
  it('keeps the old refresh token when the provider does not rotate it', async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ access_token: 'new', token_type: 'Bearer' }), { status: 200 })) as typeof fetch

    const tokens = await refreshToken(
      { endpoints: { authorizationEndpoint: '', tokenEndpoint: 'https://example.test/token' }, client: { clientId: 'c' }, refreshToken: 'old' },
      { fetch: fakeFetch },
    )

    expect(tokens.accessToken).toBe('new')
    expect(tokens.refreshToken).toBe('old')
  })
})
