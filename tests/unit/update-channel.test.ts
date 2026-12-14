/**
 * Update channels: stable and beta are compared correctly, and a check is not
 * due again within its interval.
 */

import { describe, expect, it } from 'vitest'
import {
  channelForVersion,
  compareVersions,
  isNewerVersion,
  releaseChannel,
  shouldCheckNow,
} from '../../src/update/channel.js'

describe('update channels', () => {
  it('reads the channel off the version', () => {
    expect(releaseChannel('1.4.0')).toBe('stable')
    expect(releaseChannel('v1.4.0')).toBe('stable')
    expect(releaseChannel('1.4.0-beta.2')).toBe('beta')
    expect(channelForVersion('1.4.0-rc.1')).toBe('beta')
  })

  it('compares versions, with a prerelease before its release', () => {
    expect(compareVersions('1.4.0', '1.4.1')).toBeLessThan(0)
    expect(compareVersions('1.4.1', '1.4.0')).toBeGreaterThan(0)
    expect(compareVersions('1.4.0', '1.4.0')).toBe(0)
    expect(compareVersions('1.4.0-beta.2', '1.4.0')).toBeLessThan(0)
    expect(compareVersions('1.4.0', '1.4.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersions('1.4.0-beta.2', '1.4.0-beta.10')).toBeLessThan(0)
  })

  it('only offers a newer version', () => {
    expect(isNewerVersion('1.4.0', '1.4.1')).toBe(true)
    expect(isNewerVersion('1.4.0', '1.4.0')).toBe(false)
    expect(isNewerVersion('1.4.0', '1.4.0-beta.3')).toBe(false)
  })

  it('checks at most every six hours', () => {
    const now = new Date('2026-12-14T12:00:00Z')
    expect(shouldCheckNow(null, now)).toBe(true)
    expect(shouldCheckNow('not a date', now)).toBe(true)
    expect(shouldCheckNow('2026-12-14T05:00:00Z', now)).toBe(true)
    expect(shouldCheckNow('2026-12-14T08:00:00Z', now)).toBe(false)
  })
})
