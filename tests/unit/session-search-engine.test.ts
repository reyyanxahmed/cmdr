/**
 * Session search and the engine bridge.
 *
 * The search tests write real session files into a temporary home, because the
 * index reads what cmdr actually persists. The bridge tests never start a
 * process: a missing engine is the state that matters most.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildIndex, excerptFor, searchIndex, searchSessions, sessionText, tokenize } from '../../src/session/session-search.js'
import { EngineBridge } from '../../src/engine/bridge.js'

const savedHome = process.env.HOME

function writeSession(home: string, id: string, text: string, activity: string, project = '/tmp/project'): void {
  const dir = join(home, '.cmdr', 'sessions')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, `${id}.json`),
    JSON.stringify({
      id,
      messages: [
        { role: 'user', content: [{ type: 'text', text }] },
        { role: 'assistant', content: [{ type: 'text', text: 'noted' }] },
      ],
      projectRoot: project,
      model: 'qwen3-coder:latest',
      createdAt: activity,
      lastActivity: activity,
    }),
  )
}

describe('tokenize and text extraction', () => {
  it('drops stop words and single characters', () => {
    expect(tokenize('The cache is a thing of the past')).toEqual(['cache', 'thing', 'past'])
  })

  it('reads text out of content blocks', () => {
    expect(sessionText([{ role: 'user', content: [{ type: 'text', text: 'hello' }] }])).toBe('user: hello')
    expect(sessionText([{ role: 'user', content: 'plain string' }])).toBe('user: plain string')
  })

  it('excerpts the line with the most matched terms', () => {
    const text = 'alpha\nbeta and gamma here\ndelta'
    expect(excerptFor(text, ['gamma', 'beta'])).toBe('beta and gamma here')
  })
})

describe('session search', () => {
  let home: string

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'cmdr-home-'))
    process.env.HOME = home
  })

  afterEach(() => {
    process.env.HOME = savedHome
    rmSync(home, { recursive: true, force: true })
  })

  it('indexes sessions and finds the right one', async () => {
    writeSession(home, 's1', 'we decided to store embeddings in sqlite rather than json', '2026-12-01T10:00:00.000Z')
    writeSession(home, 's2', 'the browser tool times out on slow pages', '2026-11-01T10:00:00.000Z')

    const stats = await buildIndex({ force: true })
    expect(stats.documents).toBe(2)

    const hits = await searchSessions('sqlite embeddings')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].sessionId).toBe('s1')
    expect(hits[0].excerpt).toContain('sqlite')
  })

  it('returns nothing for a term no session contains', async () => {
    writeSession(home, 's1', 'unrelated content', '2026-12-01T10:00:00.000Z')
    await buildIndex({ force: true })
    expect(await searchSessions('kubernetes')).toEqual([])
  })

  it('ranks a whole phrase above scattered terms', async () => {
    writeSession(home, 'a', 'cache invalidation is hard', '2026-12-01T10:00:00.000Z')
    writeSession(home, 'b', 'cache and then invalidation, with a lot of other words in between about many topics', '2026-12-02T10:00:00.000Z')
    await buildIndex({ force: true })
    const hits = await searchSessions('cache invalidation')
    expect(hits[0].sessionId).toBe('a')
  })

  it('scores without touching the disk again', async () => {
    writeSession(home, 's1', 'sqlite index', '2026-12-01T10:00:00.000Z')
    await buildIndex({ force: true })
    const index = JSON.parse(
      // read what buildIndex wrote, to score directly
      require('node:fs').readFileSync(join(home, '.cmdr', 'search', 'sessions.json'), 'utf-8'),
    )
    const hits = searchIndex(index, 'sqlite')
    expect(hits[0].sessionId).toBe('s1')
    expect(hits[0].score).toBeGreaterThan(0)
  })
})

describe('engine bridge', () => {
  it('reports absent when the tree is not vendored', async () => {
    const bridge = new EngineBridge({ root: join(tmpdir(), 'cmdr-no-engine-here') })
    const status = await bridge.status()
    expect(status.state).toBe('absent')
    expect(status.unavailable.length).toBeGreaterThan(0)
    expect(status.detail).toMatch(/vendoring/)
  })

  it('refuses to start an absent engine instead of spawning a shell that cannot work', async () => {
    const bridge = new EngineBridge({ root: join(tmpdir(), 'cmdr-no-engine-here') })
    const status = await bridge.start()
    expect(status.state).toBe('absent')
    expect(status.pid).toBeUndefined()
  })

  it('detects a vendored tree by its markers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cmdr-engine-'))
    try {
      writeFileSync(join(root, 'LICENSE'), 'MIT')
      const bridge = new EngineBridge({ root })
      expect(await bridge.isPresent()).toBe(true)
      const status = await bridge.status()
      expect(status.state).toBe('stopped')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
