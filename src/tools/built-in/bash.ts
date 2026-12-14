/**
 * Built-in bash/shell tool — execute shell commands cross-platform.
 *
 * Uses the ShellExecutor for platform-aware execution.
 * On Unix: uses bash/zsh/sh (auto-detected).
 * On Windows: uses PowerShell or cmd.exe (auto-detected).
 */

import { z } from 'zod'
import { defineTool } from '../registry.js'
import { sanitizeBashCommand } from './bash-security.js'
import { execute, detectPlatform, getDefaultShell } from '../shell/shell-executor.js'
import { secretMasker, sudoPassword } from '../../core/approval-policy.js'
import {
  DockerBackend, SshBackend, LocalBackend,
  dockerConfigSchema, sshConfigSchema, execFileRunner,
  type Backend,
} from '../shell/backends.js'

/** The configured backend, created once from the environment. */
let activeBackend: Backend | null = null

function configuredBackend(kind: 'local' | 'docker' | 'ssh'): Backend {
  if (activeBackend) return activeBackend
  if (kind === 'docker') {
    activeBackend = new DockerBackend(
      dockerConfigSchema.parse({
        workspace: process.env.CMDR_DOCKER_WORKSPACE ?? process.cwd(),
        image: process.env.CMDR_DOCKER_IMAGE,
        memory: process.env.CMDR_DOCKER_MEMORY,
      }),
      execFileRunner,
    )
  } else if (kind === 'ssh') {
    activeBackend = new SshBackend(
      sshConfigSchema.parse({
        host: process.env.CMDR_SSH_HOST ?? '',
        user: process.env.CMDR_SSH_USER,
        port: process.env.CMDR_SSH_PORT ? Number(process.env.CMDR_SSH_PORT) : undefined,
        keyPath: process.env.CMDR_SSH_KEY,
      }),
      execFileRunner,
    )
  } else {
    activeBackend = new LocalBackend(execFileRunner)
  }
  return activeBackend
}

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_RESULT_SIZE = 30_000 // 30KB — matches Claude Code's BashTool limit

export const bashTool = defineTool({
  name: 'bash',
  description:
    'Execute a shell command and return stdout/stderr. ' +
    'Use for file operations, running scripts, installing packages, etc. ' +
    `Runs in ${detectPlatform() === 'windows' ? 'PowerShell/cmd' : 'bash'} (auto-detected).`,

  inputSchema: z.object({
    command: z.string().describe('The shell command to execute.'),
    timeout: z.number().optional().describe(`Timeout in ms. Defaults to ${DEFAULT_TIMEOUT_MS}.`),
    cwd: z.string().optional().describe('Working directory for the command.'),
    backend: z.enum(['local', 'docker', 'ssh']).optional()
      .describe('Where to run it. Default from CMDR_BACKEND, else local.'),
  }),

  execute: async (input, context) => {
    // Security check
    const check = sanitizeBashCommand(input.command)
    if (!check.safe) {
      return { data: `Command blocked: ${check.reason}`, isError: true }
    }

    // A password piped to sudo is masked in everything the tool returns.
    const sudo = sudoPassword()
    if (sudo) secretMasker.add(sudo)

    const timeoutMs = input.timeout ?? DEFAULT_TIMEOUT_MS
    const cwd = input.cwd ?? context.cwd ?? process.cwd()

    const backendKind = (input.backend
      ?? (process.env.CMDR_BACKEND as 'local' | 'docker' | 'ssh' | undefined)
      ?? 'local')

    let result
    if (backendKind === 'local') {
      result = await execute({
        command: check.sanitized,
        cwd,
        timeoutMs,
        signal: context.abortSignal,
      })
    } else {
      // A container or a remote host: cwd is the workspace the backend maps.
      const remote = await configuredBackend(backendKind).exec(check.sanitized, timeoutMs)
      result = {
        stdout: remote.stdout,
        stderr: remote.exitCode === 0 ? remote.stderr : remote.stderr,
        exitCode: remote.exitCode,
        timedOut: false,
        interrupted: false,
      }
    }

    const parts: string[] = []
    if (result.stdout) parts.push(result.stdout)
    if (result.stderr) parts.push(`[stderr]\n${result.stderr}`)
    if (result.timedOut) parts.push(`[timed out after ${timeoutMs}ms]`)
    if (result.interrupted) parts.push('[interrupted by user]')
    if (result.exitCode !== 0) parts.push(`[exit code: ${result.exitCode}]`)

    let output = secretMasker.mask(parts.join('\n') || '(no output)')

    // Truncate large outputs to prevent context overflow
    if (output.length > MAX_RESULT_SIZE) {
      const truncated = output.slice(0, MAX_RESULT_SIZE)
      output = truncated + `\n[output truncated: ${output.length} chars total, showing first ${MAX_RESULT_SIZE}]`
    }

    return {
      data: output,
      isError: result.exitCode !== 0,
    }
  },
})
