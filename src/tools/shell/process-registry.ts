/**
 * Process registry — tracked background processes.
 *
 * The `bash` tool runs a command to completion; this keeps one running. A
 * session owns its processes: they are killed when the session ends, so a stray
 * server never outlives the conversation that started it.
 *
 * Output is held in a rolling tail rather than unbounded, because a background
 * server prints for as long as it runs.
 */

import { spawn, type ChildProcess } from 'child_process'
import { getDefaultShell } from './shell-executor.js'

export type ProcessState = 'running' | 'exited' | 'killed' | 'failed'

export interface ProcessRecord {
  /** Send text to the process stdin. Set by start(). */
  write?: (data: string) => boolean
  /** Signal the process. Set by start(). */
  kill?: (signal?: NodeJS.Signals) => boolean
  child?: ChildProcess
  readonly id: string
  readonly command: string
  readonly cwd: string
  readonly pid: number | undefined
  readonly startedAt: number
  state: ProcessState
  exitCode: number | null
  signal: string | null
  output: string
  /** Notified when the process exits, for `wait`. */
  exitListeners: Array<(record: ProcessRecord) => void>
}

const MAX_TAIL = 200_000
const MAX_PROCESSES = 64

const processes = new Map<string, ProcessRecord>()
let counter = 0

export function listProcesses(): ProcessRecord[] {
  return Array.from(processes.values()).sort((a, b) => b.startedAt - a.startedAt)
}

export function getProcess(id: string): ProcessRecord | undefined {
  return processes.get(id)
}

function trim(record: ProcessRecord, chunk: string): void {
  record.output += chunk
  if (record.output.length > MAX_TAIL) {
    record.output = record.output.slice(record.output.length - MAX_TAIL)
  }
}

function finish(record: ProcessRecord, state: ProcessState, code: number | null, signal: string | null): void {
  record.state = state
  record.exitCode = code
  record.signal = signal
  for (const listener of record.exitListeners) listener(record)
  record.exitListeners = []
}

export interface StartOptions {
  command: string
  cwd: string
  env?: Record<string, string>
}

export function start(options: StartOptions): ProcessRecord {
  const shell = getDefaultShell()
  counter += 1
  const id = `proc_${counter}_${Date.now().toString(36)}`

  const child: ChildProcess = spawn(shell.executable, [...shell.args, options.command], {
    cwd: options.cwd,
    env: options.env ? { ...process.env, ...options.env } : process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const record: ProcessRecord = {
    id,
    command: options.command,
    cwd: options.cwd,
    pid: child.pid,
    startedAt: Date.now(),
    state: 'running',
    exitCode: null,
    signal: null,
    output: '',
    exitListeners: [],
  }
  processes.set(id, record)

  // Keep the registry bounded: drop the oldest finished record, never a live one.
  if (processes.size > MAX_PROCESSES) {
    const finished = listProcesses().filter((entry) => entry.state !== 'running')
    const oldest = finished[finished.length - 1]
    if (oldest) processes.delete(oldest.id)
  }

  child.stdout?.on('data', (chunk: Buffer) => trim(record, chunk.toString('utf-8')))
  child.stderr?.on('data', (chunk: Buffer) => trim(record, chunk.toString('utf-8')))

  child.on('error', (error) => {
    trim(record, `\n[spawn error: ${error.message}]\n`)
    finish(record, 'failed', null, null)
  })

  child.on('close', (code, signal) => {
    finish(record, record.state === 'killed' ? 'killed' : 'exited', code, signal)
  })

  record.write = (data: string): boolean => {
    if (!child.stdin || child.stdin.destroyed) return false
    child.stdin.write(data)
    return true
  }
  record.kill = (signal: NodeJS.Signals = 'SIGTERM'): boolean => {
    if (record.state !== 'running') return false
    record.state = 'killed'
    return child.kill(signal)
  }
  record.child = child

  return record
}

/** Record fields that need the live child; attached by `start`. */
export interface LiveProcess extends ProcessRecord {
  write: (data: string) => boolean
  kill: (signal?: NodeJS.Signals) => boolean
  child: ChildProcess
}

export function asLive(record: ProcessRecord): LiveProcess | undefined {
  if (!record.write || !record.kill || !record.child) return undefined
  return record as LiveProcess
}

/** Resolve when the process is no longer running, or after the timeout. */
export function waitFor(record: ProcessRecord, timeoutMs: number): Promise<boolean> {
  if (record.state !== 'running') return Promise.resolve(true)

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs)
    record.exitListeners.push(() => {
      clearTimeout(timer)
      resolve(true)
    })
  })
}

/** Kill everything this session started. Called on shutdown. */
export function killAll(): number {
  let killed = 0
  for (const record of processes.values()) {
    if (record.state !== 'running') continue
    const live = asLive(record)
    if (live?.kill('SIGTERM')) killed += 1
  }
  return killed
}

export function resetProcesses(): void {
  processes.clear()
  counter = 0
}
