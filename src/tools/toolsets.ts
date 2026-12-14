/**
 * Toolsets — named groups over the flat tool registry.
 *
 * A toolset is a selection preset: it says which tools an operator (or a
 * platform) gets, without changing how the tools themselves work. Presets that
 * name nothing are a mistake, so the catalogue is validated at import time.
 */

import { ToolRegistry } from './registry.js'
import { BUILT_IN_TOOLS } from './built-in/index.js'

export interface Toolset {
  readonly name: string
  readonly description: string
  readonly tools: readonly string[]
}

/**
 * The catalogue. `core` is the minimum a coding session needs; `safe` is the
 * read-only subset for running against code you do not trust.
 */
export const TOOLSETS: readonly Toolset[] = [
  {
    name: 'terminal',
    description: 'Shell execution with a working directory and timeout',
    tools: ['bash'],
  },
  {
    name: 'process',
    description: 'Background process lifecycle: list, poll, wait, log, kill, write',
    tools: ['process'],
  },
  {
    name: 'file',
    description: 'Read, write, edit, find and search files',
    tools: ['file_read', 'file_write', 'file_edit', 'grep', 'glob'],
  },
  {
    name: 'git',
    description: 'Diff, log, commit, branch and worktree',
    tools: ['git_diff', 'git_log', 'git_commit', 'git_branch', 'git_worktree'],
  },
  {
    name: 'web',
    description: 'Search and fetch, with the SSRF guard',
    tools: ['web_search', 'web_fetch'],
  },
  {
    name: 'browser',
    description: 'Playwright browser automation, raw CDP control and dialog handling',
    tools: [
      'browser_open', 'browser_click', 'browser_fill', 'browser_text', 'browser_screenshot',
      'browser_cdp', 'browser_dialog',
    ],
  },
  {
    name: 'media',
    description: 'Image generation and speech, when a provider key is set',
    tools: ['image_generate', 'text_to_speech'],
  },
  {
    name: 'vision',
    description: 'Notebook and diagnostics helpers around files',
    tools: ['notebook_read', 'notebook_edit', 'notebook_run', 'diagnostics'],
  },
  {
    name: 'skills',
    description: 'Skill discovery',
    tools: [],
  },
  {
    name: 'todo',
    description: 'A task list the model maintains itself',
    tools: ['todo_write'],
  },
  {
    name: 'tasks',
    description: 'Background task queue',
    tools: ['task_create', 'task_list', 'task_get', 'task_stop'],
  },
  {
    name: 'memory',
    description: 'Persistent memory and the operator profile',
    tools: ['memory_read', 'memory_write', 'profile'],
  },
  {
    name: 'cronjob',
    description: 'Scheduled jobs',
    tools: ['cron_create', 'cron_list', 'cron_delete'],
  },
  {
    name: 'code_execution',
    description: 'Notebook execution and PDF report generation',
    tools: ['notebook_run', 'pdf_report'],
  },
  {
    name: 'delegation',
    description: 'Planning and plan-mode control',
    tools: ['enter_plan_mode', 'exit_plan_mode'],
  },
  {
    name: 'clarify',
    description: 'Ask the operator a question',
    tools: ['ask_user'],
  },
  {
    name: 'search',
    description: 'Semantic search over indexed files',
    tools: ['rag_search'],
  },
  {
    name: 'session_search',
    description: 'Recall over earlier conversations',
    tools: ['session_search'],
  },
  {
    name: 'mcp',
    description: 'MCP resources and registries',
    tools: ['mcp_list_resources', 'mcp_read_resource'],
  },
  {
    name: 'graph',
    description: 'Project graph queries',
    tools: ['graph_query', 'graph_impact', 'graph_review'],
  },
  {
    name: 'crypto',
    description: 'Hashes, signatures, TLS posture and ML-KEM encapsulation',
    tools: ['crypto'],
  },
  {
    name: 'security',
    description: 'Crypto primitives plus read-only file access, for review and audit work',
    tools: ['crypto', 'file_read', 'grep', 'glob', 'web_search', 'web_fetch', 'think'],
  },
  {
    name: 'engine',
    description: 'Vendored engine status and control',
    tools: ['engine'],
  },
  {
    name: 'gateway',
    description: 'Run a tool in the portal’s hosted gateway',
    tools: ['gateway'],
  },
  {
    name: 'reasoning',
    description: 'Extended reasoning scratchpad',
    tools: ['think'],
  },
  {
    name: 'core',
    description: 'What a coding session needs: files, shell, search, plan',
    tools: [
      'bash', 'process', 'file_read', 'file_write', 'file_edit', 'grep', 'glob',
      'todo_write', 'think', 'ask_user', 'enter_plan_mode', 'exit_plan_mode', 'patch', 'session_search',
    ],
  },
  {
    name: 'safe',
    description: 'Read-only: no writes, no shell, no network',
    tools: ['file_read', 'grep', 'glob', 'think', 'rag_search', 'git_diff', 'git_log'],
  },
  {
    name: 'all',
    description: 'Everything cmdr registers',
    tools: [],
  },
]

/** Platform presets: which toolsets each entry point starts with. */
export const PRESETS: Readonly<Record<string, readonly string[]>> = {
  cmdr: ['core', 'git', 'web', 'search', 'memory', 'tasks', 'cronjob', 'mcp', 'graph', 'reasoning'],
  'cmdr-cli': ['core', 'git', 'web', 'search', 'memory', 'tasks', 'cronjob', 'mcp', 'graph'],
  'cmdr-telegram': ['core', 'web', 'memory', 'tasks'],
  'cmdr-safe': ['safe'],
  'cmdr-security': ['security'],
}

/**
 * Narrow a registry in place, after plugins, MCP servers, subagents and browser
 * tools have added to it. Plugin tools are always kept when every requested
 * toolset resolved: they are opt-in by installation, not by toolset.
 */
export function restrictRegistry(registry: ToolRegistry, names: readonly string[], extra: readonly Toolset[] = []): void {
  const wanted = resolveTools(names, extra)
  const keep = new Set(wanted)

  for (const tool of registry.list()) {
    if (keep.has(tool.name)) continue
    if (tool.name.startsWith('mcp_') || tool.name.startsWith('plugin_') || tool.name.startsWith('browser_')) continue
    if (!isKnownTool(tool.name, extra)) continue
    registry.unregister(tool.name)
  }
}

function isKnownTool(name: string, extra: readonly Toolset[] = []): boolean {
  for (const toolset of TOOLSETS) {
    if (toolset.tools.includes(name)) return true
  }
  for (const toolset of extra) {
    if (toolset.tools.includes(name)) return true
  }
  return false
}

export class ToolsetError extends Error {}

export function getToolset(name: string, extra: readonly Toolset[] = []): Toolset | undefined {
  return TOOLSETS.find((toolset) => toolset.name === name)
    ?? extra.find((toolset) => toolset.name === name)
}

export function listToolsets(extra: readonly Toolset[] = []): string[] {
  return [...TOOLSETS.map((toolset) => toolset.name), ...extra.map((toolset) => toolset.name)]
}

/**
 * Resolve names to the union of their tools. Unknown names throw, with the
 * closest known name in the message: a silent typo would quietly remove tools.
 */
export function resolveTools(names: readonly string[], extra: readonly Toolset[] = []): Set<string> {
  const selected = new Set<string>()

  for (const name of names) {
    if (name in PRESETS) {
      for (const tool of resolveTools(PRESETS[name], extra)) selected.add(tool)
      continue
    }

    if (name === 'all') {
      for (const tool of BUILT_IN_TOOLS) selected.add(tool.name)
      for (const toolset of extra) for (const tool of toolset.tools) selected.add(tool)
      continue
    }

    const toolset = getToolset(name, extra)
    if (!toolset) {
      const known = [...listToolsets(extra), ...Object.keys(PRESETS)].join(', ')
      throw new ToolsetError(`Unknown toolset "${name}". Known: ${known}`)
    }
    for (const tool of toolset.tools) selected.add(tool)
  }

  return selected
}

/**
 * Build a registry holding only the selected tools. Browser tools are not in
 * BUILT_IN_TOOLS — they are registered separately when Playwright is present —
 * so they are added from the caller's registry when it has them.
 */
export function buildRegistry(names: readonly string[], base?: ToolRegistry): ToolRegistry {
  const wanted = resolveTools(names)
  const registry = new ToolRegistry()
  const source = base ?? defaultRegistry()

  for (const tool of source.list()) {
    if (wanted.has(tool.name)) registry.register(tool)
  }

  return registry
}

let _default: ToolRegistry | undefined

function defaultRegistry(): ToolRegistry {
  if (_default) return _default
  const registry = new ToolRegistry()
  for (const tool of BUILT_IN_TOOLS) {
    if (!registry.has(tool.name)) registry.register(tool)
  }
  _default = registry
  return registry
}

/**
 * Load the process tool lazily so that importing this module never starts a
 * child process, and tools without a registry are still describable.
 */
export async function registerProcessTool(registry: ToolRegistry): Promise<void> {
  const { processTool } = await import('./built-in/process.js')
  if (!registry.has(processTool.name)) registry.register(processTool)
}
