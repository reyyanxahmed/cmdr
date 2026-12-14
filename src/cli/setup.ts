/**
 * cmdr setup — first-run wizard, small and honest.
 *
 * It checks Ollama, lists what the machine already has, picks a coding model and
 * writes `~/.cmdr/settings.json`. On a terminal it confirms the choice; when
 * there is no terminal (CI, scripts) it takes the recommended model and says so.
 * It never downloads a model: the pull command is printed for the operator.
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'

export interface SetupOptions {
  baseUrl?: string
  model?: string
  /** Skip the prompt (non-interactive or --yes). */
  yes?: boolean
}

export interface SetupDeps {
  fetchImpl?: typeof fetch
  home?: string
  log?: (line: string) => void
  /** Asks one question; resolves to the answer, or null when not interactive. */
  ask?: (question: string, choices: string[]) => Promise<string | null>
}

export interface SetupResult {
  ok: boolean
  model?: string
  configPath?: string
  message: string
}

const RECOMMENDED = /coder|code|deepseek|qwen/i

export function recommendModel(models: readonly string[]): string | undefined {
  return models.find(model => RECOMMENDED.test(model)) ?? models[0]
}

export async function runSetup(options: SetupOptions = {}, deps: SetupDeps = {}): Promise<SetupResult> {
  const log = deps.log ?? (() => undefined)
  const home = deps.home ?? homedir()
  const baseUrl = (options.baseUrl ?? process.env.CMDR_OLLAMA_URL ?? 'http://localhost:11434').replace(/\/+$/, '')
  const configPath = join(home, '.cmdr', 'settings.json')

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
    return {
      ok: false,
      message:
        `Ollama is not reachable at ${baseUrl}. Install it from https://ollama.ai, start it, ` +
        'then run "cmdr setup" again. Nothing was written.',
    }
  }

  if (models.length === 0) {
    return {
      ok: false,
      message:
        `Ollama is running but has no models. Run: ollama pull qwen3-coder:latest — ` +
        `then "cmdr setup" again. Nothing was written.`,
    }
  }

  const recommended = recommendModel(models)
  let model = options.model
  if (model && !models.includes(model)) {
    return {
      ok: false,
      message: `Model "${model}" is not in Ollama at ${baseUrl}. Available: ${models.join(', ')}. Nothing was written.`,
    }
  }

  if (!model) {
    if (!options.yes && deps.ask) {
      const answer = await deps.ask('Model', models)
      model = answer ?? recommended
    } else {
      model = recommended
      log(`No terminal prompt; taking the recommended model: ${model}`)
    }
  }

  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(await readFile(configPath, 'utf-8')) as Record<string, unknown>
  } catch {
    current = {}
  }

  const merged = { ...current, model }
  await mkdir(dirname(configPath), { recursive: true })
  await writeFile(configPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf-8')

  return {
    ok: true,
    model,
    configPath,
    message: `Wrote ${configPath}. Start with: cmdr`,
  }
}
