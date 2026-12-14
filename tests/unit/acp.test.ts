/**
 * The ACP adapter: newline-delimited JSON-RPC, a session, a streamed prompt,
 * and a stop reason. Unknown methods are refused, not ignored.
 */

import { describe, expect, it } from 'vitest'
import { PassThrough } from 'stream'
import { runAcp, type AcpAgent } from '../../src/acp/adapter.js'

async function session(agent: AcpAgent, requests: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const input = new PassThrough()
  const output = new PassThrough()
  const chunks: string[] = []
  output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()))

  const done = runAcp({ input, output, cwd: '/tmp', createAgent: () => agent })
  for (const request of requests) input.write(`${JSON.stringify(request)}\n`)
  input.end()
  await done

  return chunks.join('').split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>)
}

describe('ACP adapter', () => {
  it('answers initialize with what it actually supports', async () => {
    const messages = await session({ prompt: async () => undefined }, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    ])
    const result = messages[0].result as { protocolVersion: number; agentCapabilities: { loadSession: boolean } }
    expect(result.protocolVersion).toBe(1)
    expect(result.agentCapabilities.loadSession).toBe(false)
  })

  it('opens a session, streams chunks and ends with a stop reason', async () => {
    const messages = await session({
      async prompt(text, onText) {
        expect(text).toBe('review this diff')
        onText('first ')
        onText('second')
      },
    }, [
      { jsonrpc: '2.0', id: 1, method: 'session/new', params: { cwd: '/tmp' } },
      { jsonrpc: '2.0', id: 2, method: 'session/prompt', params: {
        sessionId: 'cmdr-session-1',
        prompt: [{ type: 'text', text: 'review this diff' }],
      } },
    ])

    const sessionId = (messages[0].result as { sessionId: string }).sessionId
    expect(sessionId).toBe('cmdr-session-1')

    const updates = messages.filter(message => message.method === 'session/update')
    expect(updates).toHaveLength(2)
    expect((updates[0].params as { update: { content: { text: string } } }).update.content.text).toBe('first ')
    expect((messages[messages.length - 1].result as { stopReason: string }).stopReason).toBe('end_turn')
  })

  it('refuses an unknown session and an unknown method', async () => {
    const messages = await session({ prompt: async () => undefined }, [
      { jsonrpc: '2.0', id: 1, method: 'session/prompt', params: { sessionId: 'nope', prompt: [{ type: 'text', text: 'x' }] } },
      { jsonrpc: '2.0', id: 2, method: 'nope/nope', params: {} },
    ])
    expect((messages[0].error as { message: string }).message).toMatch(/Unknown session/)
    expect((messages[1].error as { message: string }).message).toMatch(/Method not found/)
  })

  it('reports a cancelled prompt as cancelled', async () => {
    let release: (() => void) | null = null
    let started: (() => void) | null = null
    const began = new Promise<void>(resolve => { started = resolve })

    const agent: AcpAgent = {
      prompt: async () => {
        started?.()
        await new Promise<void>(resolve => { release = resolve })
      },
      cancel: () => { release?.() },
    }

    const input = new PassThrough()
    const output = new PassThrough()
    const chunks: string[] = []
    output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()))

    const done = runAcp({ input, output, cwd: '/tmp', createAgent: () => agent })
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'session/new', params: {} })}\n`)
    input.write(`${JSON.stringify({
      jsonrpc: '2.0', id: 2, method: 'session/prompt', params: {
        sessionId: 'cmdr-session-1', prompt: [{ type: 'text', text: 'x' }],
      },
    })}\n`)

    await began
    input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: 'cmdr-session-1' } })}\n`)
    input.end()
    await done

    const messages = chunks.join('').split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>)
    expect((messages[messages.length - 1].result as { stopReason: string }).stopReason).toBe('cancelled')
  })
})
