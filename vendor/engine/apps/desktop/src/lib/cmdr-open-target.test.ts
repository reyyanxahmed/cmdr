import { describe, expect, it } from 'vitest'

import {
  normalizeCmdrOpenString,
  pathFromCmdrDeepLink,
  pathFromOpenDeepLink,
  resolveCmdrOpenPath
} from './cmdr-open-target'

describe('normalizeCmdrOpenString', () => {
  it('accepts hash-router paths and strips a leading hash', () => {
    expect(normalizeCmdrOpenString('/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeCmdrOpenString('#/index-network/intent/1')).toBe('/index-network/intent/1')
  })

  it('maps plugin-scoped cmdr:// deep links to the same path', () => {
    expect(normalizeCmdrOpenString('hermes://index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeCmdrOpenString('hermes://index-network/intent/1?focus=true')).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('maps hermes://open/… deep links by stripping the open host', () => {
    expect(normalizeCmdrOpenString('hermes://open/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeCmdrOpenString('hermes://open/settings/plugins')).toBe('/settings/plugins')
  })

  it('rejects reserved cmdr kinds and unsafe paths', () => {
    expect(normalizeCmdrOpenString('hermes://blueprint/morning-brief')).toBeNull()
    expect(normalizeCmdrOpenString('hermes://plugin/install')).toBeNull()
    expect(normalizeCmdrOpenString('https://example.com/x')).toBeNull()
    expect(normalizeCmdrOpenString('/../etc/passwd')).toBeNull()
    expect(normalizeCmdrOpenString('index-network')).toBeNull()
  })
})

describe('resolveCmdrOpenPath', () => {
  it('merges structured path + params', () => {
    expect(resolveCmdrOpenPath({ path: '/index-network/intent/1', params: { focus: 'true' } })).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('resolves href the same as a bare string', () => {
    expect(resolveCmdrOpenPath({ href: 'hermes://index-network/intent/1' })).toBe('/index-network/intent/1')
  })
})

describe('pathFromCmdrDeepLink', () => {
  it('builds the navigate path from a plugin-scoped deep-link payload', () => {
    expect(pathFromCmdrDeepLink('index-network', 'intent/1')).toBe('/index-network/intent/1')
  })

  it('builds the navigate path from hermes://open/… payloads', () => {
    expect(pathFromOpenDeepLink('index-network/intent/1')).toBe('/index-network/intent/1')
    expect(pathFromCmdrDeepLink('open', 'agent/42')).toBe('/agent/42')
  })

  it('ignores reserved kinds', () => {
    expect(pathFromCmdrDeepLink('blueprint', 'morning-brief')).toBeNull()
    expect(pathFromCmdrDeepLink('plugin', 'install')).toBeNull()
  })
})
