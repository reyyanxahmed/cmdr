/**
 * The catalogue must stay whole: a key added to English has to exist in every
 * shipped locale, or a Spanish user meets an English sentence mid-screen.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import {
  LOCALES,
  detectLocale,
  englishKeys,
  getLocale,
  interpolate,
  isRtl,
  missingKeys,
  setLocale,
  t,
} from '../../src/i18n/index.js'

describe('catalogue', () => {
  it('ships every locale with keys', () => {
    for (const locale of LOCALES) {
      expect(englishKeys().length).toBeGreaterThan(20)
      expect(missingKeys(locale), `${locale} is missing keys`).toEqual([])
    }
  })

  it('has no key that only a translation defines', () => {
    const english = new Set(englishKeys())
    for (const locale of LOCALES) {
      for (const key of englishKeys()) {
        expect(english.has(key), `${locale} defines ${key}, English does not`).toBe(true)
      }
    }
  })
})

describe('lookup', () => {
  const saved = getLocale()

  beforeEach(() => setLocale('en'))
  afterEach(() => setLocale(saved))

  it('translates, interpolates, and falls back', () => {
    expect(t('tools.title')).toBe('Toolsets')
    expect(t('doctor.warnings', { count: 3 })).toBe('3 warning(s), nothing blocking.')
    expect(t('does.not.exist', {}, 'fallback {x}', )).toBe('fallback {x}')
    expect(t('does.not.exist')).toBe('does.not.exist')
  })

  it('interpolates without touching unknown placeholders', () => {
    expect(interpolate('a {b} c {d}', { b: 1 })).toBe('a 1 c {d}')
  })

  it('switches language', () => {
    setLocale('es')
    expect(t('doctor.allPassed')).toBe('Todas las comprobaciones pasaron.')
    setLocale('zh-CN')
    expect(t('tools.title')).toBe('工具集')
    setLocale('ur-pk')
    expect(t('tools.title')).toBe('ٹول سیٹ')
  })

  it('knows which locales read right to left', () => {
    expect(isRtl('ur-pk')).toBe(true)
    expect(isRtl('en')).toBe(false)
  })
})

describe('detection', () => {
  const saved = { CMDR_LANG: process.env.CMDR_LANG, LANG: process.env.LANG }

  afterEach(() => {
    if (saved.CMDR_LANG === undefined) delete process.env.CMDR_LANG
    else process.env.CMDR_LANG = saved.CMDR_LANG
    if (saved.LANG === undefined) delete process.env.LANG
    else process.env.LANG = saved.LANG
  })

  it('prefers an explicit choice, then CMDR_LANG, then LANG', () => {
    expect(detectLocale('es')).toBe('es')
    process.env.CMDR_LANG = 'zh-CN'
    expect(detectLocale()).toBe('zh-CN')
    delete process.env.CMDR_LANG
    process.env.LANG = 'es_ES.UTF-8'
    expect(detectLocale()).toBe('es')
  })

  it('matches a bare language to the closest shipped locale', () => {
    delete process.env.CMDR_LANG
    process.env.LANG = 'ur_PK'
    expect(detectLocale()).toBe('ur-pk')
  })

  it('falls back to English for anything unknown', () => {
    delete process.env.CMDR_LANG
    process.env.LANG = 'xx_YY'
    expect(detectLocale()).toBe('en')
  })
})
