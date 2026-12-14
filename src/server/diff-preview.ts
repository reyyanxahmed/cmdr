/**
 * Diff preview — what a write tool would change, before it changes it.
 *
 * The desktop approval card shows a diff, not a promise: for file_write the
 * current file is read and compared line by line; for file_edit and patch the
 * replacement is applied in memory when it would apply, and the reason is shown
 * when it would not. Nothing is written here.
 */

import { readFile } from 'fs/promises'
import { isAbsolute, relative, resolve } from 'path'

const MAX_LINES = 600

/** Longest-common-subsequence line diff, capped so a huge file cannot stall a review. */
export function simpleDiff(before: string, after: string, context = 3): string {
  const a = before.length === 0 ? [] : before.replace(/\n$/, '').split('\n')
  const b = after.length === 0 ? [] : after.replace(/\n$/, '').split('\n')

  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    return `(too large to diff: ${a.length} → ${b.length} lines)`
  }

  // LCS table
  const lengths: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j]
        ? lengths[i + 1][j + 1] + 1
        : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }

  type Op = { kind: ' ' | '-' | '+'; line: string; aIndex: number; bIndex: number }
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', line: a[i], aIndex: i, bIndex: j })
      i++
      j++
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      ops.push({ kind: '-', line: a[i], aIndex: i, bIndex: j })
      i++
    } else {
      ops.push({ kind: '+', line: b[j], aIndex: i, bIndex: j })
      j++
    }
  }
  while (i < a.length) ops.push({ kind: '-', line: a[i++], aIndex: i, bIndex: j })
  while (j < b.length) ops.push({ kind: '+', line: b[j++], aIndex: i, bIndex: j })

  // Keep only changed lines plus context.
  const keep = new Set<number>()
  ops.forEach((op, index) => {
    if (op.kind === ' ') return
    for (let k = Math.max(0, index - context); k <= Math.min(ops.length - 1, index + context); k++) keep.add(k)
  })

  const output: string[] = []
  let lastKept = -2
  ops.forEach((op, index) => {
    if (!keep.has(index)) return
    if (index !== lastKept + 1) output.push('@@')
    output.push(`${op.kind}${op.line}`)
    lastKept = index
  })

  return output.join('\n')
}

export interface DiffPreview {
  path: string
  diff: string
  /** Why the change would not apply, when that is the case. */
  problem?: string
}

/**
 * Build a preview for a tool call. Returns undefined for tools that do not
 * change a file, or when the input does not name one.
 */
export async function diffPreview(
  tool: string,
  input: Record<string, unknown>,
  cwd: string,
): Promise<DiffPreview | undefined> {
  const rawPath = typeof input.path === 'string' ? input.path : undefined
  if (!rawPath) return undefined
  const path = isAbsolute(rawPath) ? rawPath : resolve(cwd, rawPath)
  const label = relative(cwd, path) || rawPath

  const readBefore = async (): Promise<string> => {
    try {
      return await readFile(path, 'utf-8')
    } catch {
      return ''
    }
  }

  if (tool === 'file_write') {
    const content = typeof input.content === 'string' ? input.content : ''
    const before = await readBefore()
    return {
      path: label,
      diff: `--- ${label}\n+++ ${label}\n${simpleDiff(before, content)}`,
    }
  }

  if (tool === 'file_edit' || tool === 'patch') {
    const oldText = (tool === 'file_edit' ? input.old_string : input.old_text)
    const newText = (tool === 'file_edit' ? input.new_string : input.new_text)
    if (typeof oldText !== 'string' || typeof newText !== 'string') return undefined

    const before = await readBefore()
    if (!before.includes(oldText)) {
      return {
        path: label,
        diff: `--- ${label}\n+++ ${label}\n`,
        problem: `The block does not appear in ${label}; the change would fail.`,
      }
    }

    const after = before.replace(oldText, newText)
    return {
      path: label,
      diff: `--- ${label}\n+++ ${label}\n${simpleDiff(before, after)}`,
    }
  }

  return undefined
}
