/**
 * ACP — the Agent Client Protocol adapter, for editors.
 *
 * An editor (Zed, or any ACP client) speaks newline-delimited JSON-RPC over the
 * process's stdin/stdout. This adapter answers `initialize`, opens a session,
 * streams `session/update` chunks while a prompt runs, and reports a stop
 * reason. It drives the same agent the terminal drives; nothing here is a
 * separate brain.
 */

import type { Readable, Writable } from 'stream'
import * as readline from 'readline'

export interface AcpAgent {
  /** Run a prompt, calling onText for each chunk. */
  prompt(text: string, onText: (chunk: string) => void): Promise<void>
  /** Stop the current prompt, when the client cancels. */
  cancel?(): void
}

export interface AcpOptions {
  input: Readable
  output: Writable
  cwd: string
  createAgent: (sessionId: string) => AcpAgent
}

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: number | string | null
  method?: string
  params?: Record<string, unknown>
}

const PROTOCOL_VERSION = 1

/** Write one JSON-RPC message; a newline ends it. */
export function writeMessage(output: Writable, message: Record<string, unknown>): void {
  output.write(`${JSON.stringify(message)}\n`)
}

/** Answer a request. */
export function writeResult(output: Writable, id: number | string | null | undefined, result: unknown): void {
  writeMessage(output, { jsonrpc: '2.0', id: id ?? null, result })
}

/** Refuse a request with a JSON-RPC error. */
export function writeError(
  output: Writable,
  id: number | string | null | undefined,
  code: number,
  message: string,
): void {
  writeMessage(output, { jsonrpc: '2.0', id: id ?? null, error: { code, message } })
}

export async function runAcp(options: AcpOptions): Promise<void> {
  const sessions = new Map<string, { agent: AcpAgent; cancelled: boolean }>()
  let counter = 0

  const lines = readline.createInterface({ input: options.input, crlfDelay: Infinity })

  for await (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue

    let message: JsonRpcRequest
    try {
      message = JSON.parse(trimmed) as JsonRpcRequest
    } catch {
      writeError(options.output, null, -32700, 'Parse error')
      continue
    }

    // Notifications have no id and expect no reply.
    const isNotification = message.id === undefined || message.id === null

    if (message.method === 'initialize') {
      writeResult(options.output, message.id, {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {
          promptCapabilities: { image: false, audio: false, embeddedContext: false },
          loadSession: false,
          mcpCapabilities: { http: false, sse: false },
        },
        authMethods: [],
      })
      continue
    }

    if (message.method === 'session/new') {
      const requested = (message.params?.sessionId as string | undefined)
      const sessionId = requested ?? `cmdr-session-${++counter}`
      sessions.set(sessionId, { agent: options.createAgent(sessionId), cancelled: false })
      writeResult(options.output, message.id, { sessionId })
      continue
    }

    if (message.method === 'session/cancel') {
      const sessionId = String(message.params?.sessionId ?? '')
      const session = sessions.get(sessionId)
      session?.agent.cancel?.()
      if (session) session.cancelled = true
      if (!isNotification) writeResult(options.output, message.id, null)
      continue
    }

    if (message.method === 'session/prompt') {
      const sessionId = String(message.params?.sessionId ?? '')
      const session = sessions.get(sessionId)
      if (!session) {
        writeError(options.output, message.id, -32602, `Unknown session: ${sessionId}`)
        continue
      }

      const blocks = (message.params?.prompt as { type?: string; text?: string }[] | undefined) ?? []
      const text = blocks.filter(block => block.type === 'text').map(block => block.text ?? '').join('\n')
      if (!text) {
        writeError(options.output, message.id, -32602, 'prompt contains no text blocks')
        continue
      }

      const notify = (update: Record<string, unknown>): void => {
        writeMessage(options.output, {
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId, update },
        })
      }

      // Start the prompt and keep reading: a `session/cancel` must be able to
      // arrive while the prompt is still running.
      const id = message.id
      void session.agent.prompt(text, (chunk) => {
        notify({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: chunk } })
      }).then(() => {
        writeResult(options.output, id, {
          stopReason: session.cancelled ? 'cancelled' : 'end_turn',
        })
      }).catch((error: unknown) => {
        writeError(options.output, id, -32603, error instanceof Error ? error.message : String(error))
      })
      continue
    }

    if (!isNotification) {
      writeError(options.output, message.id, -32601, `Method not found: ${message.method ?? '(none)'}`)
    }
  }
}
