/**
 * cmdr setup: a reachable Ollama gets a model and a config file; an
 * unreachable one gets a message and no files at all.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { recommendModel, runSetup } from '../../src/cli/setup.js'

describe('cmdr setup', () => {
  it('picks a coding model when one is available', () => {
    expect(recommendModel(['llama3.1:8b', 'qwen3-coder:latest'])).toBe('qwen3-coder:latest')
    expect(recommendModel(['llama3.1:8b'])).toBe('llama3.1:8b')
    expect(recommendModel([])).toBeUndefined()
  })

  it('writes the chosen model into ~/.cmdr/settings.json', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-setup-'))
    const fetchImpl = (async () => new Response(JSON.stringify({
      models: [{ name: 'llama3.1:8b' }, { name: 'qwen3-coder:latest' }],
    }), { status: 200 })) as typeof fetch

    const result = await runSetup({ baseUrl: 'http://localhost:11434', yes: true }, { home, fetchImpl, keyedProvider: null })
    expect(result.ok).toBe(true)
    expect(result.model).toBe('qwen3-coder:latest')

    const config = JSON.parse(await readFile(join(home, '.cmdr', 'settings.json'), 'utf-8')) as { model?: string }
    expect(config.model).toBe('qwen3-coder:latest')
    expect(config.provider).toBe('ollama')
  })

  it('keeps the rest of an existing config', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-setup-'))
    const { mkdir, writeFile } = await import('fs/promises')
    await mkdir(join(home, '.cmdr'), { recursive: true })
    await writeFile(join(home, '.cmdr', 'settings.json'), JSON.stringify({ permissionMode: 'normal' }), 'utf-8')

    const fetchImpl = (async () => new Response(JSON.stringify({
      models: [{ name: 'qwen3-coder:latest' }],
    }), { status: 200 })) as typeof fetch

    await runSetup({ yes: true }, { home, fetchImpl, keyedProvider: null })
    const config = JSON.parse(await readFile(join(home, '.cmdr', 'settings.json'), 'utf-8')) as Record<string, unknown>
    expect(config.permissionMode).toBe('normal')
    expect(config.model).toBe('qwen3-coder:latest')
    expect(config.provider).toBe('ollama')
  })

  it('writes nothing when Ollama is unreachable', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-setup-'))
    const fetchImpl = (async () => { throw new Error('ECONNREFUSED') }) as typeof fetch

    const result = await runSetup({ yes: true }, { home, fetchImpl, keyedProvider: null })
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/not reachable/)
    await expect(stat(join(home, '.cmdr', 'settings.json'))).rejects.toThrow()
  })

  it('refuses a model Ollama does not have', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-setup-'))
    const fetchImpl = (async () => new Response(JSON.stringify({
      models: [{ name: 'llama3.1:8b' }],
    }), { status: 200 })) as typeof fetch

    const result = await runSetup({ yes: true, model: 'nope' }, { home, fetchImpl, keyedProvider: null })
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/not in Ollama/)
  })
})
