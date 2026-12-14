/**
 * Provider factory — one adapter for any provider in the catalogue.
 *
 * The catalogue in providers.ts holds the data; this holds the wiring:
 *
 *   - Anthropic speaks its own wire format;
 *   - Ollama keeps its native adapter (health check, model discovery);
 *   - every other provider speaks the OpenAI-compatible API, with the key and
 *     the base URL from the catalogue or its environment override.
 *
 * Ollama is not required: a key for any hosted provider is enough to start.
 */

import type { LLMAdapter } from '../core/types.js'
import { AnthropicAdapter } from './anthropic.js'
import { OllamaAdapter } from './ollama.js'
import { OpenAIAdapter } from './openai.js'
import { availability, getProvider, providerNames, resolveEnvKey } from './providers.js'
import type { ProviderSpec } from './providers.js'

/** A provider name; the catalogue is the source of truth for which exist. */
export type ProviderName = string

export interface ProviderOptions {
  provider: ProviderName
  ollamaUrl?: string
  apiKey?: string
  baseUrl?: string
}

/** `CMDR_<NAME>_BASE_URL`, the override every provider accepts. */
function overrideBaseUrl(spec: ProviderSpec): string | undefined {
  const key = `CMDR_${spec.name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_BASE_URL`
  return process.env[key]?.trim() || undefined
}

/** The base URL for a provider, or an error naming the variable to set. */
export function baseUrlFor(spec: ProviderSpec): string {
  const override = overrideBaseUrl(spec)
  if (override) return override
  if (spec.baseUrl) return spec.baseUrl

  if (spec.name === 'azure') {
    const endpoint = (process.env.CMDR_AZURE_BASE_URL ?? process.env.AZURE_OPENAI_ENDPOINT)?.trim()
    if (endpoint) return `${endpoint.replace(/\/+$/, '')}/openai/v1`
  }

  if (spec.name === 'cloudflare') {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
    if (account) return `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`
  }

  if (spec.name === 'lepton') {
    const model = (process.env.LEPTON_MODEL ?? spec.defaultModel ?? '').trim()
    if (model) return `https://${model}.lepton.run/api/v1`
  }

  throw new Error(
    `${spec.label}: no base URL. Set ${spec.endpointEnv ?? `CMDR_${spec.name.toUpperCase()}_BASE_URL`} — see docs/providers.md.`,
  )
}

/**
 * Create an LLM adapter for the given provider.
 * Throws with the reason rather than letting a request fail somewhere less legible.
 */
export function createAdapter(options: ProviderOptions): LLMAdapter {
  const spec = getProvider(options.provider)
  if (!spec) {
    throw new Error(
      `Unknown provider "${options.provider}". Known: ${providerNames().join(', ')}`,
    )
  }

  if (spec.kind === 'oauth') {
    throw new Error(
      `${spec.label}: sign-in needs cmdr's own client registration. ` +
        `${spec.envKeys?.[0] ? `Set ${spec.envKeys[0]}.` : ''} See docs/providers.md.`,
    )
  }

  if (spec.name === 'ollama') {
    const url = options.ollamaUrl ?? (spec.baseUrl ?? 'http://localhost:11434').replace(/\/v1\/?$/, '')
    return new OllamaAdapter(url)
  }

  const apiKey = options.apiKey ?? (spec.kind === 'direct' ? resolveEnvKey(spec) : undefined)
  if (spec.kind === 'direct' && !apiKey) {
    const keys = (spec.envKeys ?? []).join(' or ')
    throw new Error(`${spec.label}: no API key. Set ${keys}.`)
  }

  if (spec.api === 'anthropic') {
    return new AnthropicAdapter({
      apiKey: apiKey ?? '',
      baseUrl: options.baseUrl ?? baseUrlFor(spec),
    })
  }

  return new OpenAIAdapter({
    apiKey: apiKey ?? '',
    baseUrl: options.baseUrl ?? baseUrlFor(spec),
    name: spec.name,
  })
}

/**
 * The adapter for a provider, after checking that it is usable. Throws with the
 * reason and the action, rather than a request failing later.
 */
export function adapterFor(
  name: string,
  options: { baseUrl?: string; apiKey?: string } = {},
): LLMAdapter {
  const spec = getProvider(name)
  if (!spec) throw new Error(`Unknown provider "${name}". Known: ${providerNames().join(', ')}`)

  const state = availability(spec)
  if (!state.ready) throw new Error(`${spec.label}: ${state.reason}. ${state.action}`)

  return createAdapter({ provider: name, baseUrl: options.baseUrl, apiKey: options.apiKey })
}

export { detectProviderFromModel } from './providers.js'
