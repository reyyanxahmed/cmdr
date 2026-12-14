/**
 * Toolsets: selection narrows the registry, and typos are refused.
 *
 * A silent typo in `--toolsets` would quietly remove tools the model then
 * cannot use, so unknown names throw with the catalogue in the message.
 */

import { describe, expect, it } from 'vitest'
import {
  PRESETS,
  TOOLSETS,
  ToolsetError,
  buildRegistry,
  listToolsets,
  resolveTools,
  restrictRegistry,
} from '../../src/tools/toolsets.js'
import { ToolRegistry } from '../../src/tools/registry.js'
import { BUILT_IN_TOOLS } from '../../src/tools/built-in/index.js'

describe('toolsets', () => {
  it('names only tools cmdr registers', () => {
    const registered = new Set(BUILT_IN_TOOLS.map(tool => tool.name))
    // Browser tools are registered separately when Playwright is present.
    // Registered outside BUILT_IN_TOOLS: browser tools need Playwright, and the
    // process tool is loaded lazily so importing the catalogue starts nothing.
    const external = new Set([
      'browser_open', 'browser_click', 'browser_fill', 'browser_text', 'browser_screenshot',
      'process',
    ])
    for (const toolset of TOOLSETS) {
      for (const tool of toolset.tools) {
        if (external.has(tool)) continue
        expect(registered.has(tool), `${toolset.name} names unknown tool ${tool}`).toBe(true)
      }
    }
  })

  it('has no duplicate toolset names', () => {
    const names = listToolsets()
    expect(new Set(names).size).toBe(names.length)
  })

  it('resolves a preset through its toolsets', () => {
    const resolved = resolveTools(['cmdr-safe'])
    expect(resolved.has('file_read')).toBe(true)
    expect(resolved.has('bash')).toBe(false)
  })

  it('keeps safe read-only', () => {
    const resolved = resolveTools(['safe'])
    for (const forbidden of ['bash', 'file_write', 'file_edit', 'process']) {
      expect(resolved.has(forbidden), `safe must not include ${forbidden}`).toBe(false)
    }
  })

  it('refuses an unknown toolset, and says what is known', () => {
    expect(() => resolveTools(['core', 'nope'])).toThrow(ToolsetError)
    expect(() => resolveTools(['core', 'nope'])).toThrow(/Known:/)
  })

  it('builds a registry holding only the selection', () => {
    const registry = buildRegistry(['safe'])
    expect(registry.has('file_read')).toBe(true)
    expect(registry.has('bash')).toBe(false)
    expect(registry.list().length).toBeGreaterThan(0)
  })

  it('restricts in place and leaves plugin, mcp and browser tools alone', () => {
    const registry = new ToolRegistry()
    for (const tool of BUILT_IN_TOOLS) registry.register(tool)
    registry.register({ name: 'mcp_extra', description: 'x', inputSchema: BUILT_IN_TOOLS[0].inputSchema, execute: async () => ({ data: '' }) })
    registry.register({ name: 'plugin_extra', description: 'x', inputSchema: BUILT_IN_TOOLS[0].inputSchema, execute: async () => ({ data: '' }) })

    restrictRegistry(registry, ['safe'])

    expect(registry.has('mcp_extra')).toBe(true)
    expect(registry.has('plugin_extra')).toBe(true)
    expect(registry.has('file_read')).toBe(true)
    expect(registry.has('bash')).toBe(false)
  })

  it('every preset resolves', () => {
    for (const name of Object.keys(PRESETS)) {
      expect(() => resolveTools([name]), name).not.toThrow()
      expect(resolveTools([name]).size, `${name} selects nothing`).toBeGreaterThan(0)
    }
  })
})
