/**
 * ACP session — the cmdr agent behind the editor adapter.
 *
 * One session is one agent, with its own conversation and its own abort signal.
 * The adapter streams text chunks; this yields them from the same runner the
 * terminal uses, so the editor and the terminal see one cmdr.
 */

import { Agent } from '../core/agent.js'
import { PermissionManager } from '../core/permissions.js'
import { SOLO_CODER } from '../core/presets.js'
import { createAdapter, detectProviderFromModel } from '../llm/provider-factory.js'
import { buildSystemPrompt } from '../session/prompt-builder.js'
import { discoverProject } from '../session/project-context.js'
import { ToolRegistry } from '../tools/registry.js'
import { registerBuiltInTools } from '../tools/built-in/index.js'
import { MemoryManager } from '../memory/memory-manager.js'
import type { AcpAgent } from './adapter.js'

export async function createAcpAgentFactory(cwd: string, model: string): Promise<(sessionId: string) => AcpAgent> {
  const provider = detectProviderFromModel(model) ?? 'ollama'
  const adapter = createAdapter({ provider })
  const projectContext = await discoverProject(cwd)
  const memoryPrompt = await new MemoryManager(cwd).getMemoryPrompt()
  const systemPrompt = buildSystemPrompt({
    basePrompt: SOLO_CODER.systemPrompt!,
    projectContext,
    model,
    memoryPrompt: memoryPrompt || undefined,
  })

  return (sessionId: string): AcpAgent => {
    const registry = new ToolRegistry()
    registerBuiltInTools(registry)
    const permissions = new PermissionManager('normal')
    let controller: AbortController | null = null

    const agent = new Agent(
      {
        ...SOLO_CODER,
        name: `cmdr-acp-${sessionId}`,
        model,
        systemPrompt,
        tools: Array.from(new Set([
          ...(SOLO_CODER.tools ?? []),
          ...registry.list().map(tool => tool.name),
        ])),
      },
      adapter,
      registry,
      cwd,
      permissions,
    )

    return {
      async prompt(text: string, onText: (chunk: string) => void): Promise<void> {
        controller = new AbortController()
        try {
          for await (const event of agent.stream(text, undefined, controller.signal)) {
            if (event.type === 'text' && typeof event.data === 'string' && event.data) {
              onText(event.data)
            }
          }
        } finally {
          controller = null
        }
      },
      cancel(): void {
        controller?.abort()
      },
    }
  }
}
