/**
 * cmdr import — bring settings over from other coding agents.
 *
 * It reads the files those tools actually write, maps what has a cmdr equivalent
 * and reports what it ignored. Nothing is guessed: an absent file is reported as
 * absent, and `--dry-run` prints the plan without writing.
 */

import { readFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'

export type AgentSource = 'claude' | 'codex' | 'opencode' | 'cursor'

export interface ImportedMcpServer {
  name: string
  command?: string
  args?: string[]
  url?: string
}

export interface ImportedSettings {
  model?: string
  provider?: string
  mcpServers: ImportedMcpServer[]
  allowedTools: string[]
}

export interface ImportSourceReport {
  agent: AgentSource
  path: string
  found: boolean
  note: string
}

export interface ImportPlan {
  sources: ImportSourceReport[]
  settings: ImportedSettings
  notes: string[]
}

export interface ImportOptions {
  home?: string
  cwd?: string
  from?: AgentSource | 'all'
  readFileImpl?: typeof readFile
}

/** Read a file as text, returning null when it does not exist. */
async function tryRead(path: string, readFileImpl: typeof readFile): Promise<string | null> {
  try {
    return await readFileImpl(path, 'utf-8')
  } catch {
    return null
  }
}

/** Parse the subset of TOML Codex writes: top-level keys and [mcp_servers.*]. */
export function parseCodexConfig(text: string): { model?: string; provider?: string; mcpServers: ImportedMcpServer[] } {
  const result: { model?: string; provider?: string; mcpServers: ImportedMcpServer[] } = { mcpServers: [] }
  let section: string | null = null
  let current: ImportedMcpServer | null = null

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const header = line.match(/^\[([^\]]+)\]$/)
    if (header) {
      section = header[1]
      const mcp = section.match(/^mcp_servers\.([^.]+)$/)
      if (mcp) {
        current = { name: mcp[1] }
        result.mcpServers.push(current)
      } else {
        current = null
      }
      continue
    }

    const assignment = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/)
    if (!assignment) continue
    const [, key, rawValue] = assignment
    const value = rawValue.trim()

    if (!section) {
      if (key === 'model' && value.startsWith('"')) result.model = value.replace(/^"|"$/g, '')
      if (key === 'model_provider' && value.startsWith('"')) result.provider = value.replace(/^"|"$/g, '')
      continue
    }

    if (current) {
      if (key === 'command') current.command = value.replace(/^"|"$/g, '')
      if (key === 'url') current.url = value.replace(/^"|"$/g, '')
      if (key === 'args') {
        try {
          const parsed = JSON.parse(value) as unknown
          if (Array.isArray(parsed)) current.args = parsed.map(String)
        } catch {
          // Leave args empty rather than guess at a malformed array.
        }
      }
    }
  }

  return result
}

/** Read every source and build the plan. Never writes. */
export async function planImport(options: ImportOptions = {}): Promise<ImportPlan> {
  const readFileImpl = options.readFileImpl ?? readFile
  const home = options.home ?? homedir()
  const cwd = options.cwd ?? process.cwd()
  const from = options.from ?? 'all'

  const sources: ImportSourceReport[] = []
  const settings: ImportedSettings = { mcpServers: [], allowedTools: [] }
  const notes: string[] = []

  const want = (agent: AgentSource): boolean => from === 'all' || from === agent

  // Claude Code
  if (want('claude')) {
    const path = join(home, '.claude', 'settings.json')
    const text = await tryRead(path, readFileImpl)
    if (text === null) {
      sources.push({ agent: 'claude', path, found: false, note: 'not installed' })
    } else {
      let note = 'read'
      try {
        const parsed = JSON.parse(text) as {
          model?: string
          env?: Record<string, string>
          permissions?: { allow?: string[]; deny?: string[] }
        }
        if (parsed.model) settings.model = parsed.model
        for (const rule of parsed.permissions?.allow ?? []) settings.allowedTools.push(rule)
        if (Object.keys(parsed.env ?? {}).length > 0) {
          notes.push('Claude env vars were not copied: keys stay in the operator’s environment.')
        }
        note = `model=${parsed.model ?? 'unset'}, allow rules=${parsed.permissions?.allow?.length ?? 0}`
      } catch {
        note = 'unreadable JSON'
      }
      sources.push({ agent: 'claude', path, found: true, note })
    }
  }

  // Codex
  if (want('codex')) {
    const path = join(home, '.codex', 'config.toml')
    const text = await tryRead(path, readFileImpl)
    if (text === null) {
      sources.push({ agent: 'codex', path, found: false, note: 'not installed' })
    } else {
      const parsed = parseCodexConfig(text)
      if (parsed.model) settings.model = settings.model ?? parsed.model
      if (parsed.provider) settings.provider = parsed.provider
      settings.mcpServers.push(...parsed.mcpServers)
      sources.push({
        agent: 'codex',
        path,
        found: true,
        note: `model=${parsed.model ?? 'unset'}, mcp servers=${parsed.mcpServers.length}`,
      })
    }
  }

  // OpenCode
  if (want('opencode')) {
    const path = join(home, '.config', 'opencode', 'opencode.json')
    const text = await tryRead(path, readFileImpl)
    if (text === null) {
      sources.push({ agent: 'opencode', path, found: false, note: 'not installed' })
    } else {
      let note = 'read'
      try {
        const parsed = JSON.parse(text) as {
          model?: string
          mcp?: Record<string, { type?: string; command?: string[]; url?: string }>
        }
        if (parsed.model) settings.model = settings.model ?? parsed.model
        let count = 0
        for (const [name, server] of Object.entries(parsed.mcp ?? {})) {
          count++
          if (server.command?.length) {
            settings.mcpServers.push({ name, command: server.command[0], args: server.command.slice(1) })
          } else if (server.url) {
            settings.mcpServers.push({ name, url: server.url })
          }
        }
        note = `model=${parsed.model ?? 'unset'}, mcp servers=${count}`
      } catch {
        note = 'unreadable JSON'
      }
      sources.push({ agent: 'opencode', path, found: true, note })
    }
  }

  // Cursor (project first, then user)
  if (want('cursor')) {
    const candidates = [join(cwd, '.cursor', 'mcp.json'), join(home, '.cursor', 'mcp.json')]
    let reported = false
    for (const path of candidates) {
      const text = await tryRead(path, readFileImpl)
      if (text === null) continue
      reported = true
      let note = 'read'
      try {
        const parsed = JSON.parse(text) as { mcpServers?: Record<string, { command?: string; args?: string[]; url?: string }> }
        const servers = Object.entries(parsed.mcpServers ?? {})
        for (const [name, server] of servers) {
          settings.mcpServers.push({ name, command: server.command, args: server.args, url: server.url })
        }
        note = `mcp servers=${servers.length}`
      } catch {
        note = 'unreadable JSON'
      }
      sources.push({ agent: 'cursor', path, found: true, note })
    }
    if (!reported) {
      sources.push({ agent: 'cursor', path: candidates[0], found: false, note: 'not installed' })
    }
  }

  // A name repeated across sources keeps the first and is reported.
  const seen = new Set<string>()
  settings.mcpServers = settings.mcpServers.filter(server => {
    if (seen.has(server.name)) {
      notes.push(`MCP server "${server.name}" appeared twice; the first was kept.`)
      return false
    }
    seen.add(server.name)
    return true
  })

  if (!settings.model) notes.push('No model was found in any source; cmdr keeps its own default.')
  if (settings.allowedTools.length > 0) {
    notes.push('Claude allow rules are printed for review; cmdr permission rules are not rewritten from them.')
  }

  return { sources, settings, notes }
}

/** Merge a plan into ~/.cmdr/settings.json. */
export async function applyImport(
  plan: ImportPlan,
  options: { home?: string; readFileImpl?: typeof readFile } = {},
): Promise<string> {
  const home = options.home ?? homedir()
  const path = join(home, '.cmdr', 'settings.json')
  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(await (options.readFileImpl ?? readFile)(path, 'utf-8')) as Record<string, unknown>
  } catch {
    current = {}
  }

  const merged: Record<string, unknown> = { ...current }
  if (plan.settings.model) merged.model = plan.settings.model
  if (plan.settings.provider) merged.provider = plan.settings.provider

  if (plan.settings.mcpServers.length > 0) {
    const existing = (current.mcp as { servers?: unknown[] } | undefined)?.servers ?? []
    const known = new Set((existing as { name?: string }[]).map(server => server.name))
    const added = plan.settings.mcpServers
      .filter(server => !known.has(server.name))
      .map(server => ({
        name: server.name,
        ...(server.command ? { command: server.command } : {}),
        ...(server.args ? { args: server.args } : {}),
        ...(server.url ? { url: server.url } : {}),
        transport: server.command ? 'stdio' : 'http',
      }))
    merged.mcp = { ...(current.mcp as object ?? {}), servers: [...existing, ...added] }
  }

  const { mkdir, writeFile } = await import('fs/promises')
  const { dirname } = await import('path')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(merged, null, 2)}\n`, 'utf-8')
  return path
}
