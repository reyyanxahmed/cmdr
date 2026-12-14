/**
 * Dynamic MCP toolsets — one toolset per connected MCP server.
 *
 * A server named `github` becomes the toolset `mcp-github`, holding the tools it
 * advertised. The name is sanitized to `[a-z0-9-]`; a collision is refused
 * rather than merged, because two servers with one name cannot be told apart.
 */

import type { Toolset } from './toolsets.js'

export interface McpServerTools {
  name: string
  tools: { name: string }[]
}

/** `mcp-` plus a name that is safe to type on a command line. */
export function mcpToolsetName(server: string): string {
  const slug = server
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `mcp-${slug || 'server'}`
}

/** Build the toolsets for every connected server. */
export function buildMcpToolsets(servers: readonly McpServerTools[]): Toolset[] {
  const toolsets: Toolset[] = []
  const names = new Set<string>()

  for (const server of servers) {
    const name = mcpToolsetName(server.name)
    if (names.has(name)) {
      throw new Error(`Two MCP servers map to the toolset "${name}"; rename one of them.`)
    }
    names.add(name)
    toolsets.push({
      name,
      description: `Tools from the MCP server "${server.name}"`,
      tools: server.tools.map(tool => tool.name),
    })
  }

  return toolsets
}
