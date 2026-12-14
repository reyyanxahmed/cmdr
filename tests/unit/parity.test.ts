/**
 * The parity matrix must stay honest.
 *
 * Runs the generator and fails when a row is missing a status or a note, when a
 * row claiming coverage names something cmdr does not register, or when the
 * matrix has drifted from the catalogue on disk.
 */

import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()

describe('parity matrix', () => {
  it('regenerates clean', () => {
    const result = spawnSync('node', [join(root, 'parity', 'generate.mjs')], { encoding: 'utf-8' })
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
    expect(result.stdout).toMatch(/parity: \d+ rows/)
  })

  it('accounts for every row with a status and a note', () => {
    const matrix = JSON.parse(readFileSync(join(root, 'parity', 'matrix.json'), 'utf-8'))
    expect(matrix.problems).toEqual([])
    expect(matrix.totals.rows).toBeGreaterThan(50)
    for (const row of matrix.rows) {
      expect(row.status, `${row.item} has no status`).toBeTruthy()
      expect(row.note.length, `${row.item} needs a note`).toBeGreaterThan(7)
    }
  })

  it('pins the baseline it was measured against', () => {
    const pin = JSON.parse(readFileSync(join(root, 'parity', 'pin.json'), 'utf-8'))
    expect(pin.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(pin.tag).toMatch(/^v\d+\.\d+\.\d+$/)
  })

  it('writes a markdown matrix that names the baseline', () => {
    const pin = JSON.parse(readFileSync(join(root, 'parity', 'pin.json'), 'utf-8'))
    const markdown = readFileSync(join(root, 'parity', 'matrix.md'), 'utf-8')
    expect(markdown).toContain(pin.commit)
    expect(markdown).toContain('## Tools')
    expect(statSync(join(root, 'parity', 'matrix.md')).size).toBeGreaterThan(2_000)
  })
})
