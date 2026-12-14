/**
 * First-run onboarding — what cmdr does instead of exiting when no model
 * provider is reachable (no key in the environment, no Ollama running).
 *
 * It asks for a provider and its key, saves the key to ~/.cmdr/env (0600) and
 * the choice to ~/.cmdr/settings.json, and returns the provider and model so the
 * session starts right away. Next start, both are read back: no new shell needed.
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { getProvider, defaultModelFor, PROVIDERS, type ProviderSpec } from '../llm/providers.js'
import { saveToCmdrEnv } from '../config/api-key-store.js'

/** Shown first; any other provider can be typed by name. */
export const FEATURED_PROVIDERS = [
  'openai', 'anthropic', 'google', 'openrouter', 'deepseek', 'groq', 'xai', 'qwen', 'mistral',
] as const

export interface OnboardingIO {
  readonly print: (line: string) => void
  readonly ask: (question: string) => Promise<string>
  /** Like ask, without echoing what is typed. */
  readonly askSecret: (question: string) => Promise<string>
}

export interface OnboardingResult {
  readonly provider: string
  readonly model: string
  readonly keyPath?: string
}

export async function saveChoice(provider: string, model: string, home: string = homedir()): Promise<string> {
  const path = join(home, '.cmdr', 'settings.json')
  let current: Record<string, unknown> = {}
  try { current = JSON.parse(await readFile(path, 'utf-8')) as Record<string, unknown> } catch { /* new file */ }
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify({ ...current, provider, model }, null, 2)}\n`, 'utf-8')
  return path
}

function pickProvider(answer: string): ProviderSpec | undefined {
  const a = answer.trim().toLowerCase()
  const n = Number(a)
  if (Number.isInteger(n) && n >= 1 && n <= FEATURED_PROVIDERS.length) return getProvider(FEATURED_PROVIDERS[n - 1])
  const spec = getProvider(a) ?? PROVIDERS.find(p => p.label.toLowerCase() === a)
  return spec && spec.kind === 'direct' ? spec : undefined
}

/**
 * Ask for a provider and key. Returns null when the user leaves (empty answer
 * or "q"), having been told how to start with Ollama instead.
 */
export async function runOnboarding(
  io: OnboardingIO,
  opts: { ollamaUrl: string; home?: string } = { ollamaUrl: 'http://localhost:11434' },
): Promise<OnboardingResult | null> {
  const home = opts.home ?? homedir()
  io.print('')
  io.print('  No model provider is ready yet — no API key is set, and Ollama at')
  io.print(`  ${opts.ollamaUrl} is not running or has no models. Connect a hosted provider now:`)
  io.print('')
  FEATURED_PROVIDERS.forEach((name, i) => {
    const spec = getProvider(name)
    io.print(`    ${String(i + 1).padStart(2)}  ${(spec?.label ?? name).padEnd(16)} ${spec?.defaultModel ?? ''}`)
  })
  io.print('')
  io.print('  Or type any provider name from `cmdr providers`. Press Enter to quit.')

  let spec: ProviderSpec | undefined
  for (let attempt = 0; attempt < 3 && !spec; attempt++) {
    const answer = (await io.ask('  provider › ')).trim()
    if (!answer || answer.toLowerCase() === 'q') {
      io.print('')
      io.print('  To run locally instead: install Ollama, `ollama serve`, `ollama pull qwen3-coder`, then `cmdr`.')
      return null
    }
    spec = pickProvider(answer)
    if (!spec) io.print(`  "${answer}" is not a hosted provider cmdr knows. Try a number, or a name from \`cmdr providers\`.`)
  }
  if (!spec) return null

  const envVar = (spec.envKeys ?? [])[0]
  if (!envVar) return null
  const key = (await io.askSecret(`  ${spec.label} API key › `)).trim()
  if (!key) {
    io.print('  No key entered. Nothing was saved.')
    return null
  }
  const keyPath = await saveToCmdrEnv(envVar, key, home)

  if (spec.endpointEnv) {
    const endpoint = (await io.ask(`  ${spec.endpointEnv} › `)).trim()
    if (endpoint) await saveToCmdrEnv(spec.endpointEnv, endpoint, home)
  }

  const suggested = defaultModelFor(spec.name) ?? ''
  const chosen = (await io.ask(`  model [${suggested}] › `)).trim() || suggested
  await saveChoice(spec.name, chosen, home)

  io.print('')
  io.print(`  Saved. Key in ${keyPath} (only you can read it); ${spec.label} · ${chosen} is the default now.`)
  io.print('  Change later with `cmdr setup`, --provider/--model, or `cmdr config`.')
  io.print('')
  return { provider: spec.name, model: chosen, keyPath }
}

/** Terminal IO for runOnboarding, with a muted prompt for the key. */
export function terminalIO(): OnboardingIO {
  return {
    print: (line) => console.log(line),
    ask: async (question) => {
      const readline = await import('readline')
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
      try {
        return await new Promise<string>(resolve => rl.question(question, resolve))
      } finally {
        rl.close()
      }
    },
    askSecret: async (question) => {
      const readline = await import('readline')
      const { Writable } = await import('stream')
      let muted = false
      const out = new Writable({
        write(chunk, _enc, cb) {
          if (!muted) process.stdout.write(chunk)
          cb()
        },
      })
      const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true })
      try {
        process.stdout.write(question)
        muted = true
        const answer = await new Promise<string>(resolve => rl.question('', resolve))
        muted = false
        process.stdout.write('\n')
        return answer
      } finally {
        rl.close()
      }
    },
  }
}
