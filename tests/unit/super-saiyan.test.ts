import { describe, it, expect } from 'vitest'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  runSuperSaiyan, parseSaiyanArgs, kickoffPrompt, continuationPrompt,
  loadLedger, latestResumable, GOAL_TOOL_NAMES, COMPLETE_SENTINEL,
  type LegResult, type SaiyanLedger, type SaiyanUpdate,
} from '../../src/core/super-saiyan.js'
import { ToolRegistry } from '../../src/tools/registry.js'
import type { AgentConfig } from '../../src/core/types.js'

const usage = (n = 10) => ({ input_tokens: n, output_tokens: n })
const leg = (over: Partial<LegResult> = {}): LegResult => ({
  turns: 5, toolCalls: 3, tokens: usage(), output: 'working', ...over,
})

async function callTool(reg: ToolRegistry, name: string, input: Record<string, unknown>) {
  const tool = reg.get(name)
  if (!tool) throw new Error(`tool ${name} not armed`)
  return tool.execute(tool.inputSchema.parse(input), { agent: { name: 'x', role: 'x', model: 'x' } })
}

/** A fake agent: each leg calls `script[i]` with the tool registry so it can call goal tools. */
function harness(script: Array<(reg: ToolRegistry) => Promise<LegResult> | LegResult>) {
  const registry = new ToolRegistry()
  const agentConfig = { name: 'cmdr', tools: ['file_read'] } as unknown as AgentConfig
  const messages: string[] = []
  const budgets: number[] = []
  const updates: SaiyanUpdate[] = []
  const saved: SaiyanLedger[] = []
  let i = 0
  return {
    registry, agentConfig, messages, budgets, updates, saved,
    deps: {
      registry,
      agentConfig,
      runLeg: async (message: string, maxTurns: number) => {
        messages.push(message)
        budgets.push(maxTurns)
        const step = script[Math.min(i++, script.length - 1)]
        return step(registry)
      },
      onUpdate: (u: SaiyanUpdate) => updates.push(u),
      save: async (l: SaiyanLedger) => { saved.push(JSON.parse(JSON.stringify(l))) },
    },
  }
}

const opts = { goal: 'make the tests pass', cwd: '/nowhere' }

describe('runSuperSaiyan', () => {
  it('keeps going past legs until goal_complete is called', async () => {
    const h = harness([
      () => leg(),
      () => leg(),
      async (reg) => {
        await callTool(reg, 'goal_progress', { done: 'fixed parser', next: 'run tests' })
        await callTool(reg, 'goal_complete', { status: 'done', summary: 'all green', evidence: 'npm test: 12 passed' })
        return leg()
      },
    ])
    const ledger = await runSuperSaiyan(opts, h.deps)
    expect(ledger.status).toBe('completed')
    expect(ledger.legs).toBe(3)
    expect(ledger.turns).toBe(15)
    expect(ledger.outcome).toBe('all green')
    expect(ledger.progress.map(p => p.done)).toEqual(['fixed parser'])
    expect(h.messages[0]).toContain('SUPER-SAIYAN MODE')
    expect(h.messages[1]).toContain('continuing (leg 2')
  })

  it('arms the goal tools for the run and disarms them after', async () => {
    let armedDuring = false
    let allowListDuring: string[] = []
    const h = harness([async (reg) => {
      armedDuring = GOAL_TOOL_NAMES.every(n => reg.has(n))
      allowListDuring = [...(h.agentConfig as unknown as { tools: string[] }).tools]
      await callTool(reg, 'goal_complete', { status: 'done', summary: 's', evidence: 'e' })
      return leg()
    }])
    await runSuperSaiyan(opts, h.deps)
    expect(armedDuring).toBe(true)
    expect(allowListDuring).toEqual(['file_read', 'goal_progress', 'goal_complete'])
    expect(GOAL_TOOL_NAMES.some(n => h.registry.has(n))).toBe(false)
    expect((h.agentConfig as unknown as { tools: string[] }).tools).toEqual(['file_read'])
  })

  it('rejects a completion claim when verify fails, then accepts once it passes', async () => {
    let verifyCalls = 0
    const complete = async (reg: ToolRegistry) => {
      await callTool(reg, 'goal_complete', { status: 'done', summary: 'done', evidence: 'trust me' })
      return leg()
    }
    const h = harness([complete, complete])
    const ledger = await runSuperSaiyan({ ...opts, verify: 'npm test' }, {
      ...h.deps,
      runVerify: async () => {
        verifyCalls++
        return verifyCalls === 1 ? { ok: false, output: 'FAIL src/a.test.ts' } : { ok: true, output: 'ok' }
      },
    })
    expect(ledger.status).toBe('completed')
    expect(verifyCalls).toBe(2)
    expect(h.messages[1]).toContain('REJECTED')
    expect(h.messages[1]).toContain('FAIL src/a.test.ts')
    expect(ledger.evidence).toContain('exited 0')
  })

  it('nudges a model that stops talking, and calls it stalled after maxStalls', async () => {
    const h = harness([() => leg({ toolCalls: 0, output: 'Shall I continue?' })])
    const ledger = await runSuperSaiyan({ ...opts, maxStalls: 3 }, h.deps)
    expect(ledger.status).toBe('stalled')
    expect(ledger.legs).toBe(3)
    expect(h.messages[1]).toContain('stopped without calling goal_complete')
    expect(h.messages[2]).toContain('Change approach')
  })

  it('resets the stall count when a leg makes progress', async () => {
    const h = harness([
      () => leg({ toolCalls: 0, output: 'a' }),
      () => leg({ toolCalls: 0, output: 'b' }),
      () => leg({ toolCalls: 4, output: 'c' }),
      () => leg({ toolCalls: 0, output: 'd' }),
      () => leg({ toolCalls: 0, output: 'e' }),
      () => leg({ output: `done ${COMPLETE_SENTINEL}` }),
    ])
    const ledger = await runSuperSaiyan({ ...opts, maxStalls: 3 }, h.deps)
    expect(ledger.status).toBe('completed')
    expect(ledger.legs).toBe(6)
  })

  it('stops at the turn budget and sizes the last leg to what is left', async () => {
    const h = harness([() => leg({ turns: 25 })])
    const ledger = await runSuperSaiyan({ ...opts, maxTurns: 60, legTurns: 25 }, h.deps)
    expect(ledger.status).toBe('exhausted')
    expect(h.budgets).toEqual([25, 25, 10])
  })

  it('stops at the token budget', async () => {
    const h = harness([() => leg({ tokens: usage(500) })])
    const ledger = await runSuperSaiyan({ ...opts, tokenBudget: 2500 }, h.deps)
    expect(ledger.status).toBe('exhausted')
    expect(ledger.legs).toBe(3)
  })

  it('stops when the user aborts and when errors repeat', async () => {
    const aborted = harness([() => leg({ aborted: true })])
    expect((await runSuperSaiyan(opts, aborted.deps)).status).toBe('stopped')

    const failing = harness([() => leg({ error: 'ECONNREFUSED' })])
    const ledger = await runSuperSaiyan({ ...opts, maxErrors: 2 }, failing.deps)
    expect(ledger.status).toBe('failed')
    expect(ledger.outcome).toContain('ECONNREFUSED')
  })

  it('ends honestly when the model declares itself blocked', async () => {
    const h = harness([async (reg) => {
      await callTool(reg, 'goal_complete', { status: 'blocked', summary: 'needs STRIPE_KEY', evidence: 'env has none' })
      return leg()
    }])
    const ledger = await runSuperSaiyan(opts, h.deps)
    expect(ledger.status).toBe('blocked')
    expect(ledger.outcome).toBe('needs STRIPE_KEY')
  })

  it('compacts between legs and saves the ledger after every leg', async () => {
    let compactions = 0
    const h = harness([() => leg(), () => leg({ output: COMPLETE_SENTINEL })])
    await runSuperSaiyan(opts, { ...h.deps, compact: async () => { compactions++ } })
    expect(compactions).toBe(1)
    expect(h.saved.map(s => s.legs)).toEqual([0, 1, 2, 2])
    expect(h.saved.at(-1)!.status).toBe('completed')
  })

  it('resumes a ledger with its progress notes in the first prompt', async () => {
    const resume: SaiyanLedger = {
      id: 'ss-1', goal: 'ship v5', status: 'stopped', turns: 40, legs: 2,
      tokens: usage(100), progress: [{ at: 't', done: 'wrote the migration', next: 'run it' }],
      startedAt: 't', updatedAt: 't',
    }
    const h = harness([() => leg({ output: COMPLETE_SENTINEL })])
    const ledger = await runSuperSaiyan({ goal: '', cwd: '/nowhere' }, { ...h.deps, resume })
    expect(h.messages[0]).toContain('GOAL: ship v5')
    expect(h.messages[0]).toContain('wrote the migration')
    expect(h.messages[0]).not.toContain('Operating contract')
    expect(ledger.turns).toBe(45)
    expect(ledger.status).toBe('completed')
  })
})

describe('ledger persistence', () => {
  it('writes to .cmdr/saiyan and finds the latest unfinished run', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'saiyan-'))
    try {
      let n = 0
      const ledger = await runSuperSaiyan({ goal: 'g', cwd }, {
        runLeg: async () => leg({ aborted: true }),
        now: () => Date.UTC(2026, 0, 1) + (n++) * 1000,
      })
      expect(ledger.status).toBe('stopped')
      const loaded = await loadLedger(cwd, ledger.id)
      expect(loaded?.goal).toBe('g')
      expect((await latestResumable(cwd))?.id).toBe(ledger.id)
      expect(await loadLedger(cwd, '../../etc/passwd')).toBeNull()
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })
})

describe('prompts and args', () => {
  it('puts the verify command in the contract', () => {
    expect(kickoffPrompt('x', 'npm test')).toContain('`npm test` exits 0')
    expect(kickoffPrompt('x')).not.toContain('exits 0')
  })

  it('shows only the latest notes on continuation', () => {
    const progress = Array.from({ length: 15 }, (_, i) => ({ at: 't', done: `step ${i}` }))
    const p = continuationPrompt({
      id: 'a', goal: 'g', status: 'running', turns: 1, legs: 1, tokens: usage(), progress,
      startedAt: 't', updatedAt: 't',
    }, 200)
    expect(p).toContain('step 14')
    expect(p).not.toContain('step 4\n')
  })

  it('parses subcommands, flags and quoted values', () => {
    expect(parseSaiyanArgs('')).toMatchObject({ sub: 'help' })
    expect(parseSaiyanArgs('status')).toMatchObject({ sub: 'status' })
    expect(parseSaiyanArgs('resume ss-1')).toMatchObject({ sub: 'resume', id: 'ss-1' })
    expect(parseSaiyanArgs('fix the build --verify "npm run build && npm test" --max-turns 80')).toEqual({
      sub: 'run', goal: 'fix the build', verify: 'npm run build && npm test', maxTurns: 80,
      tokenBudget: undefined, legTurns: undefined,
    })
  })
})

describe('cmdr saiyan argv', () => {
  it('takes goal words up to the first flag, then the flags', async () => {
    const { parseArgs } = await import('../../src/cli/args.js')
    const a = parseArgs(['saiyan', 'fix', 'the', 'tests', '--verify', 'npm test', '--max-turns', '80', '--budget', '500000'])
    expect(a).toMatchObject({ saiyan: 'fix the tests', verify: 'npm test', maxTurns: 80, tokenBudget: 500000 })
    expect(a.prompt).toBeUndefined()
    expect(parseArgs(['saiyan']).saiyan).toBe('')
    expect(parseArgs(['saiyan', 'resume', 'ss-1']).saiyan).toBe('resume ss-1')
  })
})
