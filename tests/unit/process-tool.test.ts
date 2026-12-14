/**
 * process: background processes are tracked, pollable, and killable.
 *
 * Real child processes, no mocks: the point of this tool is that it manages
 * something the shell actually spawned.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { killAll, listProcesses, resetProcesses } from '../../src/tools/shell/process-registry.js'
import { processTool } from '../../src/tools/built-in/process.js'

const context = {
  cwd: process.cwd(),
  session: { messages: [] },
} as unknown as Parameters<typeof processTool.execute>[1]

async function run(input: Record<string, unknown>) {
  return processTool.execute(input as never, context)
}

describe('process tool', () => {
  beforeEach(() => {
    killAll()
    resetProcesses()
  })

  afterAll(() => {
    killAll()
    resetProcesses()
  })

  it('starts a process and lists it', async () => {
    const started = await run({ action: 'start', command: 'echo hello-from-child' })
    expect(started.isError).toBeUndefined()
    expect(started.data).toMatch(/^Started proc_/)

    const listed = await run({ action: 'list' })
    expect(listed.data).toContain('echo hello-from-child')
    expect(listProcesses().length).toBe(1)
  })

  it('waits for exit and returns the output', async () => {
    const started = await run({ action: 'start', command: 'printf "a\\nb\\n"' })
    const id = started.data.match(/proc_\S+/)![0]

    const waited = await run({ action: 'wait', session_id: id, timeout: 5_000 })
    expect(waited.data).toContain('a')
    expect(waited.data).toContain('exited')
  })

  it('reports a non-zero exit as an error from wait', async () => {
    const started = await run({ action: 'start', command: 'exit 3' })
    const id = started.data.match(/proc_\S+/)![0]
    const waited = await run({ action: 'wait', session_id: id, timeout: 5_000 })
    expect(waited.isError).toBe(true)
    expect(waited.data).toMatch(/exit=3/)
  })

  it('kills a long-running process', async () => {
    const started = await run({ action: 'start', command: 'sleep 30' })
    const id = started.data.match(/proc_\S+/)![0]

    const killed = await run({ action: 'kill', session_id: id })
    expect(killed.data).toMatch(/Killed/)

    const polled = await run({ action: 'poll', session_id: id })
    expect(polled.data).not.toContain(' running ')
  })

  it('refuses an unknown session id', async () => {
    const polled = await run({ action: 'poll', session_id: 'proc_missing' })
    expect(polled.isError).toBe(true)
    expect(polled.data).toMatch(/No such process/)
  })

  it('screens commands through the bash sanitiser', async () => {
    const blocked = await run({ action: 'start', command: 'mkfs.ext4 /dev/sda1' })
    expect(blocked.isError).toBe(true)
    expect(blocked.data).toMatch(/blocked/i)
  })
})
