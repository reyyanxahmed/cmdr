/**
 * Tool definition framework for cmdr.
 *
 * Provides defineTool(), ToolRegistry, and zodToJsonSchema utilities.
 */

import { z, type ZodSchema } from 'zod'
import type { ToolDefinition, ToolResult, ToolUseContext, LLMToolDef } from '../core/types.js'

export type { ToolDefinition, ToolResult, ToolUseContext }

// ---------------------------------------------------------------------------
// defineTool
// ---------------------------------------------------------------------------

export function defineTool<TInput>(config: {
  name: string
  description: string
  inputSchema: ZodSchema<TInput>
  execute: (input: TInput, context: ToolUseContext) => Promise<ToolResult>
}): ToolDefinition<TInput> {
  return {
    name: config.name,
    description: config.description,
    inputSchema: config.inputSchema,
    execute: config.execute,
  }
}

// ---------------------------------------------------------------------------
// ToolRegistry
// ---------------------------------------------------------------------------

export class ToolRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly tools = new Map<string, ToolDefinition<any>>()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register(tool: ToolDefinition<any>): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`ToolRegistry: tool "${tool.name}" is already registered.`)
    }
    this.tools.set(tool.name, tool)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(name: string): ToolDefinition<any> | undefined {
    return this.tools.get(name)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  list(): ToolDefinition<any>[] {
    return Array.from(this.tools.values())
  }

  has(name: string): boolean {
    return this.tools.has(name)
  }

  unregister(name: string): void {
    this.tools.delete(name)
  }

  toToolDefs(): LLMToolDef[] {
    return Array.from(this.tools.values()).map((tool) => {
      const schema = zodToJsonSchema(tool.inputSchema)
      return {
        name: tool.name,
        description: tool.description,
        inputSchema: schema,
      } satisfies LLMToolDef
    })
  }
}

// ---------------------------------------------------------------------------
// zodToJsonSchema
// ---------------------------------------------------------------------------

/**
 * JSON Schema for a tool's input. Zod 4 converts its own schemas, so this is a
 * thin, honest wrapper: the input side (defaults applied, optional fields not
 * required), with the dialect key removed because providers want the bare object.
 * A schema that cannot be represented falls back to an open object rather than
 * throwing at the first tool definition.
 */
export function zodToJsonSchema(schema: ZodSchema): Record<string, unknown> {
  try {
    const json = z.toJSONSchema(schema as z.ZodType, {
      io: 'input',
      unrepresentable: 'any',
    }) as Record<string, unknown>
    delete json.$schema
    return json
  } catch {
    return { type: 'object', properties: {}, additionalProperties: true }
  }
}
