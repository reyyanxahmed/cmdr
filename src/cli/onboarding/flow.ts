/**
 * The setup wizard's logic, without the UI: what is already on this machine,
 * which providers to offer, and what gets saved at the end.
 */

import { homedir } from 'os'
import { PROVIDERS, getProvider, resolveEnvKey, defaultModelFor, type ProviderSpec } from '../../llm/providers.js'
import { saveToCmdrEnv } from '../../config/api-key-store.js'
import { updateSettings } from '../../config/settings-file.js'

export type PermissionChoice = 'normal' | 'yolo' | 'strict'

export interface Detected {
  /** Hosted providers with a key in the environment, with the variable found. */
  readonly keyed: ReadonlyArray<{ provider: string; envVar: string }>
  readonly ollama: { readonly url: string; readonly reachable: boolean; readonly models: string[] }
}

export async function detectEnvironment(
  ollamaUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Detected> {
  const keyed: Array<{ provider: string; envVar: string }> = []
  for (const spec of PROVIDERS) {
    if (spec.kind !== 'direct' || !resolveEnvKey(spec)) continue
    const envVar = (spec.envKeys ?? []).find(k => process.env[k]?.trim()) ?? ''
    // Codex shares OPENAI_API_KEY with OpenAI: list the key once, under OpenAI.
    if (keyed.some(k => k.envVar === envVar)) continue
    keyed.push({ provider: spec.name, envVar })
  }

  const url = ollamaUrl.replace(/\/+$/, '')
  let reachable = false
  let models: string[] = []
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    const res = await fetchImpl(`${url}/api/tags`, { signal: controller.signal })
    clearTimeout(timer)
    if (res.ok) {
      reachable = true
      const body = await res.json() as { models?: { name: string }[] }
      models = (body.models ?? []).map(m => m.name)
    }
  } catch { /* not running */ }

  return { keyed, ollama: { url, reachable, models } }
}

/** Shown in the list before anything is typed. */
export const FEATURED = [
  'anthropic', 'openai', 'google', 'openrouter', 'deepseek', 'groq', 'xai', 'qwen', 'mistral',
] as const

export interface ProviderChoice {
  readonly provider: string
  readonly label: string
  /** One line under the list for the highlighted entry. */
  readonly detail: string
  readonly badge?: 'key found' | 'running' | 'local'
}

function describe(spec: ProviderSpec): string {
  return [spec.defaultModel ? `default ${spec.defaultModel}` : '', spec.note ?? ''].filter(Boolean).join(' · ')
}

/**
 * The provider list: what is ready on this machine first, then the featured
 * providers; with a query, every provider whose name or label matches.
 */
export function providerChoices(detected: Detected, query = ''): ProviderChoice[] {
  const q = query.trim().toLowerCase()
  const out: ProviderChoice[] = []
  const seen = new Set<string>()
  const push = (c: ProviderChoice) => {
    if (seen.has(c.provider)) return
    seen.add(c.provider)
    out.push(c)
  }

  for (const k of detected.keyed) {
    const spec = getProvider(k.provider)
    if (spec) push({ provider: spec.name, label: spec.label, detail: `${k.envVar} is set · ${describe(spec)}`, badge: 'key found' })
  }
  if (detected.ollama.reachable && detected.ollama.models.length > 0) {
    push({
      provider: 'ollama',
      label: 'Ollama',
      detail: `${detected.ollama.models.length} model${detected.ollama.models.length === 1 ? '' : 's'} at ${detected.ollama.url} — runs on this machine`,
      badge: 'running',
    })
  }

  if (!q) {
    for (const name of FEATURED) {
      const spec = getProvider(name)
      if (spec) push({ provider: spec.name, label: spec.label, detail: describe(spec) })
    }
    if (!seen.has('ollama')) {
      push({
        provider: 'ollama',
        label: 'Ollama',
        detail: detected.ollama.reachable
          ? 'running, but no models yet — ollama pull qwen3-coder'
          : `not running at ${detected.ollama.url} — install it, then ollama pull qwen3-coder`,
        badge: 'local',
      })
    }
    return out
  }

  const matches = out.filter(c => c.provider.includes(q) || c.label.toLowerCase().includes(q))
  const more: ProviderChoice[] = []
  for (const spec of PROVIDERS) {
    if (seen.has(spec.name) || spec.kind === 'oauth') continue
    if (!spec.name.includes(q) && !spec.label.toLowerCase().includes(q)) continue
    more.push({
      provider: spec.name,
      label: spec.label,
      detail: describe(spec),
      badge: spec.kind === 'direct' ? undefined : 'local',
    })
  }
  // Best match first: exact name, then a name or label that starts with the
  // query, then anything containing it ("gro" → Groq before xAI (Grok)).
  const rank = (c: ProviderChoice): number => {
    const label = c.label.toLowerCase()
    if (c.provider === q || label === q) return 0
    if (c.provider.startsWith(q)) return 1
    if (label.startsWith(q)) return 2
    return 3
  }
  return [...matches, ...more].sort((a, b) => rank(a) - rank(b))
}

export interface WizardResult {
  readonly provider: string
  readonly model: string
  readonly theme: string
  readonly permissionMode: PermissionChoice
  /** Set when a key was typed in the wizard (not when one was found in the environment). */
  readonly key?: { envVar: string; value: string }
  /** Extra variables the provider needs (AZURE_OPENAI_ENDPOINT, …). */
  readonly extraEnv?: Record<string, string>
}

/** Where a provider's key goes when typed in the wizard. */
export function keyVariable(provider: string): string | undefined {
  return getProvider(provider)?.envKeys?.[0]
}

/** True when a provider can be used without an API key. */
export function isKeyless(provider: string): boolean {
  const spec = getProvider(provider)
  return !!spec && spec.kind === 'local'
}

export function defaultModel(provider: string, available: readonly string[] = []): string {
  return defaultModelFor(provider) ?? available[0] ?? ''
}

export interface SavedPaths {
  readonly settings: string
  readonly keys?: string
}

/** Write the wizard's result: the key to ~/.cmdr/env (0600), the rest to settings.json. */
export async function persistResult(
  result: WizardResult,
  opts: { home?: string; version?: string } = {},
): Promise<SavedPaths> {
  const home = opts.home ?? homedir()
  let keys: string | undefined
  if (result.key) keys = await saveToCmdrEnv(result.key.envVar, result.key.value, home)
  for (const [name, value] of Object.entries(result.extraEnv ?? {})) {
    if (value.trim()) keys = await saveToCmdrEnv(name, value.trim(), home)
  }
  const settings = await updateSettings({
    provider: result.provider,
    model: result.model,
    theme: result.theme,
    permissionMode: result.permissionMode,
    onboarded: true,
    onboardedVersion: opts.version,
  }, home)
  return { settings, keys }
}

/** Mark onboarding as done without changing anything else (Esc on the welcome screen). */
export async function markOnboarded(opts: { home?: string; version?: string } = {}): Promise<void> {
  await updateSettings({ onboarded: true, onboardedVersion: opts.version }, opts.home ?? homedir())
}
