/**
 * config and providers, end to end: the file is the source of truth, and a
 * provider without credentials says so instead of half-working.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { coerceValue, setAtPath } from '../../src/config/config-command.js'
import { PROVIDERS, availability, firstKeyedProvider, getProvider, providerNames } from '../../src/llm/providers.js'

describe('coerceValue', () => {
  it('reads booleans, numbers, lists and strings', () => {
    expect(coerceValue('true')).toBe(true)
    expect(coerceValue('false')).toBe(false)
    expect(coerceValue('42')).toBe(42)
    expect(coerceValue('0.5')).toBe(0.5)
    expect(coerceValue('[1, 2]')).toEqual([1, 2])
    expect(coerceValue('"quoted"')).toBe('quoted')
    expect(coerceValue('qwen3-coder:latest')).toBe('qwen3-coder:latest')
  })

  it('refuses a broken list rather than writing a string', () => {
    expect(() => coerceValue('[1, 2')).toThrow(/Cannot parse/)
  })
})

describe('setAtPath', () => {
  it('creates intermediate tables', () => {
    const root: Record<string, unknown> = {}
    setAtPath(root, ['permissions', 'allowNetwork'], true)
    expect(root).toEqual({ permissions: { allowNetwork: true } })
  })

  it('replaces a scalar where a table is needed', () => {
    const root: Record<string, unknown> = { permissions: 'nonsense' }
    setAtPath(root, ['permissions', 'allowNetwork'], true)
    expect(root.permissions).toEqual({ allowNetwork: true })
  })
})

describe('provider registry', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    for (const spec of PROVIDERS) {
      for (const key of spec.envKeys ?? []) delete process.env[key]
      if (spec.clientIdEnv) delete process.env[spec.clientIdEnv]
    }
  })

  afterEach(() => {
    process.env = { ...saved }
  })

  it('lists every provider once, with a kind', () => {
    const names = providerNames()
    expect(new Set(names).size).toBe(names.length)
    for (const spec of PROVIDERS) {
      expect(['local', 'direct', 'oauth']).toContain(spec.kind)
    }
  })

  it('has local providers that need no key, and no required default', () => {
    const locals = PROVIDERS.filter(spec => spec.kind === 'local')
    expect(locals.length).toBeGreaterThanOrEqual(1)
    for (const local of locals) expect(availability(local).ready).toBe(true)
    expect(firstKeyedProvider()).toBeUndefined()
  })

  it('reports a missing key with the variable to set', () => {
    const spec = getProvider('openrouter')!
    const state = availability(spec)
    expect(state.ready).toBe(false)
    if (!state.ready) {
      expect(state.reason).toMatch(/no API key/)
      expect(state.action).toContain('CMDR_OPENROUTER_API_KEY')
    }
  })

  it('becomes ready once the key is present', () => {
    process.env.CMDR_OPENROUTER_API_KEY = 'sk-test'
    expect(availability(getProvider('openrouter')!).ready).toBe(true)
  })

  it('keeps an oauth provider inert without its own registration', () => {
    const spec = getProvider('portal')!
    const state = availability(spec)
    expect(state.ready).toBe(false)
    if (!state.ready) expect(state.reason).toMatch(/no client registration/)
    process.env.CMDR_PORTAL_CLIENT_ID = 'cmdr-client'
    expect(availability(spec).ready).toBe(true)
  })
})
