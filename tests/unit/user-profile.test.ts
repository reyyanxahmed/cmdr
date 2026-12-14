/**
 * The operator profile survives sessions as a file, and says nothing when it is
 * empty — an empty profile is not a made-up one.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile, mkdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { UserProfileStore, profilePath } from '../../src/memory/user-profile.js'

describe('user profile', () => {
  it('is empty until something is written', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-profile-'))
    const store = new UserProfileStore(home)
    const profile = await store.load()
    expect(profile.preferences).toEqual([])
    expect(profile.notes).toEqual([])
    expect(await store.prompt()).toBe('')
    expect(store.path).toBe(profilePath(home))
  })

  it('round-trips a profile and renders a prompt section', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-profile-'))
    const store = new UserProfileStore(home)
    await store.save({
      name: 'Reyyan',
      role: 'maintainer',
      preferences: ['short answers', 'no emoji'],
      notes: ['works on cmdr in the terminal'],
    })

    const profile = await store.load()
    expect(profile.name).toBe('Reyyan')
    expect(profile.updatedAt).toBeDefined()

    const prompt = await store.prompt()
    expect(prompt).toContain('<operator>')
    expect(prompt).toContain('name: Reyyan')
    expect(prompt).toContain('prefers: short answers')
    expect(prompt).toContain('note: works on cmdr in the terminal')
  })

  it('treats a broken file as empty rather than crashing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-profile-'))
    await mkdir(join(home, '.cmdr'), { recursive: true })
    await writeFile(join(home, '.cmdr', 'profile.json'), '{not json', 'utf-8')

    const store = new UserProfileStore(home)
    const profile = await store.load()
    expect(profile.preferences).toEqual([])
    expect(await store.prompt()).toBe('')
  })

  it('validates before writing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-profile-'))
    const store = new UserProfileStore(home)
    await expect(store.save({ name: 'x'.repeat(200), preferences: [], notes: [] })).rejects.toThrow()
    await expect(readFile(join(home, '.cmdr', 'profile.json'), 'utf-8')).rejects.toThrow()
  })
})
