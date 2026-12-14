/**
 * Engine bridge — supervision for the vendored engine.
 *
 * cmdr's own runtime is TypeScript and does not need the vendored tree. A set of
 * features (messaging channels, realtime voice, cloud sandboxes, computer use)
 * runs on it, and those are exactly the features that must degrade cleanly when
 * the tree is absent: a missing engine is a supported state, not a crash.
 *
 * The bridge spawns the engine as a child process, watches it, keeps a bounded
 * log, and reports one of three states. It never starts anything implicitly.
 */

import { spawn, type ChildProcess } from 'child_process'
import { access } from 'fs/promises'
import { constants } from 'fs'
import { join } from 'path'

export type EngineState = 'absent' | 'stopped' | 'running' | 'failed'

export interface EngineStatus {
  state: EngineState
  /** Directory that was probed. */
  path: string
  pid?: number
  startedAt?: number
  /** Why it is not running, in words an operator can act on. */
  detail: string
  /** Features that are unavailable without it. */
  unavailable: string[]
}

export interface EngineOptions {
  /** Defaults to <cwd>/vendor/engine. */
  root?: string
  /** Command to run; defaults to the engine's own CLI entry point if present. */
  command?: string
  args?: string[]
  /** Keep at most this many characters of output. */
  maxLog?: number
}

const UNAVAILABLE_WITHOUT_ENGINE = [
  'messaging gateway (telegram, discord, slack, whatsapp, signal, email)',
  'realtime voice and speech providers',
  'cloud terminal backends (modal, daytona, vercel sandbox)',
  'computer use and kanban tools',
]

export class EngineBridge {
  private child: ChildProcess | null = null
  private log = ''
  private state: EngineState = 'stopped'
  private startedAt: number | undefined
  private readonly root: string
  private readonly maxLog: number

  constructor(private readonly options: EngineOptions = {}) {
    this.root = options.root ?? join(process.cwd(), 'vendor', 'engine')
    this.maxLog = options.maxLog ?? 100_000
  }

  async status(): Promise<EngineStatus> {
    const present = await this.isPresent()
    if (!present) {
      return {
        state: 'absent',
        path: this.root,
        detail: `${this.root} has no engine; run the vendoring step in vendor/engine/README.md`,
        unavailable: [...UNAVAILABLE_WITHOUT_ENGINE],
      }
    }
    return {
      state: this.state,
      path: this.root,
      pid: this.child?.pid,
      startedAt: this.startedAt,
      detail: this.state === 'running'
        ? `running since ${new Date(this.startedAt ?? Date.now()).toISOString()}`
        : this.log.trim().split('\n').slice(-3).join('\n') || 'present, not started',
      unavailable: this.state === 'running' ? [] : [...UNAVAILABLE_WITHOUT_ENGINE],
    }
  }

  /** Is the vendored tree populated? A LICENSE plus a launcher is the signature. */
  async isPresent(): Promise<boolean> {
    const markers = [
      join(this.root, 'LICENSE'),
      join(this.root, 'pyproject.toml'),
      join(this.root, 'run_agent.py'),
      join(this.root, 'cli.py'),
    ]
    for (const marker of markers) {
      try {
        await access(marker, constants.R_OK)
        return true
      } catch {
        continue
      }
    }
    return false
  }

  /**
   * Start the engine. Refuses when the tree is absent: starting nothing is
   * better than starting a shell that cannot work.
   */
  async start(): Promise<EngineStatus> {
    if (this.state === 'running') return this.status()
    if (!(await this.isPresent())) return this.status()

    const command = this.options.command ?? 'python3'
    const args = this.options.args ?? ['run_agent.py', '--gateway']

    try {
      this.child = spawn(command, args, {
        cwd: this.root,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      this.state = 'failed'
      this.log += `\n[spawn failed: ${error instanceof Error ? error.message : String(error)}]`
      return this.status()
    }

    this.state = 'running'
    this.startedAt = Date.now()

    const append = (chunk: Buffer): void => {
      this.log += chunk.toString('utf-8')
      if (this.log.length > this.maxLog) this.log = this.log.slice(this.log.length - this.maxLog)
    }
    this.child.stdout?.on('data', append)
    this.child.stderr?.on('data', append)

    this.child.on('error', (error) => {
      this.state = 'failed'
      this.log += `\n[engine error: ${error.message}]`
    })
    this.child.on('close', (code) => {
      this.state = code === 0 ? 'stopped' : 'failed'
      this.log += `\n[engine exited with code ${code ?? 'signal'}]`
      this.child = null
    })

    return this.status()
  }

  async stop(): Promise<EngineStatus> {
    if (!this.child) return this.status()
    this.child.kill('SIGTERM')
    this.child = null
    this.state = 'stopped'
    return this.status()
  }

  /** The last lines of engine output, for `cmdr doctor` and the bridge tool. */
  tail(lines = 20): string {
    return this.log.trim().split('\n').slice(-lines).join('\n')
  }
}

let _bridge: EngineBridge | undefined

export function engineBridge(options?: EngineOptions): EngineBridge {
  if (!_bridge) _bridge = new EngineBridge(options)
  return _bridge
}
