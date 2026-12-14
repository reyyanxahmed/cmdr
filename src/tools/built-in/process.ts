/**
 * process — background process lifecycle.
 *
 * `bash` blocks until a command finishes. This starts one, keeps it running,
 * and gives the model the six verbs it needs to work with it: list, poll, wait,
 * log, write, kill.
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { asLive, getProcess, listProcesses, start, waitFor, type ProcessRecord } from '../shell/process-registry.js'
import { sanitizeBashCommand } from './bash-security.js'

const MAX_LOG_CHARS = 20_000

function describe(record: ProcessRecord): string {
  const age = Math.round((Date.now() - record.startedAt) / 1000)
  const exit = record.state === 'running'
    ? ''
    : ` exit=${record.exitCode ?? '-'}${record.signal ? ` signal=${record.signal}` : ''}`
  return `${record.id}  ${record.state}${exit}  ${age}s  ${record.command}`
}

function tail(record: ProcessRecord): string {
  const output = record.output.trim()
  if (!output) return '(no output yet)'
  if (output.length <= MAX_LOG_CHARS) return output
  return `[... ${output.length - MAX_LOG_CHARS} chars trimmed ...]\n${output.slice(-MAX_LOG_CHARS)}`
}

export const processTool = defineTool({
  name: 'process',
  description:
    'Manage background processes. ' +
    'action=start runs a command in the background and returns its session id; ' +
    'list, poll, wait, log, write and kill work on that id. ' +
    'Prefer this over a trailing "&" in bash: the output stays readable and the process is cleaned up when the session ends.',

  inputSchema: z.object({
    action: z.enum(['start', 'list', 'poll', 'wait', 'log', 'write', 'kill']),
    command: z.string().optional().describe('For start: the command to run.'),
    session_id: z.string().optional().describe('The id returned by start.'),
    cwd: z.string().optional().describe('For start: working directory.'),
    data: z.string().optional().describe('For write: text to send to stdin.'),
    timeout: z.number().optional().describe('For wait: milliseconds to block, default 60000.'),
  }),

  execute: async (input, context) => {
    switch (input.action) {
      case 'start': {
        if (!input.command) {
          return { data: 'start needs a command.', isError: true }
        }
        const check = sanitizeBashCommand(input.command)
        if (!check.safe) {
          return { data: `Command blocked: ${check.reason}`, isError: true }
        }
        const record = start({
          command: check.sanitized,
          cwd: input.cwd ?? context.cwd ?? process.cwd(),
        })
        // Give the process a moment so an immediate failure is visible.
        await waitFor(record, 150)
        return { data: `Started ${describe(record)}` }
      }

      case 'list': {
        const records = listProcesses()
        if (records.length === 0) return { data: 'No background processes.' }
        return { data: records.map(describe).join('\n') }
      }

      case 'poll': {
        const record = input.session_id ? getProcess(input.session_id) : undefined
        if (!record) return { data: `No such process: ${input.session_id ?? '(none given)'}`, isError: true }
        return { data: describe(record) }
      }

      case 'wait': {
        const record = input.session_id ? getProcess(input.session_id) : undefined
        if (!record) return { data: `No such process: ${input.session_id ?? '(none given)'}`, isError: true }
        const timeout = input.timeout ?? 60_000
        const finished = await waitFor(record, timeout)
        if (!finished) {
          return { data: `Still running after ${timeout}ms.\n${describe(record)}\n\n${tail(record)}` }
        }
        return {
          data: `${describe(record)}\n\n${tail(record)}`,
          isError: record.state === 'failed' || (record.exitCode !== null && record.exitCode !== 0),
        }
      }

      case 'log': {
        const record = input.session_id ? getProcess(input.session_id) : undefined
        if (!record) return { data: `No such process: ${input.session_id ?? '(none given)'}`, isError: true }
        return { data: `${describe(record)}\n\n${tail(record)}` }
      }

      case 'write': {
        const record = input.session_id ? getProcess(input.session_id) : undefined
        if (!record) return { data: `No such process: ${input.session_id ?? '(none given)'}`, isError: true }
        if (input.data === undefined) return { data: 'write needs data.', isError: true }
        const live = asLive(record)
        if (!live) return { data: 'This process is no longer running.', isError: true }
        const written = live.write(input.data)
        return written
          ? { data: `Wrote ${input.data.length} chars to ${record.id}.` }
          : { data: 'stdin is closed for this process.', isError: true }
      }

      case 'kill': {
        const record = input.session_id ? getProcess(input.session_id) : undefined
        if (!record) return { data: `No such process: ${input.session_id ?? '(none given)'}`, isError: true }
        const live = asLive(record)
        if (!live) return { data: `${record.id} has already exited (${record.state}).` }
        const killed = live.kill('SIGTERM')
        // Escalate if it ignores SIGTERM.
        if (killed) {
          const stopped = await waitFor(record, 2_000)
          if (!stopped) live.kill('SIGKILL')
        }
        return { data: `Killed ${record.id}.` }
      }

      default:
        return { data: `Unknown action: ${String(input.action)}`, isError: true }
    }
  },
})
