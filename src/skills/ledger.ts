/**
 * Skill ledger — which skill, from where, used how often.
 *
 * A skill can be bundled, project-local or user-local. The ledger records the
 * source, a hash of the file and the last time it ran, so injection can prefer
 * what this operator actually uses, and a changed skill is visible rather than
 * silently trusted. The ledger is one JSON file; a write is a read-merge-write.
 */

import { createHash } from 'crypto'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join } from 'path'

export type SkillSource = 'bundled' | 'project' | 'user'

export interface SkillUsage {
  id: string
  source: SkillSource
  path: string
  sha256: string
  uses: number
  lastUsed: string
}

export interface LedgerEntryInput {
  id: string
  source: SkillSource
  path: string
  /** The skill's text; when absent the path is hashed instead. */
  content?: string
}

export function ledgerPath(home = homedir()): string {
  return join(home, '.cmdr', 'skills-ledger.json')
}

export function hashSkill(input: { content?: string; path: string }): string {
  return createHash('sha256').update(input.content ?? input.path).digest('hex')
}

export class SkillLedger {
  constructor(private readonly home = homedir()) {}

  get path(): string {
    return ledgerPath(this.home)
  }

  private async read(): Promise<Record<string, SkillUsage>> {
    try {
      const raw = await readFile(this.path, 'utf-8')
      const parsed = JSON.parse(raw) as Record<string, SkillUsage>
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  private async write(entries: Record<string, SkillUsage>): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    await writeFile(this.path, `${JSON.stringify(entries, null, 2)}\n`, 'utf-8')
  }

  async entries(): Promise<SkillUsage[]> {
    return Object.values(await this.read()).sort((a, b) => b.uses - a.uses || b.lastUsed.localeCompare(a.lastUsed))
  }

  /** Record one use; a changed hash is reported as `changed: true`. */
  async record(input: LedgerEntryInput): Promise<{ entry: SkillUsage; changed: boolean }> {
    const entries = await this.read()
    const sha256 = hashSkill(input)
    const previous = entries[input.id]
    const changed = previous !== undefined && previous.sha256 !== sha256

    const entry: SkillUsage = {
      id: input.id,
      source: input.source,
      path: input.path,
      sha256,
      uses: (previous?.uses ?? 0) + 1,
      lastUsed: new Date().toISOString(),
    }
    entries[input.id] = entry
    await this.write(entries)
    return { entry, changed }
  }

  /** Rank the given ids by use count, then by recency; unknown ids go last. */
  async rank(ids: readonly string[]): Promise<string[]> {
    const entries = await this.read()
    return [...ids].sort((a, b) => {
      const left = entries[a]
      const right = entries[b]
      if (!left && !right) return 0
      if (!left) return 1
      if (!right) return -1
      if (left.uses !== right.uses) return right.uses - left.uses
      return right.lastUsed.localeCompare(left.lastUsed)
    })
  }
}
