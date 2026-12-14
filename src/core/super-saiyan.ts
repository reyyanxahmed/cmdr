/**
 * Super-Saiyan mode — a goal run that does not stop at the turn cap.
 *
 * A normal prompt ends when the model stops calling tools or hits maxTurns.
 * Super-Saiyan replaces that with a contract:
 *
 *   - the run ends when the model calls `goal_complete` (and, if a verify
 *     command was given, that command exits 0), or declares itself blocked;
 *   - otherwise it keeps going in legs of `legTurns`, compacting between legs
 *     and re-anchoring the goal and a progress ledger each time;
 *   - it stops early only on a budget (turns, tokens, wall clock), a stall
 *     (legs that do nothing), repeated errors, or the user's abort.
 *
 * The ledger is written to `<cwd>/.cmdr/saiyan/<id>.json` after every leg, so
 * a crashed or interrupted run resumes where it was with `resume`.
 *
 * The controller is UI-agnostic: the caller supplies `runLeg`, which runs one
 * prompt through the agent (rendering it however the caller renders turns).
 */

import { z } from 'zod'
import { mkdir, readFile, readdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { exec } from 'child_process'
import { randomBytes } from 'crypto'
import { defineTool, type ToolRegistry } from '../tools/registry.js'
import type { AgentConfig, TokenUsage } from './types.js'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SaiyanStatus =
  | 'running'
  | 'completed'   // goal_complete accepted (and verify passed, if set)
  | 'blocked'     // the model declared it cannot finish, with a reason
  | 'exhausted'   // a turn, token or time budget ran out
  | 'stalled'     // legs stopped making progress
  | 'failed'      // repeated errors
  | 'stopped'     // the user aborted

export interface SaiyanOptions {
  readonly goal: string
  readonly cwd: string
  /** Total turns across all legs. Default 200. */
  readonly maxTurns?: number
  /** Turns per leg before the controller compacts and re-anchors. Default 25. */
  readonly legTurns?: number
  /** Total input+output tokens. Unlimited when omitted. */
  readonly tokenBudget?: number
  /** Wall-clock limit in ms. Unlimited when omitted. */
  readonly maxDurationMs?: number
  /** Shell command that must exit 0 before a completion claim is accepted. */
  readonly verify?: string
  /** Consecutive legs without a tool call before the run is called stalled. Default 3. */
  readonly maxStalls?: number
  /** Consecutive leg errors before the run is called failed. Default 3. */
  readonly maxErrors?: number
}

export interface ProgressNote {
  readonly at: string
  readonly done: string
  readonly next?: string
}

export interface SaiyanLedger {
  readonly id: string
  goal: string
  status: SaiyanStatus
  verify?: string
  turns: number
  legs: number
  tokens: TokenUsage
  progress: ProgressNote[]
  startedAt: string
  updatedAt: string
  /** The model's closing summary, or the reason the run stopped. */
  outcome?: string
  evidence?: string
}

/** What one leg did, as the caller observed it. */
export interface LegResult {
  readonly turns: number
  readonly toolCalls: number
  readonly tokens: TokenUsage
  readonly output: string
  readonly error?: string
  readonly aborted?: boolean
}

export type SaiyanUpdate =
  | { kind: 'leg'; leg: number; turnsUsed: number; maxTurns: number; tokens: number }
  | { kind: 'nudge'; reason: string }
  | { kind: 'verify'; ok: boolean; command: string; output: string }
  | { kind: 'compacted' }
  | { kind: 'finished'; ledger: SaiyanLedger }

export interface VerifyResult {
  readonly ok: boolean
  readonly output: string
}

export interface SaiyanDeps {
  /** Run one prompt through the agent, with at most `maxTurns` turns. */
  readonly runLeg: (message: string, maxTurns: number) => Promise<LegResult>
  /** Shrink the agent's history between legs. Optional. */
  readonly compact?: () => Promise<void>
  /** Run the verify command. Defaults to a shell exec in cwd. */
  readonly runVerify?: (command: string, cwd: string) => Promise<VerifyResult>
  readonly onUpdate?: (update: SaiyanUpdate) => void
  /** Where the goal tools are registered for the run. */
  readonly registry?: ToolRegistry
  /** The agent config whose tool allow-list gets the goal tools for the run. */
  readonly agentConfig?: AgentConfig
  /** Ledger to continue instead of starting a new one. */
  readonly resume?: SaiyanLedger
  /** Persist the ledger. Defaults to writing under cwd/.cmdr/saiyan. */
  readonly save?: (ledger: SaiyanLedger) => Promise<void>
  readonly now?: () => number
}

export const SAIYAN_DEFAULTS = {
  maxTurns: 200,
  legTurns: 25,
  maxStalls: 3,
  maxErrors: 3,
} as const

const MAX_PROGRESS_NOTES = 40
const NOTES_IN_PROMPT = 10
const VERIFY_OUTPUT_LIMIT = 4000

/** Text fallback for models that cannot call tools reliably. */
export const COMPLETE_SENTINEL = '[[GOAL_COMPLETE]]'
export const BLOCKED_SENTINEL = '[[GOAL_BLOCKED]]'

// ---------------------------------------------------------------------------
// Goal board + tools
// ---------------------------------------------------------------------------

export interface GoalClaim {
  readonly status: 'done' | 'blocked'
  readonly summary: string
  readonly evidence: string
}

/** Shared between the goal tools and the controller for one run. */
export class GoalBoard {
  claim: GoalClaim | null = null
  readonly notes: ProgressNote[] = []
  constructor(private readonly now: () => number = Date.now) {}

  note(done: string, next?: string): void {
    this.notes.push({ at: new Date(this.now()).toISOString(), done, next })
  }
}

export const GOAL_TOOL_NAMES = ['goal_progress', 'goal_complete'] as const

export function createGoalTools(board: GoalBoard) {
  const progress = defineTool({
    name: 'goal_progress',
    description:
      'Record progress on the super-saiyan goal. Call after each meaningful step. ' +
      'These notes survive context compaction and restarts, so write what a ' +
      'fresh reader would need: what is done, and what comes next.',
    inputSchema: z.object({
      done: z.string().describe('What was just accomplished, concretely.'),
      next: z.string().optional().describe('The next step you intend to take.'),
    }),
    execute: async (input) => {
      board.note(input.done, input.next)
      return { data: 'Progress recorded.' }
    },
  })

  const complete = defineTool({
    name: 'goal_complete',
    description:
      'End the super-saiyan run. Call with status "done" only when the goal is ' +
      'achieved and you have verified it (ran the tests, the build, or the ' +
      'program). Call with status "blocked" only when finishing is impossible ' +
      'without something you cannot get (credentials, a decision only the user ' +
      'can make). A completion claim may be checked by a verify command and ' +
      'rejected if it fails.',
    inputSchema: z.object({
      status: z.enum(['done', 'blocked']),
      summary: z.string().describe('What was achieved, or exactly what blocks you.'),
      evidence: z.string().describe('Commands you ran and what they showed.'),
    }),
    execute: async (input) => {
      board.claim = { status: input.status, summary: input.summary, evidence: input.evidence }
      return {
        data: input.status === 'done'
          ? 'Completion claim recorded. Stop calling tools; the run is being checked.'
          : 'Blocked status recorded. Stop calling tools.',
      }
    },
  })

  return [progress, complete]
}

/**
 * Register the goal tools for one run and add them to the agent's allow-list.
 * Returns the function that takes them away again.
 */
export function armGoalTools(
  board: GoalBoard,
  registry?: ToolRegistry,
  agentConfig?: AgentConfig,
): () => void {
  if (!registry) return () => {}
  const tools = createGoalTools(board)
  for (const tool of tools) {
    registry.unregister(tool.name)
    registry.register(tool)
  }
  const cfg = agentConfig as { tools?: string[] } | undefined
  const before = cfg?.tools ? [...cfg.tools] : undefined
  if (cfg?.tools) {
    cfg.tools = [...cfg.tools.filter(n => !GOAL_TOOL_NAMES.includes(n as never)), ...GOAL_TOOL_NAMES]
  }
  return () => {
    for (const tool of tools) registry.unregister(tool.name)
    if (cfg && before) cfg.tools = before
  }
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export function kickoffPrompt(goal: string, verify?: string): string {
  return [
    'SUPER-SAIYAN MODE — autonomous goal run.',
    '',
    `GOAL: ${goal}`,
    '',
    'Operating contract:',
    '- Work until the goal is achieved. The user is away: do not stop to ask for',
    '  confirmation. Where something is ambiguous, pick the most reasonable reading,',
    '  record the assumption with goal_progress, and keep going.',
    '- Start with a short plan, then act. Prefer doing over describing.',
    '- After each meaningful step, call goal_progress(done, next). Those notes are',
    '  your memory: the conversation will be compacted during the run.',
    '- Verify your own work: run the tests, the build, or the program itself.',
    '  If something fails, fix it rather than reporting it.',
    '- When the goal is achieved and verified, call goal_complete with status "done",',
    '  a summary, and the evidence (commands run and what they showed).',
    verify
      ? `- The run is accepted only if \`${verify}\` exits 0. Run it yourself first.`
      : '',
    '- If finishing is truly impossible without something you cannot obtain, call',
    '  goal_complete with status "blocked" and say exactly what is missing.',
    `- If you cannot call tools, end your message with ${COMPLETE_SENTINEL} or ${BLOCKED_SENTINEL}.`,
  ].filter(line => line !== '').join('\n')
}

export function continuationPrompt(ledger: SaiyanLedger, maxTurns: number, reason?: string): string {
  const notes = ledger.progress.slice(-NOTES_IN_PROMPT)
  const lines = [
    `SUPER-SAIYAN MODE — continuing (leg ${ledger.legs + 1}, ${ledger.turns}/${maxTurns} turns used).`,
    '',
    `GOAL: ${ledger.goal}`,
  ]
  if (notes.length) {
    lines.push('', 'Progress so far (your own notes):')
    for (const n of notes) {
      lines.push(`- ${n.done}${n.next ? `  → next: ${n.next}` : ''}`)
    }
  }
  if (reason) lines.push('', reason)
  lines.push(
    '',
    'Continue from where you are. Check the current state of the files rather than',
    'assuming it. Call goal_complete only when the goal is achieved and verified.',
  )
  if (ledger.verify) lines.push(`The run is accepted only if \`${ledger.verify}\` exits 0.`)
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Ledger persistence
// ---------------------------------------------------------------------------

export function ledgerDir(cwd: string): string {
  return join(cwd, '.cmdr', 'saiyan')
}

export async function saveLedger(cwd: string, ledger: SaiyanLedger): Promise<void> {
  const dir = ledgerDir(cwd)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${ledger.id}.json`), JSON.stringify(ledger, null, 2) + '\n', 'utf-8')
}

export async function loadLedger(cwd: string, id: string): Promise<SaiyanLedger | null> {
  if (!/^[a-z0-9-]+$/i.test(id)) return null
  try {
    return JSON.parse(await readFile(join(ledgerDir(cwd), `${id}.json`), 'utf-8')) as SaiyanLedger
  } catch {
    return null
  }
}

/** Ledgers for this directory, most recently updated first. */
export async function listLedgers(cwd: string): Promise<SaiyanLedger[]> {
  let names: string[]
  try {
    names = await readdir(ledgerDir(cwd))
  } catch {
    return []
  }
  const ledgers: SaiyanLedger[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const ledger = await loadLedger(cwd, name.slice(0, -5))
    if (ledger) ledgers.push(ledger)
  }
  return ledgers.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The most recent ledger that did not finish cleanly, for `resume` with no id. */
export async function latestResumable(cwd: string): Promise<SaiyanLedger | null> {
  const ledgers = await listLedgers(cwd)
  return ledgers.find(l => l.status !== 'completed' && l.status !== 'blocked') ?? null
}

// ---------------------------------------------------------------------------
// Verify
// ---------------------------------------------------------------------------

export function defaultRunVerify(command: string, cwd: string): Promise<VerifyResult> {
  return new Promise((resolve) => {
    exec(command, { cwd, timeout: 10 * 60 * 1000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const output = `${stdout ?? ''}${stderr ? `\n${stderr}` : ''}`.trim()
      resolve({ ok: !err, output })
    })
  })
}

function tail(text: string, limit: number): string {
  return text.length <= limit ? text : `…${text.slice(-limit)}`
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

function newId(now: number): string {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
  return `ss-${stamp}-${randomBytes(2).toString('hex')}`
}

function claimFromText(output: string): GoalClaim | null {
  if (output.includes(COMPLETE_SENTINEL)) {
    return { status: 'done', summary: output.replace(COMPLETE_SENTINEL, '').trim(), evidence: '(claimed in text)' }
  }
  if (output.includes(BLOCKED_SENTINEL)) {
    return { status: 'blocked', summary: output.replace(BLOCKED_SENTINEL, '').trim(), evidence: '(claimed in text)' }
  }
  return null
}

/** Run a goal to completion (or to a budget, a stall, an error streak, or an abort). */
export async function runSuperSaiyan(options: SaiyanOptions, deps: SaiyanDeps): Promise<SaiyanLedger> {
  const now = deps.now ?? Date.now
  const maxTurns = options.maxTurns ?? SAIYAN_DEFAULTS.maxTurns
  const legTurns = Math.max(1, options.legTurns ?? SAIYAN_DEFAULTS.legTurns)
  const maxStalls = options.maxStalls ?? SAIYAN_DEFAULTS.maxStalls
  const maxErrors = options.maxErrors ?? SAIYAN_DEFAULTS.maxErrors
  const save = deps.save ?? ((l: SaiyanLedger) => saveLedger(options.cwd, l))
  const runVerify = deps.runVerify ?? defaultRunVerify
  const startedMs = now()

  const ledger: SaiyanLedger = deps.resume
    ? { ...deps.resume, status: 'running', outcome: undefined, evidence: undefined }
    : {
        id: newId(startedMs),
        goal: options.goal,
        status: 'running',
        verify: options.verify,
        turns: 0,
        legs: 0,
        tokens: { input_tokens: 0, output_tokens: 0 },
        progress: [],
        startedAt: new Date(startedMs).toISOString(),
        updatedAt: new Date(startedMs).toISOString(),
      }
  if (options.verify) ledger.verify = options.verify

  const board = new GoalBoard(now)
  const disarm = armGoalTools(board, deps.registry, deps.agentConfig)

  const finish = async (status: SaiyanStatus, outcome: string, evidence?: string) => {
    ledger.status = status
    ledger.outcome = outcome
    if (evidence) ledger.evidence = evidence
    ledger.updatedAt = new Date(now()).toISOString()
    await save(ledger).catch(() => {})
    deps.onUpdate?.({ kind: 'finished', ledger })
    return ledger
  }

  let reason: string | undefined
  let stalls = 0
  let errors = 0
  let lastOutput: string | null = null
  const resumed = !!deps.resume

  try {
    await save(ledger).catch(() => {})

    while (true) {
      if (ledger.turns >= maxTurns) {
        return await finish('exhausted', `Turn budget spent (${ledger.turns}/${maxTurns}).`)
      }
      const spent = ledger.tokens.input_tokens + ledger.tokens.output_tokens
      if (options.tokenBudget && spent >= options.tokenBudget) {
        return await finish('exhausted', `Token budget spent (${spent}/${options.tokenBudget}).`)
      }
      if (options.maxDurationMs && now() - startedMs >= options.maxDurationMs) {
        return await finish('exhausted', `Time budget spent (${Math.round((now() - startedMs) / 1000)}s).`)
      }

      const budget = Math.min(legTurns, maxTurns - ledger.turns)
      const message = ledger.legs === 0 && !resumed
        ? kickoffPrompt(ledger.goal, ledger.verify)
        : continuationPrompt(ledger, maxTurns, reason)
      reason = undefined

      deps.onUpdate?.({
        kind: 'leg', leg: ledger.legs + 1, turnsUsed: ledger.turns, maxTurns, tokens: spent,
      })

      const leg = await deps.runLeg(message, budget)

      // A leg that ran zero turns still counts one, so the loop always moves.
      ledger.turns += Math.max(1, leg.turns)
      ledger.legs += 1
      ledger.tokens = {
        input_tokens: ledger.tokens.input_tokens + leg.tokens.input_tokens,
        output_tokens: ledger.tokens.output_tokens + leg.tokens.output_tokens,
      }
      for (const n of board.notes.splice(0)) ledger.progress.push(n)
      if (ledger.progress.length > MAX_PROGRESS_NOTES) {
        ledger.progress.splice(0, ledger.progress.length - MAX_PROGRESS_NOTES)
      }
      ledger.updatedAt = new Date(now()).toISOString()
      await save(ledger).catch(() => {})

      if (leg.aborted) {
        return await finish('stopped', 'Stopped by the user. Resume with /saiyan resume.')
      }

      if (leg.error) {
        errors++
        if (errors >= maxErrors) {
          return await finish('failed', `${errors} legs in a row failed. Last error: ${leg.error}`)
        }
        reason = `The last leg ended with an error: ${leg.error}. Recover and continue.`
        deps.onUpdate?.({ kind: 'nudge', reason })
        continue
      }
      errors = 0

      const claim = board.claim ?? claimFromText(leg.output)
      board.claim = null

      if (claim?.status === 'blocked') {
        return await finish('blocked', claim.summary, claim.evidence)
      }

      if (claim?.status === 'done') {
        if (!ledger.verify) {
          return await finish('completed', claim.summary, claim.evidence)
        }
        const result = await runVerify(ledger.verify, options.cwd)
        const output = tail(result.output, VERIFY_OUTPUT_LIMIT)
        deps.onUpdate?.({ kind: 'verify', ok: result.ok, command: ledger.verify, output })
        if (result.ok) {
          return await finish('completed', claim.summary, `${claim.evidence}\n\nverify: \`${ledger.verify}\` exited 0`)
        }
        reason = [
          `Your completion claim was REJECTED: \`${ledger.verify}\` failed.`,
          'Output (tail):',
          '```',
          output || '(no output)',
          '```',
          'Fix the cause, then run it yourself before claiming completion again.',
        ].join('\n')
        deps.onUpdate?.({ kind: 'nudge', reason: `verify failed: ${ledger.verify}` })
        stalls = 0
        lastOutput = null
      } else {
        // No claim. A leg without a tool call, or one that repeats itself, is a stall.
        const repeated = lastOutput !== null && leg.output.trim() !== '' && leg.output.trim() === lastOutput
        lastOutput = leg.output.trim()
        if (leg.toolCalls === 0 || repeated) {
          stalls++
          if (stalls >= maxStalls) {
            return await finish('stalled', `No progress for ${stalls} legs. Last output: ${tail(leg.output, 500)}`)
          }
          reason = stalls === 1
            ? 'You stopped without calling goal_complete. The user is away, so nobody will answer a question. ' +
              'If the goal is done, verify it and call goal_complete. Otherwise take the next concrete step now.'
            : 'You are not making progress. Change approach: re-read the goal, inspect the actual state ' +
              'with tools, and try a different strategy than the one that stalled.'
          deps.onUpdate?.({ kind: 'nudge', reason: stalls === 1 ? 'stopped without completing' : 'stalled — changing approach' })
        } else {
          stalls = 0
        }
      }

      if (deps.compact) {
        try {
          await deps.compact()
          deps.onUpdate?.({ kind: 'compacted' })
        } catch {
          // Compaction is best effort; the next leg re-anchors the goal anyway.
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return await finish('failed', `Controller error: ${msg}`)
  } finally {
    disarm()
  }
}

/** One line for status displays. */
export function describeLedger(l: SaiyanLedger): string {
  const tokens = l.tokens.input_tokens + l.tokens.output_tokens
  return `${l.id}  ${l.status.padEnd(9)}  ${l.turns} turns · ${l.legs} legs · ${tokens} tok  ${l.goal.slice(0, 60)}`
}

/** Parse `/saiyan` arguments: flags first or anywhere, the rest is the goal. */
export interface SaiyanArgs {
  readonly sub: 'run' | 'resume' | 'status' | 'list' | 'help'
  readonly goal: string
  readonly id?: string
  readonly verify?: string
  readonly maxTurns?: number
  readonly tokenBudget?: number
  readonly legTurns?: number
}

export function parseSaiyanArgs(raw: string): SaiyanArgs {
  const tokens = raw.match(/"[^"]*"|'[^']*'|\S+/g) ?? []
  const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, '$2')
  let verify: string | undefined
  let maxTurns: number | undefined
  let tokenBudget: number | undefined
  let legTurns: number | undefined
  const rest: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const next = () => (i + 1 < tokens.length ? unquote(tokens[++i]) : '')
    if (t === '--verify') verify = next()
    else if (t === '--max-turns') maxTurns = parseInt(next(), 10) || undefined
    else if (t === '--budget' || t === '--token-budget') tokenBudget = parseInt(next(), 10) || undefined
    else if (t === '--leg-turns') legTurns = parseInt(next(), 10) || undefined
    else rest.push(t)
  }
  const first = rest[0]?.toLowerCase()
  if (!first || first === 'help') return { sub: 'help', goal: '' }
  if (first === 'status' || first === 'list') return { sub: first, goal: '' }
  if (first === 'resume') {
    return { sub: 'resume', goal: '', id: rest[1] ? unquote(rest[1]) : undefined, verify, maxTurns, tokenBudget, legTurns }
  }
  return { sub: 'run', goal: rest.map(unquote).join(' '), verify, maxTurns, tokenBudget, legTurns }
}
