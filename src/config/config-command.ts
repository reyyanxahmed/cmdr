/**
 * cmdr config — read and write configuration values.
 *
 * The file on disk is the source of truth; this writes the user-level
 * `~/.cmdr/config.toml` and leaves formatting alone where it can. Values are
 * validated against the same Zod schema the loader uses, so a setting that would
 * make the next start fall back to defaults is refused here instead.
 *
 * `cmdr config get <key>` and `cmdr config set <key> <value>` use dotted keys:
 *   cmdr config set defaultModel qwen3-coder:latest
 *   cmdr config set permissions.allowNetwork true
 *   cmdr config get maxTurns
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { homedir } from 'os'
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml'
import { CmdrConfigSchema } from './schema.js'
import { loadConfig } from './config-loader.js'

export interface ConfigPath {
  file: string
  /** Dotted path, e.g. ['permissions', 'allowNetwork']. */
  keys: string[]
}

export function userConfigFile(): string {
  return join(homedir(), '.cmdr', 'config.toml')
}

function splitKey(key: string): string[] {
  const keys = key.split('.').map(part => part.trim()).filter(Boolean)
  if (keys.length === 0) throw new Error('Empty key. Use a dotted path, e.g. defaultModel or permissions.allowNetwork.')
  return keys
}

async function readUserConfig(file: string): Promise<Record<string, unknown>> {
  try {
    const text = await readFile(file, 'utf-8')
    return parseToml(text) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Coerce a CLI string into the type the schema expects for that key. */
export function coerceValue(raw: string): unknown {
  const trimmed = raw.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (trimmed === 'null') return null
  if (/^-?\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10)
  if (/^-?\d*\.\d+$/.test(trimmed)) return Number.parseFloat(trimmed)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      throw new Error(`Cannot parse ${raw} as a list or object. Use TOML or JSON syntax.`)
    }
  }
  return trimmed.replace(/^["']|["']$/g, '')
}

function getAtPath(root: Record<string, unknown>, keys: string[]): unknown {
  let cursor: unknown = root
  for (const key of keys) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = (cursor as Record<string, unknown>)[key]
  }
  return cursor
}

export function setAtPath(root: Record<string, unknown>, keys: string[], value: unknown): void {
  let cursor = root
  for (const key of keys.slice(0, -1)) {
    const next = cursor[key]
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      cursor[key] = {}
    }
    cursor = cursor[key] as Record<string, unknown>
  }
  cursor[keys[keys.length - 1]] = value
}

function deleteAtPath(root: Record<string, unknown>, keys: string[]): boolean {
  let cursor: Record<string, unknown> = root
  for (const key of keys.slice(0, -1)) {
    const next = cursor[key]
    if (next === null || typeof next !== 'object') return false
    cursor = next as Record<string, unknown>
  }
  const last = keys[keys.length - 1]
  if (!(last in cursor)) return false
  delete cursor[last]
  return true
}

export interface ConfigResult {
  ok: boolean
  message: string
}

/** Read a value: the effective one (file + env + defaults) or the raw file value. */
export async function configGet(key: string, options: { raw?: boolean } = {}): Promise<ConfigResult> {
  const keys = splitKey(key)

  if (options.raw) {
    const value = getAtPath(await readUserConfig(userConfigFile()), keys)
    return value === undefined
      ? { ok: false, message: `${key} is not set in ${userConfigFile()}` }
      : { ok: true, message: formatValue(value) }
  }

  const effective = await loadConfig()
  const value = getAtPath(effective as unknown as Record<string, unknown>, keys)
  return value === undefined
    ? { ok: false, message: `Unknown setting: ${key}. Run "cmdr doctor" to see what is configured.` }
    : { ok: true, message: formatValue(value) }
}

export async function configSet(key: string, rawValue: string): Promise<ConfigResult> {
  const keys = splitKey(key)
  const value = coerceValue(rawValue)

  const file = userConfigFile()
  const current = await readUserConfig(file)
  const candidate = structuredClone(current)
  setAtPath(candidate, keys, value)

  // Validate the whole file rather than the single key: a bad combination is
  // also worth refusing.
  const parsed = CmdrConfigSchema.safeParse(candidate)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path?.length ? issue.path.join('.') : key
    return { ok: false, message: `Refused: ${where} — ${issue?.message ?? 'invalid value'}` }
  }

  try {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, stringifyToml(candidate) + '\n', 'utf-8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Cannot write ${file}: ${reason}` }
  }
  return { ok: true, message: `${key} = ${formatValue(value)}  (${file})` }
}

export async function configUnset(key: string): Promise<ConfigResult> {
  const keys = splitKey(key)
  const file = userConfigFile()
  const current = await readUserConfig(file)
  if (!deleteAtPath(current, keys)) {
    return { ok: false, message: `${key} is not set in ${file}` }
  }
  try {
    await writeFile(file, stringifyToml(current) + '\n', 'utf-8')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Cannot write ${file}: ${reason}` }
  }
  return { ok: true, message: `Unset ${key} (${file})` }
}

/** Every key the user file sets, for `cmdr config list`. */
export async function configList(): Promise<ConfigResult> {
  const file = userConfigFile()
  const current = await readUserConfig(file)
  const entries: string[] = []

  const walk = (node: Record<string, unknown>, prefix: string[]): void => {
    for (const [key, value] of Object.entries(node)) {
      const path = [...prefix, key]
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        walk(value as Record<string, unknown>, path)
      } else {
        entries.push(`${path.join('.')} = ${formatValue(value)}`)
      }
    }
  }
  walk(current, [])

  return entries.length === 0
    ? { ok: true, message: `No values set in ${file}; defaults are in use.` }
    : { ok: true, message: entries.sort().join('\n') }
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}
