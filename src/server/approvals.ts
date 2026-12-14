/**
 * Remote approvals — the desktop card, and the decision it returns.
 *
 * The terminal asks in the terminal. When `cmdr serve` runs with
 * `--approvals remote`, a tool that needs approval is held here instead: the
 * request becomes an id, the stream announces it with its diff, and the POST
 * that answers it resolves the tool call. A request that is never answered is
 * denied when the process ends, never allowed by default.
 */

import type { ApprovalDecision, ToolRiskLevel } from '../core/types.js'

export type ApprovalChoice = 'allow' | 'deny' | 'always'

export interface ApprovalInput {
  tool: string
  input: Record<string, unknown>
  risk?: ToolRiskLevel
  /** The diff the card shows, when the tool edits a file. */
  diff?: string
  /** Why the tool would fail, when the preview found that. */
  problem?: string
}

export interface ApprovalRecord extends ApprovalInput {
  id: string
  createdAt: string
}

export interface ApprovalEvent {
  type: 'requested' | 'resolved'
  record: ApprovalRecord
  decision?: ApprovalChoice
}

interface Pending {
  record: ApprovalRecord
  resolve: (decision: ApprovalDecision) => void
}

export class ApprovalBroker {
  private readonly pending = new Map<string, Pending>()
  private readonly listeners = new Set<(event: ApprovalEvent) => void>()
  private nextId = 1

  constructor(
    private readonly describe: (input: ApprovalInput, cwd: string) => Promise<{ diff?: string; problem?: string }>,
    private readonly cwd: string,
  ) {}

  /** Hold a request; returns its id and the promise that resolves with the decision. */
  async request(input: ApprovalInput): Promise<{ id: string; decision: Promise<ApprovalDecision> }> {
    const preview = await this.describe(input, this.cwd).catch(() => ({}))
    const id = `approval-${this.nextId++}`
    const record: ApprovalRecord = {
      ...input,
      ...preview,
      id,
      createdAt: new Date().toISOString(),
    }

    const decision = new Promise<ApprovalDecision>((resolve) => {
      this.pending.set(id, { record, resolve })
    })
    this.emit({ type: 'requested', record })
    return { id, decision }
  }

  list(): ApprovalRecord[] {
    return Array.from(this.pending.values()).map(pending => pending.record)
  }

  get(id: string): ApprovalRecord | undefined {
    return this.pending.get(id)?.record
  }

  /** Answer a request; false when the id is unknown or already answered. */
  resolve(id: string, choice: ApprovalChoice): boolean {
    const pending = this.pending.get(id)
    if (!pending) return false
    this.pending.delete(id)
    const decision: ApprovalDecision = choice === 'always'
      ? 'allow-always'
      : choice === 'allow'
        ? 'allow'
        : 'deny'
    pending.resolve(decision)
    this.emit({ type: 'resolved', record: pending.record, decision: choice })
    return true
  }

  /** Deny everything still open; called on shutdown. */
  denyAll(): void {
    for (const [id, pending] of this.pending) {
      pending.resolve('deny')
      this.emit({ type: 'resolved', record: pending.record, decision: 'deny' })
      this.pending.delete(id)
    }
  }

  subscribe(listener: (event: ApprovalEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: ApprovalEvent): void {
    for (const listener of this.listeners) listener(event)
  }
}
