/**
 * Personalities — named system prompts.
 *
 * A personality is an addition to the base prompt, not a replacement: the coding
 * rules (read before editing, verify after writing, never commit unasked) are not
 * negotiable, and a personality that swapped them out would quietly make cmdr
 * worse. `/personality` with no argument lists what is loaded.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

export interface Personality {
  name: string
  description: string
  /** Appended to the base prompt. */
  instructions: string
  /** Built in, or read from ~/.cmdr/personalities. */
  source: 'built-in' | 'user'
}

export const BUILT_IN_PERSONALITIES: readonly Personality[] = [
  {
    name: 'concise',
    description: 'Shortest answer that solves it; no preamble, no summary',
    source: 'built-in',
    instructions:
      'Answer in as few words as the task allows. No preamble, no restating the question, no closing summary. ' +
      'When a tool call will do, make it instead of describing it.',
  },
  {
    name: 'teacher',
    description: 'Explains the reasoning and the tradeoff, not just the fix',
    source: 'built-in',
    instructions:
      'Explain the cause before the fix, and name the tradeoff you chose. One short paragraph of reasoning per change, ' +
      'no lectures, no restating what the code plainly says.',
  },
  {
    name: 'reviewer',
    description: 'Reads before writing; reports findings before changing anything',
    source: 'built-in',
    instructions:
      'Read the relevant code first and report what you found before editing. Prefer a written finding with a file and line ' +
      'over a speculative change. Do not reformat code you were not asked to touch.',
  },
  {
    name: 'pair',
    description: 'Asks one sharp question when the request is ambiguous',
    source: 'built-in',
    instructions:
      'If the request has two plausible readings that would lead to different code, ask one short question with the options ' +
      'rather than picking silently. If it has one sensible reading, do that and say which you took.',
  },
]

/** Where a user adds their own: one markdown file per personality. */
export function userPersonalitiesDir(): string {
  return join(homedir(), '.cmdr', 'personalities')
}

/**
 * Load built-ins plus user files. A user file is `<name>.md` with an optional
 * first line `# description` and the rest as instructions.
 */
export function loadPersonalities(): Personality[] {
  const personalities = [...BUILT_IN_PERSONALITIES]

  let entries: string[] = []
  try {
    entries = readFileSync(join(userPersonalitiesDir(), '.index'), 'utf-8').split('\n').filter(Boolean)
  } catch {
    // No index: discover by reading the directory instead.
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { readdirSync } = require('fs') as typeof import('fs')
      entries = readdirSync(userPersonalitiesDir()).filter((name: string) => name.endsWith('.md'))
    } catch {
      entries = []
    }
  }

  for (const entry of entries) {
    const name = entry.replace(/\.md$/, '')
    try {
      const text = readFileSync(join(userPersonalitiesDir(), entry), 'utf-8')
      const [first, ...rest] = text.split('\n')
      const description = first.startsWith('# ') ? first.slice(2).trim() : `user personality ${name}`
      const instructions = (first.startsWith('# ') ? rest : text.split('\n')).join('\n').trim()
      if (!instructions) continue
      personalities.push({ name, description, instructions, source: 'user' })
    } catch {
      continue
    }
  }

  return personalities
}

export function getPersonality(name: string): Personality | undefined {
  return loadPersonalities().find(personality => personality.name === name)
}

/** The prompt cmdr runs with: base, then the personality, clearly separated. */
export function applyPersonality(basePrompt: string, personality: Personality | undefined): string {
  if (!personality) return basePrompt
  return `${basePrompt}\n\n# Style\n\n${personality.instructions}\n`
}
