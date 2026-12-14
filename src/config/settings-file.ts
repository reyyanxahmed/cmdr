/**
 * ~/.cmdr/settings.json — one file, several writers (setup, onboarding,
 * permissions, /theme, import). Every writer merges: it changes its own keys
 * and keeps everyone else's.
 */

import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'

export interface CmdrSettings {
  provider?: string
  model?: string
  theme?: string
  permissionMode?: 'normal' | 'yolo' | 'strict'
  /** Set when the first-run wizard has been completed (or skipped). */
  onboarded?: boolean
  onboardedVersion?: string
  [key: string]: unknown
}

export function settingsPath(home: string = homedir()): string {
  return join(home, '.cmdr', 'settings.json')
}

export async function readSettings(home: string = homedir()): Promise<CmdrSettings> {
  try {
    const parsed = JSON.parse(await readFile(settingsPath(home), 'utf-8')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as CmdrSettings : {}
  } catch {
    return {}
  }
}

/** Merge `patch` into the file. A key set to undefined is removed. Atomic write. */
export async function updateSettings(patch: Partial<CmdrSettings>, home: string = homedir()): Promise<string> {
  const path = settingsPath(home)
  const next: CmdrSettings = { ...(await readSettings(home)) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key]
    else next[key] = value
  }
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf-8')
  await rename(tmp, path)
  return path
}
