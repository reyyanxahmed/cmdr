/**
 * `cmdr locale` — show the active locale, list what is shipped, or set one.
 *
 * The choice is stored next to the config, as a single line, because it is one
 * value and a TOML file for it would be pretence.
 */

import { mkdir, readFile, writeFile } from 'fs/promises'
import { join, dirname } from 'path'
import { homedir } from 'os'
import { LOCALES, detectLocale, missingKeys, isLocale, type Locale } from './index.js'

export function localeFile(): string {
  return join(homedir(), '.cmdr', 'locale')
}

export interface LocaleResult {
  ok: boolean
  message: string
}

export async function readSavedLocale(): Promise<Locale | undefined> {
  try {
    const raw = (await readFile(localeFile(), 'utf-8')).trim()
    return isLocale(raw) ? raw : undefined
  } catch {
    return undefined
  }
}

export async function localeCommand(action: string | undefined, value?: string): Promise<LocaleResult> {
  const saved = await readSavedLocale()

  if (!action || action === 'show') {
    const active = saved ?? detectLocale()
    const source = saved ? `saved at ${localeFile()}` : 'from the environment'
    return { ok: true, message: `${active} (${source})` }
  }

  if (action === 'list') {
    const rows = LOCALES.map(locale => {
      const missing = missingKeys(locale).length
      const state = locale === 'en' ? 'source' : missing === 0 ? 'complete' : `${missing} key(s) untranslated`
      return `  ${locale.padEnd(7)} ${state}`
    })
    return { ok: true, message: rows.join('\n') }
  }

  if (action === 'set') {
    if (!value || !isLocale(value)) {
      return { ok: false, message: `Usage: cmdr locale set <${LOCALES.join('|')}>` }
    }
    const path = localeFile()
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, `${value}\n`, 'utf-8')
    return { ok: true, message: `Locale set to ${value} (${path})` }
  }

  return { ok: false, message: 'Usage: cmdr locale [show|list|set <tag>]' }
}
