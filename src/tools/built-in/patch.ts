/**
 * patch — a replace that refuses to guess.
 *
 * `file_edit` swaps an exact string and takes the first match. That is fine until
 * the same string appears twice. This tool takes a block of context around the
 * change and demands it be unique: if the block matches zero times it says what
 * drifted, if it matches more than once it refuses and asks for more context.
 *
 * Whitespace is compared leniently (CRLF, trailing spaces, and a differing
 * indent level), because hand-copied context usually differs there and nowhere
 * else.
 */

import { readFile, writeFile } from 'fs/promises'
import { isAbsolute, resolve } from 'path'
import { z } from 'zod'
import { defineTool } from '../registry.js'

export interface PatchOutcome {
  ok: boolean
  message: string
  /** The whole file after the edit; only meaningful when ok. */
  updated?: string
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '')
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  let index = haystack.indexOf(needle)
  while (index !== -1) {
    count += 1
    index = haystack.indexOf(needle, index + 1)
  }
  return count
}

/**
 * Apply one edit. Pure: takes the file text, returns the new text or the reason
 * it refused. Exported so the failure modes can be tested directly.
 */
export function applyPatch(source: string, oldBlock: string, newBlock: string): PatchOutcome {
  const file = normalize(source)
  const oldText = normalize(oldBlock)
  const newText = normalize(newBlock)

  if (!oldText.trim()) {
    return { ok: false, message: 'old_text is empty. Give the lines you want to replace, with context.' }
  }
  if (oldText === newText) {
    return { ok: false, message: 'old_text and new_text are identical; nothing to do.' }
  }

  const exact = countOccurrences(file, oldText)
  if (exact === 1) {
    return { ok: true, message: 'Applied.', updated: file.replace(oldText, newText) }
  }
  if (exact > 1) {
    return {
      ok: false,
      message: `old_text matches ${exact} places. Include more surrounding lines so exactly one can match.`,
    }
  }

  // Lenient retry: compare line by line with indentation ignored, so a copied
  // block that lost or gained leading spaces still lands.
  const fileLines = file.split('\n')
  const oldLines = oldText.split('\n').map(line => line.trim())
  const width = oldLines.length
  const matches: number[] = []

  for (let start = 0; start + width <= fileLines.length; start++) {
    let matched = true
    for (let offset = 0; offset < width; offset++) {
      if (fileLines[start + offset].trim() !== oldLines[offset]) {
        matched = false
        break
      }
    }
    if (matched) matches.push(start)
  }

  if (matches.length === 1) {
    const start = matches[0]
    const replacement = newText.split('\n')
    const updated = [
      ...fileLines.slice(0, start),
      ...replacement,
      ...fileLines.slice(start + width),
    ].join('\n')
    return { ok: true, message: 'Applied (whitespace tolerated).', updated }
  }

  if (matches.length > 1) {
    return {
      ok: false,
      message: `old_text matches ${matches.length} places once indentation is ignored. Include more surrounding lines.`,
    }
  }

  // Say something useful: which first line survived, if any.
  const firstLine = oldLines[0]
  const firstLineHits = fileLines.filter(line => line.trim() === firstLine).length
  if (firstLineHits > 0) {
    return {
      ok: false,
      message:
        `old_text did not match as a block, though its first line appears ${firstLineHits} time(s). ` +
        'Read the file again: something inside the block differs (a changed line, an added one).',
    }
  }

  return { ok: false, message: 'old_text does not appear in the file. Read it again and copy the block exactly.' }
}

export const patchTool = defineTool({
  name: 'patch',
  description:
    'Replace one uniquely-identifiable block of a file. Put the lines to change in old_text with a little ' +
    'surrounding context, and the replacement in new_text. If old_text matches more than once, or not at ' +
    'all, the edit is refused and nothing is written — read the file and retry with a sharper block.',

  inputSchema: z.object({
    path: z.string().describe('File to edit.'),
    old_text: z.string().describe('The existing block, including enough context to be unique.'),
    new_text: z.string().describe('What should replace it. Empty string deletes the block.'),
  }),

  execute: async (input, context) => {
    const root = context.cwd ?? process.cwd()
    const path = isAbsolute(input.path) ? input.path : resolve(root, input.path)

    let source: string
    try {
      source = await readFile(path, 'utf-8')
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return { data: `Cannot read ${input.path}: ${reason}`, isError: true }
    }

    const outcome = applyPatch(source, input.old_text, input.new_text)
    if (!outcome.ok || outcome.updated === undefined) {
      return { data: outcome.message, isError: true }
    }

    await writeFile(path, outcome.updated, 'utf-8')
    return { data: `${outcome.message} ${input.path}` }
  },
})
