/**
 * Execution backends: the hardening flags are the point, so they are checked
 * exactly, and a fake runner exercises the lifecycle without docker or ssh.
 */

import { describe, expect, it } from 'vitest'
import {
  DockerBackend,
  LocalBackend,
  SshBackend,
  createBackend,
  dockerConfigSchema,
  dockerExecArgv,
  dockerRunArgv,
  sshArgv,
  sshConfigSchema,
  type CommandResult,
  type Runner,
} from '../../src/tools/shell/backends.js'

function fakeRunner(responses: Record<string, CommandResult> = {}): { runner: Runner; calls: { file: string; args: string[] }[] } {
  const calls: { file: string; args: string[] }[] = []
  const runner: Runner = async (file, args) => {
    calls.push({ file, args })
    const key = `${file} ${args[0] ?? ''}`
    return responses[key] ?? { stdout: '', stderr: '', exitCode: 0 }
  }
  return { runner, calls }
}

describe('docker backend', () => {
  it('hardens by default: no network, read-only root, all caps dropped, PID limit', () => {
    const config = dockerConfigSchema.parse({})
    const argv = dockerRunArgv(config, 'cmdr-1')
    const text = argv.join(' ')

    expect(argv[0]).toBe('run')
    expect(argv).toContain('--read-only')
    expect(text).toContain('--network none')
    expect(text).toContain('--cap-drop ALL')
    expect(text).toContain('--security-opt no-new-privileges')
    expect(text).toContain('--pids-limit 256')
    expect(text).toContain('--cpus 2')
    expect(text).toContain('--memory 2g')
    expect(argv.slice(-2)).toEqual(['sleep', 'infinity'])
  })

  it('validates the resource knobs rather than passing junk to docker', () => {
    expect(() => dockerConfigSchema.parse({ memory: 'lots' })).toThrow()
    expect(() => dockerConfigSchema.parse({ pidsLimit: 4 })).toThrow()
    expect(() => dockerConfigSchema.parse({ cpus: 0 })).toThrow()
  })

  it('starts one container, then execs into it', async () => {
    const { runner, calls } = fakeRunner({
      'docker inspect': { stdout: '', stderr: 'no such container', exitCode: 1 },
      'docker exec': { stdout: 'hello', stderr: '', exitCode: 0 },
    })
    const backend = new DockerBackend(dockerConfigSchema.parse({ workspace: '/tmp' }), runner)

    const result = await backend.exec('echo hello')
    expect(result.stdout).toBe('hello')
    expect(calls[0].file).toBe('docker')
    expect(calls[0].args[0]).toBe('inspect')
    expect(calls[1].args[0]).toBe('run')
    expect(calls[2].args).toEqual(dockerExecArgv(`cmdr-${process.pid}`, 'echo hello'))
  })

  it('refuses to start when docker fails, with docker’s own message', async () => {
    const { runner } = fakeRunner({
      'docker inspect': { stdout: '', stderr: 'missing', exitCode: 1 },
      'docker run': { stdout: '', stderr: 'permission denied', exitCode: 125 },
    })
    const backend = new DockerBackend(dockerConfigSchema.parse({}), runner)
    await expect(backend.exec('ls')).rejects.toThrow(/permission denied/)
  })

  it('removes the container on stop', async () => {
    const { runner, calls } = fakeRunner({
      'docker inspect': { stdout: 'running', stderr: '', exitCode: 0 },
    })
    const backend = new DockerBackend(dockerConfigSchema.parse({}), runner)
    await backend.exec('ls')
    await backend.stop()
    expect(calls[calls.length - 1].args).toEqual(['rm', '--force', `cmdr-${process.pid}`])
  })
})

describe('ssh backend', () => {
  it('refuses a password prompt and uses batch mode', () => {
    const argv = sshArgv(sshConfigSchema.parse({ host: 'build.example.test', user: 'reyyan' }), 'npm test')
    expect(argv).toContain('BatchMode=yes')
    expect(argv).toContain('StrictHostKeyChecking=accept-new')
    expect(argv).toContain('reyyan@build.example.test')
    expect(argv.slice(-3)).toEqual(['sh', '-lc', 'npm test'])
  })

  it('requires a host', () => {
    expect(() => sshConfigSchema.parse({ host: '' })).toThrow()
  })

  it('runs one command through ssh', async () => {
    const { runner, calls } = fakeRunner({ 'ssh -o': { stdout: 'ok', stderr: '', exitCode: 0 } })
    const backend = new SshBackend(sshConfigSchema.parse({ host: 'h.example.test' }), runner)
    const result = await backend.exec('uname -a')
    expect(result.stdout).toBe('ok')
    expect(calls[0].file).toBe('ssh')
  })
})

describe('backend selection', () => {
  it('creates a local backend by default', async () => {
    const { runner, calls } = fakeRunner({ '/bin/sh -lc': { stdout: '3.1.1', stderr: '', exitCode: 0 } })
    const backend = createBackend('local', {}, runner)
    expect(backend).toBeInstanceOf(LocalBackend)
    const result = await backend.exec('node -v')
    expect(result.stdout).toBe('3.1.1')
    expect(calls[0].args).toEqual(['-lc', 'node -v'])
  })

  it('creates docker and ssh backends from config', () => {
    expect(createBackend('docker', { docker: { image: 'alpine:3.20' } }, fakeRunner().runner))
      .toBeInstanceOf(DockerBackend)
    expect(createBackend('ssh', { ssh: { host: 'h.example.test' } }, fakeRunner().runner))
      .toBeInstanceOf(SshBackend)
  })
})
