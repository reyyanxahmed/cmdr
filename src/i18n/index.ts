/**
 * i18n — one catalogue, four locales, no build step.
 *
 * Strings are keyed by a dotted path and live in `locales/<tag>.json`. A missing
 * key falls back to English and then to the key itself, so a half-translated
 * locale is usable rather than fatal — and `npm test` fails on a key that exists
 * in English but not in a shipped locale.
 */

import { readFileSync, readdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { homedir } from 'os'

export type Locale = 'en' | 'es' | 'zh-CN' | 'ur-pk'

export const LOCALES: readonly Locale[] = ['en', 'es', 'zh-CN', 'ur-pk']

/** Right-to-left locales, for a UI that needs to know. */
export const RTL_LOCALES: readonly Locale[] = ['ur-pk']

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value)
}

type Catalogue = Record<string, string>
type Catalogues = Record<Locale, Catalogue>

function localesDir(): string {
  // Compiled output lives in dist/src/i18n, the catalogue next to it in dist/locales.
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [join(here, '..', '..', 'locales'), join(here, '..', '..', '..', 'locales')]
  for (const candidate of candidates) {
    try {
      readdirSync(candidate)
      return candidate
    } catch {
      continue
    }
  }
  return candidates[0]
}

let cache: Catalogues | null = null

export function loadCatalogues(): Catalogues {
  if (cache) return cache
  const dir = localesDir()
  const catalogues = {} as Catalogues
  for (const locale of LOCALES) {
    try {
      catalogues[locale] = JSON.parse(readFileSync(join(dir, `${locale}.json`), 'utf-8')) as Catalogue
    } catch {
      catalogues[locale] = {}
    }
  }
  cache = catalogues
  return catalogues
}

/** Resolve the locale: explicit choice, then CMDR_LANG, then LANG, then English. */
export function detectLocale(explicit?: string): Locale {
  const candidates = [explicit, process.env.CMDR_LANG, process.env.LC_ALL, process.env.LANG]
  for (const candidate of candidates) {
    if (!candidate) continue
    const normalized = candidate.replace('_', '-')
    if (isLocale(normalized)) return normalized
    const base = normalized.split('.')[0]
    if (isLocale(base)) return base
    const language = base.split('-')[0]
    const match = LOCALES.find(locale => locale.toLowerCase().startsWith(language.toLowerCase()))
    if (match) return match
  }
  return 'en'
}

let activeLocale: Locale = detectLocale()

export function setLocale(locale: Locale): void {
  activeLocale = locale
}

export function getLocale(): Locale {
  return activeLocale
}

export function isRtl(locale: Locale = activeLocale): boolean {
  return RTL_LOCALES.includes(locale)
}

function lookup(catalogue: Catalogue, key: string): string | undefined {
  if (key in catalogue) return catalogue[key]
  return undefined
}

/** Interpolate `{name}` placeholders; an unknown placeholder is left as written. */
export function interpolate(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  )
}

/**
 * Translate a key. `fallback` is used when the key is missing everywhere, which
 * keeps call sites readable for strings that do not need translating.
 */
export function t(key: string, values: Record<string, string | number> = {}, fallback?: string): string {
  const catalogues = loadCatalogues()
  const chosen = lookup(catalogues[activeLocale] ?? {}, key)
  if (chosen !== undefined) return interpolate(chosen, values)
  const english = lookup(catalogues.en ?? {}, key)
  if (english !== undefined) return interpolate(english, values)
  return fallback !== undefined ? interpolate(fallback, values) : key
}

/** Keys present in English, for the completeness test. */
export function englishKeys(): string[] {
  return Object.keys(loadCatalogues().en ?? {}).sort()
}

/** Keys missing from a locale, relative to English. */
export function missingKeys(locale: Locale): string[] {
  const catalogues = loadCatalogues()
  const english = catalogues.en ?? {}
  const target = catalogues[locale] ?? {}
  return Object.keys(english).filter(key => !(key in target)).sort()
}

/** Where a user's locale preference could also come from. */
export function userLocaleFile(): string {
  return join(homedir(), '.cmdr', 'locale')
}
