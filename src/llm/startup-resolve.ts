/**
 * Which provider and model cmdr starts with — decided once, in one place.
 *
 * Order, first match wins:
 *   1. --provider
 *   2. CMDR_PROVIDER
 *   3. the provider an explicit model implies (--model, then CMDR_MODEL)
 *   4. the saved choice: ~/.cmdr/settings.json (written by `cmdr setup` and
 *      by first-run onboarding), then defaultProvider in ~/.cmdr/config.toml
 *      and ./.cmdr.toml
 *   5. the first hosted provider with a key in the environment
 *   6. Ollama, the local fallback
 *
 * Model: --model, then CMDR_MODEL, then the saved model (only when it was saved
 * for the provider chosen), then the provider's default. Ollama has no default:
 * its installed models are offered instead.
 */

import { readFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { parse as parseToml } from 'smol-toml'
import { defaultModelFor, detectProviderFromModel, getProvider } from './providers.js'

export interface SavedChoice {
  readonly provider?: string
  readonly model?: string
}

export interface StartupInput {
  readonly flagProvider?: string
  readonly flagModel?: string
  readonly envProvider?: string
  readonly envModel?: string
  readonly saved?: SavedChoice
  /** The first hosted provider with a key, or undefined. */
  readonly keyed?: string
}

export type ProviderSource = 'flag' | 'env' | 'model' | 'saved' | 'key' | 'fallback'

export interface StartupChoice {
  readonly provider: string
  /** Undefined only for Ollama with nothing chosen: pick from its installed models. */
  readonly model?: string
  readonly source: ProviderSource
}

const known = (name: string | undefined): string | undefined =>
  name && getProvider(name) ? name : undefined

export function resolveStartup(input: StartupInput): StartupChoice {
  const explicitModel = input.flagModel ?? input.envModel

  let provider: string | undefined
  let source: ProviderSource = 'fallback'
  if (known(input.flagProvider)) { provider = input.flagProvider; source = 'flag' }
  else if (known(input.envProvider)) { provider = input.envProvider; source = 'env' }
  else if (explicitModel && known(detectProviderFromModel(explicitModel))) {
    provider = detectProviderFromModel(explicitModel); source = 'model'
  } else if (known(input.saved?.provider)) { provider = input.saved!.provider; source = 'saved' }
  else if (known(input.keyed)) { provider = input.keyed; source = 'key' }
  else { provider = 'ollama' }

  const savedModel = input.saved?.provider === provider ? input.saved?.model : undefined
  const model = explicitModel ?? savedModel ?? (provider === 'ollama' ? undefined : defaultModelFor(provider!))
  return { provider: provider!, model, source }
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try { return JSON.parse(await readFile(path, 'utf-8')) as Record<string, unknown> } catch { return null }
}

async function readToml(path: string): Promise<Record<string, unknown> | null> {
  try { return parseToml(await readFile(path, 'utf-8')) as Record<string, unknown> } catch { return null }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/**
 * The choice the user saved, if any. Only values the user wrote count:
 * built-in defaults never pin a provider.
 */
export async function readSavedChoice(cwd = process.cwd(), home = homedir()): Promise<SavedChoice> {
  let provider: string | undefined
  let model: string | undefined
  const settings = await readJson(join(home, '.cmdr', 'settings.json'))
  provider = str(settings?.provider)
  model = str(settings?.model)
  for (const toml of [await readToml(join(home, '.cmdr', 'config.toml')), await readToml(join(cwd, '.cmdr.toml'))]) {
    const p = str(toml?.defaultProvider)
    const m = str(toml?.defaultModel)
    if (p) { provider = p; model = m }
    else if (m && !provider) model = m
  }
  // A saved model with no saved provider names its provider when that is clear.
  if (!provider && model) provider = detectProviderFromModel(model)
  return { provider, model }
}
