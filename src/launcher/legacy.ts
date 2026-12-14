/**
 * cmdr 4 kept its own files in ~/.cmdr (sessions as JSON, settings.json, a key file named `env`).
 * cmdr 5's engine uses the same directory with its own layout — including a sessions/ directory —
 * so before the engine first starts, cmdr 4's files are moved aside to ~/.cmdr/legacy-v4/.
 * Nothing is deleted, and it happens once.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Names cmdr 4 wrote that the engine never uses. */
const V4_ONLY = ['settings.json', 'env', 'checkpoints', 'branches', 'buddy.json', 'memory', 'insights', 'saiyan']

/** cmdr 4 sessions are <id>.json files holding {"id", "messages": [...]}; the engine's are not. */
export function looksLikeV4Sessions(dir: string): boolean {
  try {
    return readdirSync(dir).filter(name => name.endsWith('.json')).slice(0, 5).some((name) => {
      try {
        const data = JSON.parse(readFileSync(join(dir, name), 'utf-8'))
        return Boolean(data) && typeof data === 'object' && 'id' in data && Array.isArray(data.messages)
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}

/** Move cmdr 4's files aside, once. Returns the names that moved. */
export function moveLegacyV4(home: string): string[] {
  const legacy = join(home, 'legacy-v4')
  if (!existsSync(home) || existsSync(join(legacy, '.moved'))) return []
  const names = V4_ONLY.filter(name => existsSync(join(home, name)))
  if (looksLikeV4Sessions(join(home, 'sessions'))) names.unshift('sessions')
  if (names.length === 0) return []
  mkdirSync(legacy, { recursive: true })
  for (const name of names) renameSync(join(home, name), join(legacy, name))
  writeFileSync(join(legacy, '.moved'), `${new Date().toISOString()}\n${names.join('\n')}\n`, 'utf-8')
  return names
}
