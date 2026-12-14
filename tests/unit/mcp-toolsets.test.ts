/**
 * Dynamic MCP toolsets: one per server, sanitized names, collisions refused,
 * and `--toolsets mcp-<server>` selects that server's tools.
 */

import { describe, expect, it } from 'vitest'
import { buildMcpToolsets, mcpToolsetName } from '../../src/tools/mcp-toolsets.js'
import { resolveTools } from '../../src/tools/toolsets.js'

describe('dynamic MCP toolsets', () => {
  it('sanitizes the server name', () => {
    expect(mcpToolsetName('github')).toBe('mcp-github')
    expect(mcpToolsetName('My Server!')).toBe('mcp-my-server')
    expect(mcpToolsetName('  ')).toBe('mcp-server')
  })

  it('builds one toolset per server with its tools', () => {
    const toolsets = buildMcpToolsets([
      { name: 'github', tools: [{ name: 'search' }, { name: 'create_issue' }] },
      { name: 'linear', tools: [{ name: 'list_issues' }] },
    ])
    expect(toolsets.map(toolset => toolset.name)).toEqual(['mcp-github', 'mcp-linear'])
    expect(toolsets[0].tools).toEqual(['search', 'create_issue'])
  })

  it('refuses two servers that map to one name', () => {
    expect(() => buildMcpToolsets([
      { name: 'My Server', tools: [] },
      { name: 'my-server', tools: [] },
    ])).toThrow(/rename one/)
  })

  it('resolves tools through a dynamic toolset', () => {
    const toolsets = buildMcpToolsets([{ name: 'github', tools: [{ name: 'search' }] }])
    const selected = resolveTools(['mcp-github'], toolsets)
    expect(selected.has('search')).toBe(true)

    expect(() => resolveTools(['mcp-nope'], toolsets)).toThrow(/Unknown toolset/)
    expect(resolveTools(['core'], toolsets).has('file_read')).toBe(true)
  })
})
