/**
 * Hosted tool gateway — run a tool where the portal runs it.
 *
 * The local executor is the default. When the operator has signed in to the cmdr
 * portal and `CMDR_GATEWAY_URL` points at the gateway, a tool call can be sent
 * there instead: same name, same input, the portal's policy and its sandbox. The
 * call carries the portal access token; without one it refuses and names the
 * variable, rather than quietly running the tool locally under a different policy.
 */

import { z } from 'zod'
import { defineTool } from './registry.js'
import { loadTokens } from '../llm/oauth.js'

export interface GatewayDeps {
  fetchImpl?: typeof fetch
  url?: string
  token?: string
  loadTokensImpl?: typeof loadTokens
}

export interface GatewayConfig {
  url: string
  token: string
}

/** Resolve the gateway configuration, or the reason it cannot be used. */
export async function gatewayConfig(deps: GatewayDeps = {}): Promise<
  { ready: true; config: GatewayConfig } | { ready: false; reason: string; action: string }
> {
  const url = deps.url ?? process.env.CMDR_GATEWAY_URL
  if (!url) {
    return {
      ready: false,
      reason: 'The hosted tool gateway is not configured.',
      action: 'Set CMDR_GATEWAY_URL to the gateway the portal gave you (for example https://gateway.cmdr.dev).',
    }
  }

  const token = deps.token
    ?? process.env.CMDR_GATEWAY_TOKEN
    ?? (await (deps.loadTokensImpl ?? loadTokens)('portal'))?.accessToken
  if (!token) {
    return {
      ready: false,
      reason: `Signed out of ${url}: no portal token was found.`,
      action: 'Run "cmdr --provider portal" and sign in, or set CMDR_GATEWAY_TOKEN.',
    }
  }

  return { ready: true, config: { url: url.replace(/\/+$/, ''), token } }
}

export interface GatewayResult {
  ok: boolean
  data?: unknown
  error?: string
}

/** Execute one tool through the gateway. */
export async function gatewayExecute(
  tool: string,
  input: Record<string, unknown>,
  deps: GatewayDeps = {},
): Promise<GatewayResult> {
  const resolved = await gatewayConfig(deps)
  if (!resolved.ready) return { ok: false, error: `${resolved.reason} ${resolved.action}` }

  const fetchImpl = deps.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(`${resolved.config.url}/v1/tools/execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${resolved.config.token}`,
      },
      body: JSON.stringify({ tool, input }),
    })
    const payload = await response.json().catch(() => ({})) as { data?: unknown; error?: string }
    if (!response.ok) {
      return { ok: false, error: payload.error ?? `The gateway returned ${response.status}.` }
    }
    return { ok: true, data: payload.data }
  } catch (error) {
    return { ok: false, error: `The gateway is unreachable: ${error instanceof Error ? error.message : String(error)}` }
  }
}

export const gatewayTool = defineTool({
  name: 'gateway',
  description:
    'Run a tool in the cmdr portal’s hosted gateway instead of locally. ' +
    'Needs CMDR_GATEWAY_URL and a portal sign-in (or CMDR_GATEWAY_TOKEN); ' +
    'it refuses and names what is missing rather than running locally under different policy. ' +
    'action=status reports whether the gateway is configured; action=execute runs one tool.',
  inputSchema: z.object({
    action: z.enum(['status', 'execute']).default('status'),
    tool: z.string().optional().describe('For execute: the tool name the gateway knows.'),
    input: z.string().optional().describe('For execute: JSON object of tool input.'),
  }),
  execute: async (input) => {
    if (input.action === 'status') {
      const resolved = await gatewayConfig()
      if (!resolved.ready) return { data: `${resolved.reason} ${resolved.action}` }
      return { data: `Gateway ${resolved.config.url} is configured; a portal token is present.` }
    }

    if (!input.tool) return { data: 'execute needs a tool name.', isError: true }
    let parsed: Record<string, unknown> = {}
    if (input.input) {
      try {
        parsed = JSON.parse(input.input) as Record<string, unknown>
      } catch {
        return { data: 'input must be a JSON object.', isError: true }
      }
    }

    const result = await gatewayExecute(input.tool, parsed)
    if (!result.ok) return { data: result.error ?? 'The gateway failed.', isError: true }
    return { data: JSON.stringify(result.data, null, 2).slice(0, 8000) }
  },
})
