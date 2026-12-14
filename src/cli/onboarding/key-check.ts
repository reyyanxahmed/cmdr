/**
 * Check an API key against its provider before saving it, and get the model
 * list in the same request — the wizard offers those models next.
 *
 * Only the provider being configured is contacted, at the same base URL the
 * agent will use (baseUrlFor honours CMDR_<NAME>_BASE_URL).
 */

import type { ProviderSpec } from '../../llm/providers.js'
import { baseUrlFor } from '../../llm/provider-factory.js'

export type KeyCheck =
  | { readonly status: 'valid'; readonly models: string[] }
  | { readonly status: 'rejected'; readonly detail: string }
  | { readonly status: 'unreachable'; readonly detail: string }
  /** No fixed endpoint to ask (Azure, Cloudflare, Lepton before their env is set). */
  | { readonly status: 'unchecked'; readonly detail: string }

export interface KeyCheckDeps {
  readonly fetchImpl?: typeof fetch
  readonly timeoutMs?: number
}

function modelIds(body: unknown): string[] {
  const b = body as { data?: unknown; models?: unknown }
  const list = Array.isArray(b?.data) ? b.data : Array.isArray(b?.models) ? b.models : Array.isArray(body) ? body : []
  const ids = (list as unknown[]).map((m) => {
    if (typeof m === 'string') return m
    const o = m as { id?: unknown; name?: unknown }
    return typeof o?.id === 'string' ? o.id : typeof o?.name === 'string' ? o.name : ''
  })
  // Gemini's OpenAI endpoint returns "models/gemini-2.5-pro"; the chat API takes the bare id.
  return [...new Set(ids.filter(Boolean).map(id => id.replace(/^models\//, '')))]
}

export async function checkKey(spec: ProviderSpec, key: string, deps: KeyCheckDeps = {}): Promise<KeyCheck> {
  let base: string
  try {
    base = baseUrlFor(spec).replace(/\/+$/, '')
  } catch (err) {
    return { status: 'unchecked', detail: err instanceof Error ? err.message : String(err) }
  }

  const anthropic = spec.api === 'anthropic'
  const url = anthropic ? `${base}/v1/models?limit=100` : `${base}/models`
  const headers: Record<string, string> = anthropic
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { Authorization: `Bearer ${key}` }

  const fetchImpl = deps.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 8000)
  try {
    const res = await fetchImpl(url, { headers, signal: controller.signal })
    if (res.status === 401 || res.status === 403) {
      return { status: 'rejected', detail: `${spec.label} rejected the key (HTTP ${res.status}).` }
    }
    if (!res.ok) {
      return { status: 'unreachable', detail: `${spec.label} answered HTTP ${res.status} to the model list.` }
    }
    let body: unknown = null
    try { body = await res.json() } catch { body = null }
    return { status: 'valid', models: modelIds(body) }
  } catch (err) {
    const aborted = (err as { name?: string })?.name === 'AbortError'
    return {
      status: 'unreachable',
      detail: aborted
        ? `${spec.label} did not answer within ${Math.round((deps.timeoutMs ?? 8000) / 1000)}s.`
        : `Could not reach ${spec.label}: ${err instanceof Error ? err.message : String(err)}`,
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Order models for the picker: the provider's default first, then ones that
 * look like chat/coding models, embeddings/audio/image models last.
 */
export function rankModels(models: readonly string[], preferred?: string): string[] {
  const score = (m: string): number => {
    const id = m.toLowerCase()
    if (preferred && m === preferred) return -100
    let s = 0
    if (/embed|whisper|tts|audio|dall-e|image|moderation|rerank|transcri|realtime|search-preview|guard/.test(id)) s += 50
    if (/coder|code|sonnet|opus|gpt-5|gemini-2\.5-pro|deepseek-(chat|coder|reasoner)|qwen3|kimi|grok-4|glm-4/.test(id)) s -= 10
    if (/mini|nano|lite|small|8b|7b|3b|1b/.test(id)) s += 3
    if (/preview|exp|\d{4}-\d{2}-\d{2}/.test(id)) s += 2
    return s
  }
  return [...models].sort((a, b) => score(a) - score(b) || a.localeCompare(b))
}
