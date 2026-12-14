/**
 * Super-saiyan through the real Agent → AgentRunner → ToolRegistry path,
 * with a scripted model in place of an LLM.
 */
import { describe, it, expect } from 'vitest'
import { mkdtemp, rm, writeFile, readFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { Agent } from '../../src/core/agent.js'
import { ToolRegistry, defineTool } from '../../src/tools/registry.js'
import { runSuperSaiyan, type LegResult } from '../../src/core/super-saiyan.js'
import type {
  AgentConfig, LLMAdapter, LLMMessage, LLMStreamOptions, StreamEvent, ContentBlock,
} from '../../src/core/types.js'
import { z } from 'zod'

type Step = { text?: string; tool?: { name: string; input: Record<string, unknown> } }

/** Plays one step per LLM call; records the tool names it was offered. */
function scriptedAdapter(steps: Step[]) {
  let i = 0
  const offered: string[][] = []
  const adapter: LLMAdapter = {
    name: 'scripted',
    chat: async () => { throw new Error('unused') },
    async *stream(_m: LLMMessage[], options: LLMStreamOptions): AsyncIterable<StreamEvent> {
      offered.push((options.tools ?? []).map(t => t.name))
      const step = steps[Math.min(i++, steps.length - 1)]
      const content: ContentBlock[] = []
      if (step.text) {
        content.push({ type: 'text', text: step.text })
        yield { type: 'text', data: step.text }
      }
      if (step.tool) {
        const block = { type: 'tool_use' as const, id: `t${i}`, name: step.tool.name, input: step.tool.input }
        content.push(block)
        yield { type: 'tool_use', data: block }
      }
      yield {
        type: 'done',
        data: { id: `r${i}`, content, model: 'm', stop_reason: step.tool ? 'tool_use' : 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } },
      }
    },
  }
  return { adapter, offered, calls: () => i }
}

function legRunner(agent: Agent) {
  return async (message: string, maxTurns: number): Promise<LegResult> => {
    ;(agent.config as { maxTurns?: number }).maxTurns = maxTurns
    const before = agent.getState().tokenUsage
    let turns = 0
    let toolCalls = 0
    let output = ''
    for await (const e of agent.stream(message)) {
      if (e.type === 'text') output += e.data as string
      if (e.type === 'tool_use') toolCalls++
      if (e.type === 'done') turns += (e.data as { turns: number }).turns
    }
    const after = agent.getState().tokenUsage
    return {
      turns, toolCalls, output,
      tokens: {
        input_tokens: after.input_tokens - before.input_tokens,
        output_tokens: after.output_tokens - before.output_tokens,
      },
    }
  }
}

describe('super-saiyan with the real agent loop', () => {
  it('runs past a model that stops early, reaches the goal and passes verify', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'saiyan-e2e-'))
    try {
      const registry = new ToolRegistry()
      registry.register(defineTool({
        name: 'write_file',
        description: 'write a file',
        inputSchema: z.object({ path: z.string(), content: z.string() }),
        execute: async (input) => {
          await writeFile(join(cwd, input.path), input.content)
          return { data: 'ok' }
        },
      }))

      const { adapter, offered } = scriptedAdapter([
        // Leg 1: does a step, then stops to "ask" — a normal run would end here.
        { tool: { name: 'write_file', input: { path: 'answer.txt', content: 'wrong' } } },
        { text: 'I wrote a first draft. Want me to continue?' },
        // Leg 2 (after the nudge): claims completion too early.
        { tool: { name: 'goal_complete', input: { status: 'done', summary: 'done', evidence: 'wrote it' } } },
        { text: 'Done.' },
        // Leg 3 (after verify rejection): fixes it, notes progress, completes.
        { tool: { name: 'write_file', input: { path: 'answer.txt', content: '42' } } },
        { tool: { name: 'goal_progress', input: { done: 'answer.txt now holds 42', next: 'complete' } } },
        { tool: { name: 'goal_complete', input: { status: 'done', summary: 'answer.txt = 42', evidence: 'grep 42 answer.txt' } } },
        { text: 'Complete.' },
      ])

      const config = { name: 'cmdr', model: 'm', tools: ['write_file'] } as AgentConfig
      const agent = new Agent(config, adapter, registry, cwd)

      const ledger = await runSuperSaiyan({ goal: 'write 42 to answer.txt', cwd, verify: 'grep -q 42 answer.txt' }, {
        registry,
        agentConfig: agent.config,
        runLeg: legRunner(agent),
      })

      expect(ledger.status).toBe('completed')
      expect(ledger.legs).toBe(3)
      expect(await readFile(join(cwd, 'answer.txt'), 'utf-8')).toBe('42')
      expect(ledger.progress.map(p => p.done)).toEqual(['answer.txt now holds 42'])
      expect(ledger.evidence).toContain('exited 0')
      // The runner offered the goal tools to the model (past the allow-list).
      expect(offered[1]).toEqual(expect.arrayContaining(['write_file', 'goal_progress', 'goal_complete']))
      // ...and the allow-list is back to normal afterwards.
      expect(agent.config.tools).toEqual(['write_file'])
      expect(registry.has('goal_complete')).toBe(false)
      // The ledger is on disk and resumable by id.
      const onDisk = JSON.parse(await readFile(join(cwd, '.cmdr', 'saiyan', `${ledger.id}.json`), 'utf-8'))
      expect(onDisk.status).toBe('completed')
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })

  it('caps each leg at legTurns, not the agent default', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'saiyan-e2e-'))
    try {
      const registry = new ToolRegistry()
      registry.register(defineTool({
        name: 'noop', description: 'noop', inputSchema: z.object({}),
        execute: async () => ({ data: 'ok' }),
      }))
      const { adapter, calls } = scriptedAdapter([{ tool: { name: 'noop', input: {} } }])
      const agent = new Agent({ name: 'cmdr', model: 'm', tools: ['noop'] } as AgentConfig, adapter, registry, cwd)

      const ledger = await runSuperSaiyan({ goal: 'loop', cwd, maxTurns: 12, legTurns: 5 }, {
        registry, agentConfig: agent.config, runLeg: legRunner(agent),
      })
      expect(ledger.status).toBe('exhausted')
      expect(ledger.turns).toBe(12)
      expect(ledger.legs).toBe(3)
      expect(calls()).toBe(12)
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })
})
