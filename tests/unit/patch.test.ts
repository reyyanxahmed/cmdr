/**
 * patch — anchored edits refuse to guess.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyPatch, patchTool } from '../../src/tools/built-in/patch.js'

const SOURCE = [
  'export function greet(name: string) {',
  "  return `hello ${name}`",
  '}',
  '',
  'export function farewell(name: string) {',
  "  return `bye ${name}`",
  '}',
  '',
].join('\n')

describe('applyPatch', () => {
  it('applies a unique block', () => {
    const outcome = applyPatch(SOURCE, 'export function greet(name: string) {\n  return `hello ${name}`', 'export function greet(name: string) {\n  return `hi ${name}`')
    expect(outcome.ok).toBe(true)
    expect(outcome.updated).toContain('hi ${name}')
    expect(outcome.updated).toContain('bye ${name}')
  })

  it('refuses an ambiguous block and says how many places matched', () => {
    const twice = 'return 1\nreturn 1\n'
    const outcome = applyPatch('a\n' + twice + 'b\n', 'return 1', 'return 2')
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toMatch(/matches 2 places/)
  })

  it('refuses a block that is not there, and points at the first line', () => {
    const outcome = applyPatch(SOURCE, 'export function missing() {\n  return 1', 'whatever')
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toMatch(/does not appear/)
  })

  it('tolerates a re-indented block', () => {
    const indented = SOURCE.replace(/^export function farewell/m, '    export function farewell')
    const outcome = applyPatch(indented, 'export function farewell(name: string) {\n  return `bye ${name}`', 'export function goodbye(name: string) {\n  return `bye ${name}`')
    expect(outcome.ok).toBe(true)
    expect(outcome.updated).toContain('goodbye')
  })

  it('refuses an empty block and a no-op', () => {
    expect(applyPatch(SOURCE, '', 'x').ok).toBe(false)
    expect(applyPatch(SOURCE, 'export', 'export').ok).toBe(false)
  })

  it('deletes a block when the replacement is empty', () => {
    const outcome = applyPatch(SOURCE, 'export function farewell(name: string) {\n  return `bye ${name}`\n}', '')
    expect(outcome.ok).toBe(true)
    expect(outcome.updated).not.toContain('farewell')
  })
})

describe('patch tool', () => {
  let dir: string
  const context = () => ({ cwd: dir }) as unknown as Parameters<typeof patchTool.execute>[1]

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmdr-patch-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes the file on success', async () => {
    const path = join(dir, 'a.ts')
    writeFileSync(path, SOURCE)
    const result = await patchTool.execute(
      { path, old_text: 'export function greet(name: string) {\n  return `hello ${name}`', new_text: 'export function greet(name: string) {\n  return `hi ${name}`' },
      context(),
    )
    expect(result.isError).toBeUndefined()
    expect(readFileSync(path, 'utf-8')).toContain('hi ${name}')
  })

  it('leaves the file untouched when it refuses', async () => {
    const path = join(dir, 'a.ts')
    writeFileSync(path, SOURCE)
    const result = await patchTool.execute({ path, old_text: 'export function greet', new_text: 'export function greet' }, context())
    expect(result.isError).toBe(true)
    expect(readFileSync(path, 'utf-8')).toBe(SOURCE)
  })

  it('reports a missing file rather than throwing', async () => {
    const result = await patchTool.execute({ path: join(dir, 'nope.ts'), old_text: 'a', new_text: 'b' }, context())
    expect(result.isError).toBe(true)
    expect(result.data).toMatch(/Cannot read/)
  })
})
