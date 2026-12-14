/**
 * cmdr import: reads what the other agents actually wrote, maps the parts that
 * have an equivalent and reports the rest. A dry run writes nothing.
 *
 * The sources are fed through a reader, so the tests do not need the other
 * agents installed — the parsing is what is under test.
 */

import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseCodexConfig, planImport, applyImport } from '../../src/cli/import-agent.js'

type Reader = typeof readFile

function reader(files: Record<string, string>): Reader {
  return (async (path: string) => {
    const text = files[String(path)]
    if (text === undefined) throw new Error(`ENOENT: ${path}`)
    return text
  }) as Reader
}

describe('cmdr import', () => {
  it('reads the subset of Codex TOML that matters', () => {
    const parsed = parseCodexConfig([
      'model = "gpt-5-codex"',
      'model_provider = "openai"',
      '',
      '[mcp_servers.github]',
      'command = "npx"',
      'args = ["-y", "@modelcontextprotocol/server-github"]',
      '',
      '[mcp_servers.docs]',
      'url = "https://docs.example.test/mcp"',
    ].join('\n'))

    expect(parsed.model).toBe('gpt-5-codex')
    expect(parsed.provider).toBe('openai')
    expect(parsed.mcpServers).toEqual([
      { name: 'github', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] },
      { name: 'docs', url: 'https://docs.example.test/mcp' },
    ])
  })

  it('plans from every source without writing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-import-'))
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-import-project-'))
    const readFileImpl = reader({
      [join(home, '.claude', 'settings.json')]: JSON.stringify({
        model: 'claude-sonnet-4-5',
        permissions: { allow: ['bash(npm test:*)'] },
      }),
      [join(home, '.codex', 'config.toml')]: [
        'model = "gpt-5-codex"',
        '[mcp_servers.github]',
        'command = "npx"',
      ].join('\n'),
      [join(cwd, '.cursor', 'mcp.json')]: JSON.stringify({
        mcpServers: { linear: { command: 'linear-mcp' } },
      }),
    })

    const plan = await planImport({ home, cwd, readFileImpl })
    const found = plan.sources.filter(source => source.found).map(source => source.agent).sort()
    expect(found).toEqual(['claude', 'codex', 'cursor'])
    expect(plan.sources.find(source => source.agent === 'opencode')?.found).toBe(false)
    expect(plan.settings.mcpServers.map(server => server.name).sort()).toEqual(['github', 'linear'])
    expect(plan.settings.allowedTools).toEqual(['bash(npm test:*)'])

    // Nothing was written by planning.
    await expect(readFile(join(home, '.cmdr', 'settings.json'), 'utf-8')).rejects.toThrow()
  })

  it('applies the plan and records the transport', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-import-'))
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-import-project-'))
    const readFileImpl = reader({
      [join(home, '.codex', 'config.toml')]: [
        'model = "gpt-5-codex"',
        '[mcp_servers.github]',
        'command = "npx"',
      ].join('\n'),
    })

    const plan = await planImport({ home, cwd, from: 'codex', readFileImpl })
    await applyImport(plan, { home })
    const config = JSON.parse(await readFile(join(home, '.cmdr', 'settings.json'), 'utf-8')) as {
      model?: string
      mcp?: { servers?: { name: string; command?: string; transport?: string }[] }
    }
    expect(config.model).toBe('gpt-5-codex')
    expect(config.mcp?.servers).toEqual([
      { name: 'github', command: 'npx', transport: 'stdio' },
    ])
  })

  it('keeps the first server when two sources name the same one', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-import-'))
    const cwd = await mkdtemp(join(tmpdir(), 'cmdr-import-project-'))
    const readFileImpl = reader({
      [join(home, '.codex', 'config.toml')]: [
        '[mcp_servers.github]',
        'command = "from-codex"',
      ].join('\n'),
      [join(cwd, '.cursor', 'mcp.json')]: JSON.stringify({
        mcpServers: { github: { command: 'from-cursor' } },
      }),
    })

    const plan = await planImport({ home, cwd, readFileImpl })
    expect(plan.settings.mcpServers).toHaveLength(1)
    expect(plan.settings.mcpServers[0].command).toBe('from-codex')
    expect(plan.notes.join(' ')).toMatch(/appeared twice/)
  })

  it('says what it did not find, and writes nothing', async () => {
    const home = await mkdtemp(join(tmpdir(), 'cmdr-import-'))
    const plan = await planImport({ home, cwd: home, readFileImpl: reader({}) })
    expect(plan.sources.every(source => !source.found)).toBe(true)
    expect(plan.notes.join(' ')).toMatch(/No model/)
    await writeFile(join(home, 'nothing.txt'), 'x', 'utf-8')
    await expect(readFile(join(home, '.cmdr', 'settings.json'), 'utf-8')).rejects.toThrow()
  })
})
