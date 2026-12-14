/**
 * Brand guard.
 *
 * cmdr ships under one name. This test fails if the upstream brand token appears
 * anywhere in the tree, apart from the files that carry licence obligations —
 * each listed, with its reason, in tools/brand-allowlist.json.
 *
 * Two things are deliberately ignored:
 *   - third-party model tags on the model registry (a tag naming the upstream's
 *     own model is an identifier we match against, not our branding);
 *   - build output and dependency trees.
 *
 * The token is assembled at runtime so that this file does not itself trip the
 * guard it enforces.
 */

import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const TOKEN = ['her', 'mes'].join('')
const TOKEN_PATTERN = new RegExp(TOKEN, 'i')
/** Registry model tags: the token immediately followed by a version, e.g. 3:8b. */
const MODEL_TAG_PATTERN = new RegExp(`${TOKEN}\\d+(?::[\\w.-]+)?`, 'gi')

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'coverage', '.venv', '.npm-cache', '.npm-logs',
])
const TEXT_SUFFIXES = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.yml', '.yaml',
  '.toml', '.py', '.sh', '.css', '.html', '.cfg', '.ini', '',
])

interface AllowEntry {
  path: string
  reason: string
}

const root = process.cwd()

function loadAllowList(): AllowEntry[] {
  const raw = readFileSync(join(root, 'tools', 'brand-allowlist.json'), 'utf-8')
  return (JSON.parse(raw) as { license?: AllowEntry[] }).license ?? []
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    const stats = statSync(full)
    if (stats.isDirectory()) {
      walk(full, out)
      continue
    }
    const suffix = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
    if (!TEXT_SUFFIXES.has(suffix)) continue
    if (stats.size > 2_000_000) continue
    out.push(full)
  }
  return out
}

function relativePosix(full: string): string {
  return relative(root, full).split(sep).join('/')
}

/** Line numbers still carrying the token once model tags are set aside. */
function offendingLines(text: string): number[] {
  const hits: number[] = []
  text.split('\n').forEach((line, index) => {
    if (TOKEN_PATTERN.test(line.replace(MODEL_TAG_PATTERN, ''))) hits.push(index + 1)
  })
  return hits
}

describe('brand guard', () => {
  const allowList = loadAllowList()
  const licencePaths = new Set(allowList.map(entry => entry.path))

  it('names the product cmdr everywhere, apart from licensed references', () => {
    const offenders: string[] = []

    for (const full of walk(root)) {
      const relativePath = relativePosix(full)
      if (licencePaths.has(relativePath)) continue
      for (const line of offendingLines(readFileSync(full, 'utf-8'))) {
        offenders.push(`${relativePath}:${line}`)
      }
    }

    expect(
      offenders,
      `The upstream brand token must not appear in cmdr. Fix these, or add a reasoned entry to tools/brand-allowlist.json:\n${offenders.join('\n')}`,
    ).toEqual([])
  })

  it('records the upstream licence once, where a reader can find it', () => {
    expect(existsSync(join(root, 'THIRD_PARTY_NOTICES.md'))).toBe(true)
    const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf-8')
    expect(notices).toContain('MIT License')
    expect(notices).toContain('Permission is hereby granted')
  })

  it('keeps every allowlist entry reasoned, and small enough to review', () => {
    expect(allowList.length).toBeLessThanOrEqual(4)
    for (const entry of allowList) {
      expect(entry.reason.trim().length, `${entry.path} needs a reason`).toBeGreaterThan(20)
      // A vendored path only has to exist once the tree is present.
      if (!entry.path.startsWith('vendor/')) {
        expect(existsSync(join(root, entry.path)), `${entry.path} is listed but missing`).toBe(true)
      }
    }
  })
})
