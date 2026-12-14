/**
 * Provider registry — one place that knows every provider cmdr can talk to.
 *
 * Two kinds live here:
 *
 *   - direct: an API key from the environment or the key store, no sign-in;
 *   - oauth: a browser or device sign-in that yields a token, used when the
 *     provider does not hand out long-lived keys.
 *
 * An OAuth provider with no client registration is *inert*: it is listed, it
 * explains what is missing, and it refuses rather than starting a flow that
 * cannot finish. That is deliberate — a half-working sign-in is worse than a
 * clear message.
 */

import { createAdapter, type ProviderName } from './provider-factory.js'
import type { LLMAdapter } from '../core/types.js'

export type ProviderKind = 'direct' | 'oauth' | 'local'

export interface ProviderSpec {
  name: string
  kind: ProviderKind
  label: string
  /** Environment variables checked, in order. */
  envKeys?: string[]
  /** Base URL, when the provider is OpenAI-compatible. */
  baseUrl?: string
  /** For oauth providers: where the client registration lives. */
  clientIdEnv?: string
  /** Where the operator registers a client, for the error message. */
  registrationUrl?: string
  /** What this provider cannot do yet. */
  note?: string
}

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    name: 'ollama',
    kind: 'local',
    label: 'ollama (local)',
    note: 'Default. No key, no cloud.',
  },
  {
    name: 'openai',
    kind: 'direct',
    label: 'OpenAI',
    envKeys: ['CMDR_OPENAI_API_KEY', 'OPENAI_API_KEY'],
  },
  {
    name: 'anthropic',
    kind: 'direct',
    label: 'Anthropic',
    envKeys: ['CMDR_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY'],
  },
  {
    name: 'qwen',
    kind: 'direct',
    label: 'Qwen (DashScope)',
    envKeys: ['CMDR_QWEN_API_KEY', 'QWEN_API_KEY', 'DASHSCOPE_API_KEY'],
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  },
  {
    name: 'openrouter',
    kind: 'direct',
    label: 'OpenRouter',
    envKeys: ['CMDR_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'],
    baseUrl: 'https://openrouter.ai/api/v1',
    note: 'OpenAI-compatible: one key, many models.',
  },
  {
    name: 'xai',
    kind: 'direct',
    label: 'xAI (Grok)',
    envKeys: ['CMDR_XAI_API_KEY', 'XAI_API_KEY'],
    baseUrl: 'https://api.x.ai/v1',
    note: 'Also backs x_search, when the search toolset is enabled.',
  },
  {
    name: 'minimax',
    kind: 'direct',
    label: 'MiniMax',
    envKeys: ['CMDR_MINIMAX_API_KEY', 'MINIMAX_API_KEY'],
    baseUrl: 'https://api.minimax.io/v1',
    note: 'OpenAI-compatible: the M-series cloud models.',
  },
  {
    name: 'zai',
    kind: 'direct',
    label: 'Z.ai (GLM)',
    envKeys: ['CMDR_ZAI_API_KEY', 'ZAI_API_KEY', 'ZHIPUAI_API_KEY'],
    baseUrl: 'https://api.z.ai/api/paas/v4',
    note: 'OpenAI-compatible: the GLM cloud models.',
  },
  {
    name: 'portal',
    kind: 'oauth',
    label: 'cmdr portal (OAuth)',
    clientIdEnv: 'CMDR_PORTAL_CLIENT_ID',
    registrationUrl: 'https://github.com/reyyanxahmed/cmdr/blob/main/docs/providers.md',
    note: 'Sign-in needs cmdr’s own client registration; none is embedded.',
  },
  {
    name: 'gemini',
    kind: 'direct',
    label: 'Google Gemini',
    envKeys: ['CMDR_GEMINI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    note: 'Keys only: the OAuth path needs its own Google client and is not wired.',
  },
]

export function getProvider(name: string): ProviderSpec | undefined {
  return PROVIDERS.find(provider => provider.name === name)
}

export function providerNames(): string[] {
  return PROVIDERS.map(provider => provider.name)
}

/** First environment variable that is set, if any. */
export function resolveEnvKey(spec: ProviderSpec): string | undefined {
  for (const key of spec.envKeys ?? []) {
    const value = process.env[key]?.trim()
    if (value) return value
  }
  return undefined
}

export type Availability =
  | { ready: true }
  | { ready: false; reason: string; action: string }

export function availability(spec: ProviderSpec): Availability {
  if (spec.kind === 'local') return { ready: true }

  if (spec.kind === 'direct') {
    return resolveEnvKey(spec)
      ? { ready: true }
      : {
          ready: false,
          reason: `no API key found (${(spec.envKeys ?? []).join(' or ')})`,
          action: `export ${spec.envKeys?.[0] ?? 'CMDR_API_KEY'}=...`,
        }
  }

  // OAuth
  const clientId = spec.clientIdEnv ? process.env[spec.clientIdEnv]?.trim() : undefined
  return clientId
    ? { ready: true }
    : {
        ready: false,
        reason: `no client registration (${spec.clientIdEnv ?? 'client id'} is unset)`,
        action: `register cmdr as its own client — see ${spec.registrationUrl ?? 'docs/providers.md'}`,
      }
}

/**
 * Build an adapter for a provider name, whichever kind it is. Throws with the
 * reason rather than letting a request fail somewhere less legible.
 */
export function adapterFor(name: string, options: { baseUrl?: string } = {}): LLMAdapter {
  const spec = getProvider(name)
  if (!spec) {
    throw new Error(`Unknown provider "${name}". Known: ${providerNames().join(', ')}`)
  }

  const state = availability(spec)
  if (!state.ready) {
    throw new Error(`${spec.label}: ${state.reason}. ${state.action}`)
  }

  const direct: Record<string, ProviderName> = {
    openai: 'openai',
    anthropic: 'anthropic',
    qwen: 'qwen',
    minimax: 'minimax',
    zai: 'zai',
  }

  const mapped = direct[spec.name]
  if (mapped) {
    return createAdapter({ provider: mapped, baseUrl: options.baseUrl })
  }

  if (spec.kind === 'local') {
    return createAdapter({ provider: 'ollama' })
  }

  // OpenAI-compatible providers reuse the OpenAI adapter with their own base URL.
  return createAdapter({
    provider: 'openai',
    apiKey: resolveEnvKey(spec),
    baseUrl: options.baseUrl ?? spec.baseUrl,
  })
}
