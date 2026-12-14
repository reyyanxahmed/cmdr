/**
 * cmdr setup — first-run wizard that does not require Ollama.
 *
 * If a hosted provider key is in the environment, that provider and its default
 * model are written to `~/.cmdr/settings.json`. If none is set, it falls back
 * to a local Ollama server when there is one. With neither, it writes nothing
 * and names both ways forward.
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { defaultModelFor, firstKeyedProvider, getProvider, providerNames } from '../llm/providers.js'

export interface SetupOptions {
  /** Pick this provider instead of the first key found. */
  provider?: string
  model?: string
  baseUrl?: string
  /** Skip the prompt (non-interactive or --yes). */
  yes?: boolean
}

export interface SetupDeps {
  fetchImpl?: typeof fetch
  home?: string
  log?: (line: string) => void
  /** The keyed provider, or null when none is set; the tests inject it. */
  keyedProvider?: string | null
}

export interface SetupResult {
  ok: boolean
  provider?: string
  model?: string
  configPath?: string
  message: string
}

export function recommendModel(models: readonly string[]): string | undefined {
  return models.find(model => /coder|code|deepseek|qwen/i.test(model)) ?? models[0]
}

async function writeConfig(home: string, patch: Record<string, unknown>): Promise<string> {
  const configPath = join(home, '.cmdr', 'settings.json')
  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(await readFile(configPath, 'utf-8')) as Record<string, unknown>
  } catch {
    current = {}
  }
  await mkdir(dirname(configPath), { recursive: true })
  await writeFile(configPath, `${JSON.stringify({ ...current, ...patch }, null, 2)}\n`, 'utf-8')
  return configPath
}

export async function runSetup(options: SetupOptions = {}, deps: SetupDeps = {}): Promise<SetupResult> {
  const log = deps.log ?? (() => undefined)
  const home = deps.home ?? homedir()

  const keyed = deps.keyedProvider !== undefined ? deps.keyedProvider : firstKeyedProvider()
  if (keyed) {
    const provider = options.provider ?? keyed
    const spec = getProvider(provider)
    if (!spec) {
      return {
        ok: false,
        message: `Unknown provider "${provider}". Known: ${providerNames().join(', ')}. Nothing was written.`,
      }
    }
    if (options.provider && options.provider !== keyed) {
      const chosen = getProvider(options.provider)
      if (chosen && !process.env[(chosen.envKeys ?? [])[0] ?? '']) {
        return {
          ok: false,
          message: `${spec.label}: no key found. Set ${(spec.envKeys ?? []).join(' or ')}. Nothing was written.`,
        }
      }
    }

    const model = options.model ?? defaultModelFor(provider) ?? 'gpt-5'
    const configPath = await writeConfig(home, { provider, model })
    return {
      ok: true,
      provider,
      model,
      configPath,
      message: `Wrote ${configPath}. Provider: ${spec.label}, model: ${model}. Its key is in your environment; start with: cmdr`,
    }
  }

  // No key: Ollama is the optional local fallback.
  const baseUrl = (options.baseUrl ?? process.env.CMDR_OLLAMA_URL ?? 'http://localhost:11434').replace(/\/+$/, '')
  const fetchImpl = deps.fetchImpl ?? fetch
  let models: string[] = []
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3_000)
    const response = await fetchImpl(`${baseUrl}/api/tags`, { signal: controller.signal })
    clearTimeout(timeout)
    if (!response.ok) throw new Error(String(response.status))
    const data = await response.json() as { models?: { name: string }[] }
    models = (data.models ?? []).map(model => model.name)
  } catch {
    const first = providerNames().slice(0, 8).join(', ')
    return {
      ok: false,
      message:
        `No provider key is set, and Ollama is not reachable at ${baseUrl}. ` +
        `Set a key for any provider (${first}, …), or start Ollama and pull a model. ` +
        'Nothing was written. cmdr doctor lists every provider.',
    }
  }

  if (models.length === 0) {
    return {
      ok: false,
      message:
        `Ollama is running but has no models. Run: ollama pull qwen3-coder:latest — or set a hosted key. ` +
        'Nothing was written.',
    }
  }

  let model = options.model
  if (model && !models.includes(model)) {
    return {
      ok: false,
      message: `Model "${model}" is not in Ollama at ${baseUrl}. Available: ${models.join(', ')}. Nothing was written.`,
    }
  }
  if (!model) {
    model = recommendModel(models)
    log(`Using the local Ollama model: ${model}`)
  }

  const configPath = await writeConfig(home, { provider: 'ollama', model })
  return {
    ok: true,
    provider: 'ollama',
    model,
    configPath,
    message: `Wrote ${configPath}. Provider: Ollama (local), model: ${model}. Start with: cmdr`,
  }
}
