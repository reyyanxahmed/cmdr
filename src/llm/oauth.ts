/**
 * OAuth — PKCE for a public client, and the device flow for places a browser
 * cannot reach.
 *
 * Two facts shape this file:
 *
 *   1. A public client (a CLI) must use PKCE and a loopback redirect. That needs
 *      no shared secret, which is why it works without pre-registering anything
 *      secret — but the provider still issues a client_id, so it is supplied by
 *      the operator (`CMDR_*_CLIENT_ID`) rather than baked into the repo.
 *   2. The authorization code, once obtained, must not be logged. The token
 *      store writes with mode 0600 and never echoes the token.
 *
 * Nothing here talks to a hard-coded vendor: the endpoints come from a
 * descriptor, so the same code serves the portal provider and any MCP server
 * that advertises an authorization server.
 */

import { createHash, randomBytes } from 'crypto'
import { createServer, type Server } from 'http'
import { mkdir, readFile, writeFile, chmod } from 'fs/promises'
import { dirname, join } from 'path'
import { homedir } from 'os'

export interface OAuthEndpoints {
  authorizationEndpoint: string
  tokenEndpoint: string
  /** Optional: where the device flow starts. */
  deviceAuthorizationEndpoint?: string
  scopes?: string[]
}

export interface OAuthClient {
  clientId: string
  /** Public clients have none; a confidential client may set one. */
  clientSecret?: string
}

export interface TokenSet {
  accessToken: string
  refreshToken?: string
  /** Absolute time, ms since epoch. */
  expiresAt?: number
  tokenType: string
  scope?: string
}

export interface DeviceCodeResponse {
  deviceCode: string
  userCode: string
  verificationUri: string
  verificationUriComplete?: string
  interval: number
  expiresIn: number
}

/** RFC 7636: a high-entropy verifier and its S256 challenge. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

export function base64url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Wait for the redirect on a loopback port. Resolves with the code, or rejects
 * when the provider reports an error or the timeout passes.
 */
export function listenForCode(options: {
  port: number
  state: string
  timeoutMs?: number
  path?: string
}): Promise<{ code: string; redirectUri: string; close: () => void }> {
  const path = options.path ?? '/callback'
  const timeoutMs = options.timeoutMs ?? 120_000

  return new Promise((resolve, reject) => {
    let server: Server
    const timer = setTimeout(() => {
      server?.close()
      reject(new Error(`No authorization response within ${Math.round(timeoutMs / 1000)}s.`))
    }, timeoutMs)

    const close = (): void => {
      clearTimeout(timer)
      server?.close()
    }

    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', `http://127.0.0.1:${options.port}`)
      if (url.pathname !== path) {
        response.writeHead(404, { 'content-type': 'text/plain' }).end('not the callback path')
        return
      }

      const error = url.searchParams.get('error')
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state')

      const send = (status: number, body: string): void => {
        response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(
          `<!doctype html><meta charset="utf-8"><title>cmdr</title>` +
            `<body style="font:14px system-ui;margin:3rem;color:#112"><p>${body}</p></body>`,
        )
      }

      if (!error && state !== options.state) {
        send(400, 'State mismatch: this response did not come from the sign-in cmdr started. Closing.')
        close()
        reject(new Error('OAuth state mismatch. The response was discarded.'))
        return
      }

      if (error) {
        send(400, `The provider declined: ${error}. You can close this window.`)
        close()
        reject(new Error(`Authorization failed: ${error}`))
        return
      }

      if (!code) {
        send(400, 'No code in the response. You can close this window.')
        close()
        reject(new Error('No authorization code in the callback.'))
        return
      }

      send(200, 'Signed in. You can close this window and return to cmdr.')
      close()
      resolve({ code, redirectUri: `http://127.0.0.1:${options.port}${path}`, close })
    })

    server.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })

    server.listen(options.port, '127.0.0.1')
  })
}

export interface AuthorizeOptions {
  endpoints: OAuthEndpoints
  client: OAuthClient
  /** Port for the loopback listener; 0 asks the OS for a free one. */
  port?: number
  /** Called with the URL to open. Defaults to printing it. */
  onUrl?: (url: string) => void
  state?: string
  timeoutMs?: number
}

/**
 * The interactive flow: build the URL, catch the loopback response, exchange the
 * code. `fetch` is injected so a test can answer without a network.
 */
export async function authorizeWithPkce(
  options: AuthorizeOptions,
  deps: { fetch?: typeof fetch } = {},
): Promise<TokenSet> {
  const doFetch = deps.fetch ?? fetch
  const { verifier, challenge } = createPkcePair()
  const state = options.state ?? base64url(randomBytes(16))
  const port = options.port ?? 53_617

  // Start listening before opening the browser: the redirect can arrive fast.
  const pending = listenForCode({ port, state, timeoutMs: options.timeoutMs })

  const redirectUri = `http://127.0.0.1:${port}/callback`
  const url = new URL(options.endpoints.authorizationEndpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', options.client.clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  if (options.endpoints.scopes?.length) {
    url.searchParams.set('scope', options.endpoints.scopes.join(' '))
  }

  const notify = options.onUrl ?? ((href: string) => console.log(`Open this URL to sign in:\n${href}`))
  notify(url.toString())

  const { code } = await pending

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: options.client.clientId,
    code_verifier: verifier,
  })
  if (options.client.clientSecret) body.set('client_secret', options.client.clientSecret)

  const response = await doFetch(options.endpoints.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
  })

  if (!response.ok) {
    throw new Error(`Token exchange failed: ${response.status} ${await response.text()}`)
  }
  return toTokenSet((await response.json()) as Record<string, unknown>)
}

export function toTokenSet(payload: Record<string, unknown>): TokenSet {
  const access = payload.access_token
  if (typeof access !== 'string' || !access) {
    throw new Error('Token response had no access_token.')
  }
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : undefined
  return {
    accessToken: access,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : undefined,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
    tokenType: typeof payload.token_type === 'string' ? payload.token_type : 'Bearer',
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
  }
}

/** The device flow: for a machine with no browser, or a user who would rather type a code. */
export async function startDeviceFlow(
  options: { endpoints: OAuthEndpoints; client: OAuthClient },
  deps: { fetch?: typeof fetch } = {},
): Promise<DeviceCodeResponse> {
  const endpoint = options.endpoints.deviceAuthorizationEndpoint
  if (!endpoint) throw new Error('This provider does not advertise a device authorization endpoint.')

  const doFetch = deps.fetch ?? fetch
  const body = new URLSearchParams({ client_id: options.client.clientId })
  if (options.endpoints.scopes?.length) body.set('scope', options.endpoints.scopes.join(' '))

  const response = await doFetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
  })
  if (!response.ok) throw new Error(`Device authorization failed: ${response.status} ${await response.text()}`)

  const payload = (await response.json()) as Record<string, unknown>
  const deviceCode = payload.device_code
  const userCode = payload.user_code
  const verificationUri = payload.verification_uri ?? payload.verification_url
  if (typeof deviceCode !== 'string' || typeof userCode !== 'string' || typeof verificationUri !== 'string') {
    throw new Error('Device authorization response was missing device_code, user_code or verification_uri.')
  }

  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete:
      typeof payload.verification_uri_complete === 'string' ? payload.verification_uri_complete : undefined,
    interval: typeof payload.interval === 'number' ? payload.interval : 5,
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : 900,
  }
}

/**
 * Poll for the token. `oauth` waits with `authorization_pending` are expected;
 * anything else is an error. The sleep is injected so tests run instantly.
 */
export async function pollDeviceFlow(
  options: {
    endpoints: OAuthEndpoints
    client: OAuthClient
    deviceCode: string
    interval: number
    expiresIn: number
  },
  deps: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
): Promise<TokenSet> {
  const doFetch = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const deadline = Date.now() + options.expiresIn * 1000
  let interval = options.interval

  while (Date.now() < deadline) {
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: options.deviceCode,
      client_id: options.client.clientId,
    })
    if (options.client.clientSecret) body.set('client_secret', options.client.clientSecret)

    const response = await doFetch(options.endpoints.tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
    })
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>

    if (response.ok) return toTokenSet(payload)

    const error = typeof payload.error === 'string' ? payload.error : ''
    if (error === 'authorization_pending') {
      await sleep(interval * 1000)
      continue
    }
    if (error === 'slow_down') {
      interval += 5
      await sleep(interval * 1000)
      continue
    }
    if (error === 'access_denied') throw new Error('The sign-in was declined.')
    if (error === 'expired_token') throw new Error('The code expired before it was approved.')
    throw new Error(`Device token request failed: ${response.status} ${error || JSON.stringify(payload)}`)
  }

  throw new Error('The code expired before it was approved.')
}

/** Refresh an expired token, when the provider issued a refresh token. */
export async function refreshToken(
  options: { endpoints: OAuthEndpoints; client: OAuthClient; refreshToken: string },
  deps: { fetch?: typeof fetch } = {},
): Promise<TokenSet> {
  const doFetch = deps.fetch ?? fetch
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: options.refreshToken,
    client_id: options.client.clientId,
  })
  if (options.client.clientSecret) body.set('client_secret', options.client.clientSecret)

  const response = await doFetch(options.endpoints.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
  })
  if (!response.ok) throw new Error(`Token refresh failed: ${response.status} ${await response.text()}`)
  const tokens = toTokenSet((await response.json()) as Record<string, unknown>)
  // Providers may omit a rotated refresh token; keep the old one.
  return { ...tokens, refreshToken: tokens.refreshToken ?? options.refreshToken }
}

/** Where tokens live: one file per provider, mode 0600. */
export function tokenStorePath(provider: string): string {
  return join(homedir(), '.cmdr', 'auth', `${provider}.json`)
}

export async function saveTokens(provider: string, tokens: TokenSet): Promise<string> {
  const path = tokenStorePath(provider)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(tokens, null, 2), 'utf-8')
  try {
    await chmod(path, 0o600)
  } catch {
    // Windows has no POSIX modes; the file is still per-user under %USERPROFILE%.
  }
  return path
}

export async function loadTokens(provider: string): Promise<TokenSet | null> {
  try {
    const raw = await readFile(tokenStorePath(provider), 'utf-8')
    return JSON.parse(raw) as TokenSet
  } catch {
    return null
  }
}

/** True when the token is missing, or within a minute of expiring. */
export function needsRefresh(tokens: TokenSet | null, skewMs = 60_000): boolean {
  if (!tokens) return true
  if (!tokens.expiresAt) return false
  return Date.now() + skewMs >= tokens.expiresAt
}
