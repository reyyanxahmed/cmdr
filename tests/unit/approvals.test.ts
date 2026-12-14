/**
 * Remote approvals and the diff the card shows: the broker resolves exactly
 * once, and the preview never writes.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { ApprovalBroker } from '../../src/server/approvals.js'
import { diffPreview, simpleDiff } from '../../src/server/diff-preview.js'

describe('approval broker', () => {
  it('holds a request until it is answered, then resolves once', async () => {
    const broker = new ApprovalBroker(async () => ({ diff: '--- a\n+++ b\n-x\n+y' }), '/tmp')
    const { id, decision } = await broker.request({ tool: 'file_write', input: { path: 'a.ts' } })

    expect(id).toBe('approval-1')
    expect(broker.list()).toHaveLength(1)
    expect(broker.get(id)?.diff).toContain('+y')

    expect(broker.resolve(id, 'allow')).toBe(true)
    expect(await decision).toBe('allow')
    expect(broker.resolve(id, 'deny')).toBe(false)
    expect(broker.list()).toHaveLength(0)
  })

  it('maps always to allow-always', async () => {
    const broker = new ApprovalBroker(async () => ({}), '/tmp')
    const { id, decision } = await broker.request({ tool: 'bash', input: {} })
    broker.resolve(id, 'always')
    expect(await decision).toBe('allow-always')
  })

  it('denies every open request on shutdown', async () => {
    const broker = new ApprovalBroker(async () => ({}), '/tmp')
    const first = await broker.request({ tool: 'bash', input: {} })
    const second = await broker.request({ tool: 'file_write', input: {} })
    broker.denyAll()
    expect(await first.decision).toBe('deny')
    expect(await second.decision).toBe('deny')
    expect(broker.list()).toHaveLength(0)
  })

  it('announces requests and decisions to subscribers', async () => {
    const broker = new ApprovalBroker(async () => ({}), '/tmp')
    const events: string[] = []
    const unsubscribe = broker.subscribe(event => events.push(event.type))
    const { id, decision } = await broker.request({ tool: 'bash', input: {} })
    broker.resolve(id, 'deny')
    await decision
    unsubscribe()
    expect(events).toEqual(['requested', 'resolved'])
  })
})

describe('diff preview', () => {
  it('diffs a write against the current file', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-diff-'))
    await writeFile(join(cwd, 'a.ts'), 'const a = 1\nconst b = 2\n', 'utf-8')

    const preview = await diffPreview('file_write', { path: 'a.ts', content: 'const a = 1\nconst b = 3\n' }, cwd)
    expect(preview?.path).toBe('a.ts')
    expect(preview?.diff).toContain('-const b = 2')
    expect(preview?.diff).toContain('+const b = 3')
    expect(preview?.problem).toBeUndefined()
  })

  it('shows a new file as all additions', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-diff-'))
    const preview = await diffPreview('file_write', { path: 'new.ts', content: 'hello\n' }, cwd)
    expect(preview?.diff).toContain('+hello')
  })

  it('says why an edit would fail instead of pretending it would apply', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-diff-'))
    await writeFile(join(cwd, 'a.ts'), 'const a = 1\n', 'utf-8')

    const preview = await diffPreview('file_edit', {
      path: 'a.ts',
      old_string: 'not there',
      new_string: 'x',
    }, cwd)
    expect(preview?.problem).toMatch(/would fail/)
  })

  it('ignores tools that do not change a file', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-diff-'))
    expect(await diffPreview('bash', { command: 'ls' }, cwd)).toBeUndefined()
    expect(await diffPreview('file_read', { path: 'a.ts' }, cwd)).toBeUndefined()
  })

  it('keeps a compact diff with context', () => {
    const diff = simpleDiff('a\nb\nc\nd\ne\nf\n', 'a\nb\nc\nX\ne\nf\n')
    expect(diff).toContain('-d')
    expect(diff).toContain('+X')
    expect(diff).toContain(' c')
    expect(diff.split('\n').length).toBeLessThan(12)
  })

  it('never writes while previewing', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-diff-'))
    await writeFile(join(cwd, 'a.ts'), 'one\n', 'utf-8')
    await diffPreview('file_write', { path: 'a.ts', content: 'two\n' }, cwd)
    expect(await readFile(join(cwd, 'a.ts'), 'utf-8')).toBe('one\n')
  })
})
