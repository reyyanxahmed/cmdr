/**
 * Execution backends — where a shell command actually runs.
 *
 * Three kinds:
 *
 *   - local: the operator's shell, as cmdr has always done;
 *   - docker: one persistent container per session, with hardening on by default;
 *   - ssh: a remote host, so the agent cannot edit the machine it is reading.
 *
 * The backends build argv and call a runner. Nothing here starts docker or ssh
 * on import; the runner is injected, which is also how the tests check the exact
 * hardening flags without a daemon.
 */

import { execFile } from 'child_process'
import { z } from 'zod'

export type BackendKind = 'local' | 'docker' | 'ssh'

export interface CommandResult {
  stdout: string
  stderr: string
  exitCode: number
}

export type Runner = (
  file: string,
  args: string[],
  options?: { input?: string; timeoutMs?: number },
) => Promise<CommandResult>

export const dockerConfigSchema = z.object({
  image: z.string().default('alpine:3.20'),
  workspace: z.string().default(process.cwd()),
  network: z.enum(['none', 'bridge']).default('none'),
  readOnlyRoot: z.boolean().default(true),
  capDrop: z.array(z.string()).default(['ALL']),
  noNewPrivileges: z.boolean().default(true),
  pidsLimit: z.number().int().min(16).max(4096).default(256),
  cpus: z.number().positive().max(64).default(2),
  memory: z.string().regex(/^\d+[mg]$/i).default('2g'),
  /** Keep the container between commands (it is removed on stop). */
  persistent: z.boolean().default(true),
})

export type DockerConfig = z.infer<typeof dockerConfigSchema>

export const sshConfigSchema = z.object({
  host: z.string().min(1),
  user: z.string().optional(),
  port: z.number().int().min(1).max(65535).default(22),
  keyPath: z.string().optional(),
  /** accept-new stores a key on first use and refuses a changed one. */
  strictHostKeyChecking: z.enum(['yes', 'accept-new', 'no']).default('accept-new'),
  /** Refuse to fall back to a password prompt. */
  batchMode: z.boolean().default(true),
})

export type SshConfig = z.infer<typeof sshConfigSchema>

/** The default runner, using execFile and never a shell string. */
export const execFileRunner: Runner = (file, args, options = {}) =>
  new Promise((resolve) => {
    const child = execFile(file, args, { timeout: options.timeoutMs ?? 120_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const exitCode = typeof error.code === 'number' ? error.code : 1
        resolve({ stdout: stdout ?? '', stderr: stderr ?? error.message, exitCode })
        return
      }
      resolve({ stdout: stdout ?? '', stderr: stderr ?? '', exitCode: 0 })
    })
    if (options.input !== undefined) {
      child.stdin?.end(options.input)
    }
  })

/** `docker run` argv, hardening first so a typo cannot drop it. */
export function dockerRunArgv(config: DockerConfig, name: string): string[] {
  const argv = ['run', '--detach', '--rm', '--name', name, '--workdir', '/workspace']

  argv.push('--network', config.network)
  if (config.readOnlyRoot) argv.push('--read-only')
  if (config.capDrop.length > 0) argv.push('--cap-drop', config.capDrop.join(','))
  if (config.noNewPrivileges) argv.push('--security-opt', 'no-new-privileges')
  argv.push('--pids-limit', String(config.pidsLimit))
  argv.push('--cpus', String(config.cpus))
  argv.push('--memory', config.memory)
  // A writable /tmp keeps a read-only root usable without opening the image.
  argv.push('--tmpfs', '/tmp:rw,noexec,nosuid,size=64m')
  argv.push('--volume', `${config.workspace}:/workspace`)
  argv.push(config.image, 'sleep', 'infinity')
  return argv
}

export function dockerExecArgv(name: string, command: string): string[] {
  return ['exec', '-i', name, 'sh', '-lc', command]
}

export class DockerBackend {
  readonly kind = 'docker' as const
  private name = `cmdr-${process.pid}`
  private started = false

  constructor(private readonly config: DockerConfig, private readonly runner: Runner) {}

  /** Start the container once; returns its name. */
  async ensure(): Promise<string> {
    if (this.started && this.config.persistent) return this.name
    const probe = await this.runner('docker', ['inspect', this.name])
    if (probe.exitCode !== 0) {
      const started = await this.runner('docker', dockerRunArgv(this.config, this.name))
      if (started.exitCode !== 0) {
        throw new Error(`Could not start the container: ${started.stderr.trim() || 'docker failed'}`)
      }
    }
    this.started = true
    return this.name
  }

  async exec(command: string, timeoutMs = 120_000): Promise<CommandResult> {
    const name = await this.ensure()
    return this.runner('docker', dockerExecArgv(name, command), { timeoutMs })
  }

  async stop(): Promise<void> {
    if (!this.started) return
    await this.runner('docker', ['rm', '--force', this.name])
    this.started = false
  }
}

/** `ssh` argv: batch mode first, so a command cannot hang on a password. */
export function sshArgv(config: SshConfig, command: string): string[] {
  const argv = ['-o', `BatchMode=${config.batchMode ? 'yes' : 'no'}`]
  argv.push('-o', `StrictHostKeyChecking=${config.strictHostKeyChecking}`)
  argv.push('-o', 'ConnectTimeout=10')
  argv.push('-o', 'ServerAliveInterval=15')
  if (config.keyPath) argv.push('-i', config.keyPath)
  argv.push('-p', String(config.port))
  argv.push(config.user ? `${config.user}@${config.host}` : config.host)
  argv.push('--', 'sh', '-lc', command)
  return argv
}

export class SshBackend {
  readonly kind = 'ssh' as const

  constructor(private readonly config: SshConfig, private readonly runner: Runner) {}

  async exec(command: string, timeoutMs = 120_000): Promise<CommandResult> {
    return this.runner('ssh', sshArgv(this.config, command), { timeoutMs })
  }

  async close(): Promise<void> {
    // One command per connection: nothing is held open.
  }
}

export class LocalBackend {
  readonly kind = 'local' as const

  constructor(private readonly runner: Runner) {}

  async exec(command: string, timeoutMs = 120_000): Promise<CommandResult> {
    return this.runner('/bin/sh', ['-lc', command], { timeoutMs })
  }

  async close(): Promise<void> {}
}

export type Backend = LocalBackend | DockerBackend | SshBackend

export function createBackend(
  kind: BackendKind,
  config: { docker?: Partial<DockerConfig>; ssh?: SshConfig },
  runner: Runner = execFileRunner,
): Backend {
  if (kind === 'docker') return new DockerBackend(dockerConfigSchema.parse(config.docker ?? {}), runner)
  if (kind === 'ssh') return new SshBackend(sshConfigSchema.parse(config.ssh), runner)
  return new LocalBackend(runner)
}
