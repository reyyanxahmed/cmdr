/**
 * Approval policy — what runs without asking, and what a password must look like
 * when it is passed through.
 *
 * cmdr has three modes (normal, yolo, strict) and rule lists. What it lacked was
 * the middle ground an operator actually wants: "these commands are fine, run
 * them; anything else ask". That is a pattern list, matched on the command
 * *segments*, not the whole line, so `npm test && rm -rf /` cannot ride in on an
 * allowlist hit.
 *
 * Sudo handling: a password that is piped to sudo is registered here and masked
 * afterwards, in tool results and logs, by exact value. Masking needs four
 * characters of entropy; a shorter password is still usable, just not masked.
 */

export interface CommandRule {
  /** Glob-ish pattern: `*` matches within a segment, `**` is not special. */
  pattern: string
  decision: 'allow' | 'deny' | 'ask'
  /** Why the rule exists, shown in `/permissions` so a stale rule is visible. */
  reason?: string
}

export interface PolicyVerdict {
  decision: 'allow' | 'deny' | 'ask' | 'none'
  /** The rule that decided it, or the segment that was unmatched. */
  matched?: CommandRule
  segment?: string
}

const MIN_MASK_LENGTH = 4

/** Split a command line into the parts that will each actually run. */
export function splitCommandSegments(command: string): string[] {
  const segments: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false

  for (const char of command) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === '\\') {
      current += char
      escaped = true
      continue
    }
    if (quote) {
      current += char
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") {
      current += char
      quote = char
      continue
    }
    if (char === ';' || char === '&' || char === '|' || char === '\n') {
      if (current.trim()) segments.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) segments.push(current.trim())

  // Strip a leading subshell wrapper: `(cd x && y)` leaves `(cd x` and `y)`.
  return segments.map(segment => segment.replace(/^\(+/, '').replace(/\)+$/, '').trim()).filter(Boolean)
}

/** Convert a pattern to a regex: `*` is any run of characters. */
export function patternToRegex(pattern: string): RegExp {
  const escaped = pattern
    .split('*')
    .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${escaped}$`)
}

/** Match one segment against the rule list; last matching rule wins. */
export function matchSegment(segment: string, rules: readonly CommandRule[]): PolicyVerdict {
  for (let index = rules.length - 1; index >= 0; index--) {
    const rule = rules[index]
    if (patternToRegex(rule.pattern).test(segment)) {
      return { decision: rule.decision, matched: rule }
    }
  }
  return { decision: 'none', segment }
}

/**
 * Decide a whole command line. Every segment must be allowed for the verdict to
 * be allow: one unmatched segment makes the whole line fall through to ask.
 */
export function evaluateCommand(command: string, rules: readonly CommandRule[]): PolicyVerdict {
  const segments = splitCommandSegments(command)
  if (segments.length === 0) return { decision: 'none' }

  let sawAsk = false
  for (const segment of segments) {
    const verdict = matchSegment(segment, rules)
    if (verdict.decision === 'deny') return { decision: 'deny', matched: verdict.matched, segment }
    if (verdict.decision === 'none') return { decision: 'none', segment }
    if (verdict.decision === 'ask') sawAsk = true
  }

  return sawAsk ? { decision: 'ask' } : { decision: 'allow' }
}

/** The rules an operator gets without writing any. Read-only commands only. */
export const DEFAULT_ALLOW: readonly CommandRule[] = [
  { pattern: 'ls*', decision: 'allow', reason: 'listing files is read-only' },
  { pattern: 'cat *', decision: 'allow', reason: 'reading a file is read-only' },
  { pattern: 'head *', decision: 'allow' },
  { pattern: 'tail *', decision: 'allow' },
  { pattern: 'wc *', decision: 'allow' },
  { pattern: 'pwd', decision: 'allow' },
  { pattern: 'echo *', decision: 'allow' },
  { pattern: 'which *', decision: 'allow' },
  { pattern: 'git status*', decision: 'allow' },
  { pattern: 'git diff*', decision: 'allow' },
  { pattern: 'git log*', decision: 'allow' },
  { pattern: 'git show*', decision: 'allow' },
  { pattern: 'git branch', decision: 'allow' },
  { pattern: 'node --version', decision: 'allow' },
  { pattern: 'npm --version', decision: 'allow' },
  { pattern: 'rg *', decision: 'allow' },
]

/** Commands that are never auto-approved, whatever the allowlist says. */
export const DEFAULT_DENY: readonly CommandRule[] = [
  { pattern: 'rm -rf /*', decision: 'deny', reason: 'destructive' },
  { pattern: 'mkfs*', decision: 'deny', reason: 'formats a filesystem' },
  { pattern: 'dd *of=/dev/*', decision: 'deny', reason: 'writes to a device' },
  { pattern: 'git push --force*', decision: 'deny', reason: 'rewrites remote history' },
  { pattern: 'chmod -R 777 *', decision: 'deny', reason: 'opens permissions recursively' },
]

/** Merge config lists into the built-in ones; operator rules win, being later. */
export function buildRules(config: { allow?: string[]; deny?: string[]; ask?: string[] }): CommandRule[] {
  const rules: CommandRule[] = [...DEFAULT_ALLOW, ...DEFAULT_DENY]
  for (const pattern of config.allow ?? []) rules.push({ pattern, decision: 'allow' })
  for (const pattern of config.deny ?? []) rules.push({ pattern, decision: 'deny' })
  for (const pattern of config.ask ?? []) rules.push({ pattern, decision: 'ask' })
  return rules
}

/**
 * Masks a secret by exact value in text that leaves the process: tool results,
 * transcripts, logs.
 */
export class SecretMasker {
  private secrets: string[] = []

  /** Register a value to mask. Returns false when it is too short to mask safely. */
  add(secret: string): boolean {
    const trimmed = secret.trim()
    if (trimmed.length < MIN_MASK_LENGTH) return false
    if (!this.secrets.includes(trimmed)) this.secrets.push(trimmed)
    // Longest first, so a secret that contains another is masked whole.
    this.secrets.sort((a, b) => b.length - a.length)
    return true
  }

  clear(): void {
    this.secrets = []
  }

  get size(): number {
    return this.secrets.length
  }

  mask(text: string): string {
    let result = text
    for (const secret of this.secrets) {
      result = result.split(secret).join('[redacted]')
    }
    return result
  }
}

/** One masker per process: sudo prompts and tool output both go through it. */
export const secretMasker = new SecretMasker()

/** The sudo password, if the operator put one in the environment. */
export function sudoPassword(): string | undefined {
  const value = process.env.SUDO_PASSWORD?.trim()
  return value ? value : undefined
}
