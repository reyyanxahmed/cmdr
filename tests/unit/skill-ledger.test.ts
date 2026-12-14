/**
 * The skill ledger records what was used, from where, and notices a skill that
 * changed since it was last used.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { SkillLedger, hashSkill, ledgerPath } from '../../src/skills/ledger.js'

describe('skill ledger', () => {
  it('records a use and counts it', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-ledger-'))
    const ledger = new SkillLedger(home)
    expect(ledger.path).toBe(ledgerPath(home))

    const first = await ledger.record({ id: 'review', source: 'bundled', path: '/skills/review.md', content: 'a' })
    expect(first.changed).toBe(false)
    expect(first.entry.uses).toBe(1)

    const second = await ledger.record({ id: 'review', source: 'bundled', path: '/skills/review.md', content: 'a' })
    expect(second.entry.uses).toBe(2)
    expect(second.changed).toBe(false)
  })

  it('reports a changed skill', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-ledger-'))
    const ledger = new SkillLedger(home)
    await ledger.record({ id: 'review', source: 'bundled', path: '/skills/review.md', content: 'a' })
    const changed = await ledger.record({ id: 'review', source: 'bundled', path: '/skills/review.md', content: 'b' })
    expect(changed.changed).toBe(true)
  })

  it('ranks by uses, then by recency, and unknown ids last', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-ledger-'))
    const ledger = new SkillLedger(home)
    await ledger.record({ id: 'rare', source: 'user', path: '/a' })
    await ledger.record({ id: 'common', source: 'project', path: '/b' })
    await ledger.record({ id: 'common', source: 'project', path: '/b' })

    expect(await ledger.rank(['rare', 'common', 'unknown'])).toEqual(['common', 'rare', 'unknown'])
    const entries = await ledger.entries()
    expect(entries[0].id).toBe('common')
    expect(entries[0].uses).toBe(2)
  })

  it('hashes content when it has it, and the path otherwise', () => {
    expect(hashSkill({ content: 'same', path: '/a' })).toBe(hashSkill({ content: 'same', path: '/b' }))
    expect(hashSkill({ path: '/a' })).not.toBe(hashSkill({ path: '/b' }))
  })
})
