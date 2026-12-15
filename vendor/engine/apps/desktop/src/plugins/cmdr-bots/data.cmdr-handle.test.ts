/**
 * @cmdr belongs to the default bot only while its source has no real
 * (pre-reservation) `cmdr` profile. With one, the roster shows exactly one
 * @cmdr — the real profile — and the default answers to @default, so a
 * typed @cmdr reaches the same profile the backend's message_agent does.
 */

import { describe, expect, it, vi } from 'vitest'

import { botHandle, botMentionTag, claimDefaultHandles, mergeMultiSourceRoster, resolveRosterMentions } from './data'
import { previewKind } from './row-helpers'
import type { RosterRow } from './types'

vi.mock('@cmdr/plugin-sdk', async () => {
  const { atom } = await import('nanostores')

  return { atom, host: {}, queryClient: undefined, useQuery: vi.fn(), useValue: vi.fn() }
})

vi.mock('./shared', () => ({ getPluginCtx: () => null, ID: 'cmdr-bots' }))

function roster(names: string[]): RosterRow[] {
  const local = { profiles: names.map(name => ({ name })) }

  // What Electron's buildAgentRoster reports for a single local source: bare-name handles.
  const union = {
    agents: names.map(profile => ({
      connectionId: 'local',
      connectionKind: 'local' as const,
      connectionLabel: 'This device',
      handle: profile,
      profile,
      targetProfile: profile
    })),
    primaryConnectionId: 'local'
  }

  return mergeMultiSourceRoster(local, union, 'local').profiles as RosterRow[]
}

describe('the @cmdr handle', () => {
  it.each([
    [['default', 'researcher'], 'default'],
    [['default', 'cmdr', 'researcher'], 'cmdr']
  ])('roster %j shows one @cmdr and a typed @cmdr reaches %s', (names, owner) => {
    const rows = roster(names)
    const handles = rows.map(row => botHandle(row.name, row))

    expect(handles.filter(handle => handle === 'cmdr')).toHaveLength(1)
    expect(rows.map(row => botMentionTag(row)).filter(tag => tag === 'cmdr')).toHaveLength(1)
    expect(resolveRosterMentions('@cmdr ping', rows, { name: 'researcher' }).map(row => row.name)).toEqual([owner])
  })

  it('names the default @default once a real cmdr profile holds the handle', () => {
    const rows = roster(['default', 'cmdr', 'researcher'])
    const byName = Object.fromEntries(rows.map(row => [row.name, botHandle(row.name, row)]))

    expect(byName).toEqual({ default: 'default', cmdr: 'cmdr', researcher: 'researcher' })
    expect(resolveRosterMentions('@default ping', rows, { name: 'researcher' }).map(row => row.name)).toEqual(['default'])
  })

  it('keeps each source separate: a remote cmdr profile does not rename the local default', () => {
    const rows = claimDefaultHandles<Partial<RosterRow>>([
      { connectionId: 'local', name: 'default' },
      { connectionId: 'mini', name: 'default' },
      { connectionId: 'mini', name: 'cmdr' }
    ])

    expect(rows.map(row => botHandle(String(row.name), row))).toEqual(['cmdr', 'default', 'cmdr'])
  })

  it("never lets a source's stale 'cmdr' handle on its default answer @cmdr", () => {
    // An older backend labels its default @cmdr even beside a real cmdr profile.
    const rows = claimDefaultHandles<RosterRow>([
      { connectionId: 'mini', handle: 'cmdr', name: 'default', remoteSource: true },
      { connectionId: 'mini', handle: 'cmdr', name: 'cmdr', remoteSource: true },
      { connectionId: 'local', name: 'researcher' }
    ])

    expect(resolveRosterMentions('@cmdr ping', rows, { name: 'researcher' }).map(row => row.name)).toEqual(['cmdr'])
  })

  it('names a DM sender in a row preview by its roster handle', () => {
    const rows = claimDefaultHandles<RosterRow>(
      ['default', 'cmdr', 'researcher'].map(name => ({ connectionId: 'local', name }))
    )

    const sender = (name: string, list: RosterRow[]) =>
      previewKind(`Message from 🤖 ${name} (@x): hi`, list, 'local').fromBot

    expect([sender('default', rows), sender('cmdr', rows)]).toEqual(['default', 'cmdr'])
    // No real cmdr profile: the default is still @cmdr (#89484).
    expect(sender('default', claimDefaultHandles<RosterRow>([{ connectionId: 'local', name: 'default' }]))).toBe(
      'cmdr'
    )
  })
})
