/**
 * `cmdr saiyan <goal>` — the super-saiyan run without the Ink UI.
 *
 * Built for cron, CI and ssh sessions: one line per tool call, the ledger
 * on disk after every leg, and an exit code a script can branch on
 * (0 completed, 2 blocked/stalled/exhausted/stopped, 1 failed).
 */

import type { Agent } from '../core/agent.js'
import type { RunResult } from '../core/agent-runner.js'
import type { LLMAdapter, ToolUseBlock, ToolResultBlock } from '../core/types.js'
import type { SessionManager } from '../session/session-manager.js'
import type { CostTracker } from '../session/cost-tracker.js'
import type { UndoManager } from '../session/undo-manager.js'
import type { ToolRegistry } from '../tools/registry.js'
import { getDefaultContextLength } from '../llm/model-registry.js'
import {
  runSuperSaiyan, parseSaiyanArgs, describeLedger, listLedgers, loadLedger, latestResumable,
  type LegResult, type SaiyanLedger, type SaiyanUpdate,
} from '../core/super-saiyan.js'
import { DIM, GREEN, RED, WHITE, YELLOW } from './theme.js'

export interface HeadlessSaiyanOptions {
  readonly raw: string
  readonly verify?: string
  readonly maxTurns?: number
  readonly tokenBudget?: number
  readonly legTurns?: number
  readonly cwd: string
  readonly agent: Agent
  readonly session: SessionManager
  readonly adapter: LLMAdapter
  readonly toolRegistry: ToolRegistry
  readonly model: string
  readonly costTracker: CostTracker
  readonly undoManager: UndoManager
  readonly verbose: boolean
  readonly outputFormat?: 'text' | 'json' | 'stream-json'
}

const AURA = (s: string) => YELLOW.bold(s)

export function exitCodeFor(ledger: SaiyanLedger): number {
  if (ledger.status === 'completed') return 0
  if (ledger.status === 'failed') return 1
  return 2
}

export async function runHeadlessSaiyan(o: HeadlessSaiyanOptions): Promise<number> {
  const sa = parseSaiyanArgs(o.raw)
  const json = o.outputFormat === 'json' || o.outputFormat === 'stream-json'
  const streamJson = o.outputFormat === 'stream-json'
  const say = (line: string) => { if (!json) console.log(line) }
  const emit = (obj: Record<string, unknown>) => {
    if (streamJson) console.log(JSON.stringify({ ...obj, timestamp: Date.now() }))
  }

  if (sa.sub === 'help') {
    console.log([
      '',
      `  ${AURA('⚡ cmdr saiyan')} ${DIM('— run a goal until it is done')}`,
      '',
      `  cmdr saiyan <goal> [--verify "cmd"] [--max-turns N] [--budget TOKENS] [--leg-turns N]`,
      `  cmdr saiyan resume [id]`,
      `  cmdr saiyan status`,
      '',
    ].join('\n'))
    return 0
  }

  if (sa.sub === 'status' || sa.sub === 'list') {
    const ledgers = await listLedgers(o.cwd)
    if (json) console.log(JSON.stringify(ledgers))
    else if (!ledgers.length) console.log(`  ${DIM('No super-saiyan runs in this directory yet.')}`)
    else for (const l of ledgers.slice(0, 20)) console.log(`  ${describeLedger(l)}`)
    return 0
  }

  let resume: SaiyanLedger | undefined
  if (sa.sub === 'resume') {
    const found = sa.id ? await loadLedger(o.cwd, sa.id) : await latestResumable(o.cwd)
    if (!found) {
      console.error(RED(sa.id ? `No run named ${sa.id}.` : 'No unfinished run to resume.'))
      return 1
    }
    resume = found
  }

  const goal = resume?.goal ?? sa.goal
  const verify = o.verify ?? sa.verify ?? resume?.verify
  say('')
  say(`  ${AURA('⚡ SUPER-SAIYAN')} ${WHITE(resume ? `resuming ${resume.id}` : 'powering up')}  ${DIM(o.model)}`)
  say(`  ${DIM('goal:')} ${WHITE(goal)}`)
  if (verify) say(`  ${DIM('verify:')} ${WHITE(verify)}`)
  say(`  ${DIM('headless: tool calls run without approval prompts, as with -p.')}`)
  say('')

  const agentCfg = o.agent.config as unknown as { maxTurns?: number }

  // Ctrl+C cuts the current leg short and the ledger stays resumable; a second one exits.
  const abort = new AbortController()
  const onSigint = () => {
    if (abort.signal.aborted) process.exit(130)
    abort.abort()
    say(`\n  ${YELLOW('⚡')} ${DIM('stopping after this step — Ctrl+C again to quit now')}`)
  }

  const runLeg = async (message: string, maxTurns: number): Promise<LegResult> => {
    agentCfg.maxTurns = maxTurns
    const before = o.agent.getState().tokenUsage
    let turns = 0
    let toolCalls = 0
    let output = ''
    let error: string | undefined
    let currentTool = ''

    try {
      for await (const event of o.agent.stream(message, undefined, abort.signal)) {
        switch (event.type) {
          case 'text':
            output += event.data as string
            break
          case 'tool_use': {
            const block = event.data as ToolUseBlock
            currentTool = block.name
            toolCalls++
            if (block.name === 'file_write' || block.name === 'file_edit') {
              const p = (block.input.path ?? block.input.file_path) as string | undefined
              if (p) await o.undoManager.recordBefore(p, block.name === 'file_write' ? 'write' : 'edit')
            }
            const summary = JSON.stringify(block.input).slice(0, 100)
            say(`  ${GREEN('⚡')} ${GREEN.bold(block.name)} ${DIM(summary)}`)
            emit({ type: 'tool_use', tool: block.name, input: block.input })
            break
          }
          case 'tool_result': {
            const block = event.data as ToolResultBlock
            if (block.is_error || o.verbose) {
              say(`    ${block.is_error ? RED('✗') : DIM('→')} ${DIM(block.content.slice(0, o.verbose ? 2000 : 200))}`)
            }
            emit({ type: 'tool_result', tool: currentTool, is_error: block.is_error, output: block.content.slice(0, 4000) })
            break
          }
          case 'done':
            turns += (event.data as RunResult).turns ?? 0
            break
          case 'error':
            error = (event.data as Error).message
            break
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }

    if (output.trim()) {
      say('')
      for (const line of output.trim().split('\n')) say(`  ${DIM('│')} ${line}`)
      say('')
    }
    emit({ type: 'text', data: output })

    const after = o.agent.getState().tokenUsage
    const tokens = {
      input_tokens: Math.max(0, after.input_tokens - before.input_tokens),
      output_tokens: Math.max(0, after.output_tokens - before.output_tokens),
    }
    o.costTracker.record(o.model, tokens.input_tokens, tokens.output_tokens, toolCalls)
    o.session.syncFromAgent(o.agent.getHistory())
    return { turns, toolCalls, tokens, output, error }
  }

  const compact = async () => {
    o.session.syncFromAgent(o.agent.getHistory())
    if (o.session.tokenCount <= getDefaultContextLength(o.model) * 0.5) return
    const stats = await o.session.compact(o.adapter, o.model)
    o.agent.replaceMessages(o.session.messages)
    say(`  ${DIM(`◇ compacted: ${stats.before} → ${stats.after} messages`)}`)
  }

  const onUpdate = (u: SaiyanUpdate) => {
    emit({ type: `saiyan:${u.kind}`, ...u })
    if (u.kind === 'leg') say(`  ${AURA('⚡')} ${DIM(`leg ${u.leg} · ${u.turnsUsed}/${u.maxTurns} turns · ${u.tokens} tok`)}`)
    else if (u.kind === 'nudge') say(`  ${YELLOW('↻')} ${DIM(u.reason)}`)
    else if (u.kind === 'verify') say(`  ${u.ok ? GREEN('✓') : RED('✗')} ${DIM(`verify \`${u.command}\` ${u.ok ? 'passed' : 'failed'}`)}`)
  }

  process.on('SIGINT', onSigint)
  const savedMaxTurns = agentCfg.maxTurns

  let ledger: SaiyanLedger
  try {
    ledger = await runSuperSaiyan({
      goal,
      cwd: o.cwd,
      verify,
      maxTurns: o.maxTurns ?? sa.maxTurns,
      tokenBudget: o.tokenBudget ?? sa.tokenBudget,
      legTurns: o.legTurns ?? sa.legTurns,
    }, {
      resume,
      registry: o.toolRegistry,
      agentConfig: o.agent.config,
      runLeg: async (message, maxTurns) => {
        const result = await runLeg(message, maxTurns)
        return abort.signal.aborted ? { ...result, aborted: true } : result
      },
      compact,
      onUpdate,
    })
  } finally {
    process.off('SIGINT', onSigint)
    agentCfg.maxTurns = savedMaxTurns
  }

  if (o.outputFormat === 'json') {
    console.log(JSON.stringify(ledger))
  } else if (!json) {
    const color = ledger.status === 'completed' ? GREEN : ledger.status === 'stopped' ? YELLOW : RED
    const total = ledger.tokens.input_tokens + ledger.tokens.output_tokens
    console.log(`  ${AURA('⚡')} ${color.bold(ledger.status.toUpperCase())} ${DIM(`· ${ledger.turns} turns · ${ledger.legs} legs · ${total} tok · ${ledger.id}`)}`)
    if (ledger.outcome) console.log(`  ${WHITE(ledger.outcome)}`)
    if (ledger.status !== 'completed' && ledger.status !== 'blocked') {
      console.log(`  ${DIM(`cmdr saiyan resume ${ledger.id} picks it up again.`)}`)
    }
    console.log('')
  }
  return exitCodeFor(ledger)
}
