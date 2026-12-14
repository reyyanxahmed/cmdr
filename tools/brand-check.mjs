#!/usr/bin/env node
/**
 * Brand check, for CI and for `npm run brand`.
 *
 * Mirrors tests/brand/brand-guard.test.ts without needing the test runner, so a
 * release job can fail fast before anything is built or published.
 *
 * Exit codes: 0 clean, 1 the token was found, 2 the allowlist is unusable.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const TOKEN = ['her', 'mes'].join('')
const TOKEN_PATTERN = new RegExp(TOKEN, 'i')
const MODEL_TAG_PATTERN = new RegExp(`${TOKEN}\\d+(?::[\\w.-]+)?`, 'gi')

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'coverage', '.venv', '.npm-cache', '.npm-logs',
])
const TEXT_SUFFIXES = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.yml', '.yaml',
  '.toml', '.py', '.sh', '.css', '.html', '.cfg', '.ini', '',
])

const root = process.cwd()

function allowList() {
  try {
    return JSON.parse(readFileSync(join(root, 'tools', 'brand-allowlist.json'), 'utf-8')).license ?? []
  } catch (error) {
    console.error(`brand: cannot read tools/brand-allowlist.json — ${error.message}`)
    process.exit(2)
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    const stats = statSync(full)
    if (stats.isDirectory()) {
      walk(full, out)
      continue
    }
    const suffix = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
    if (!TEXT_SUFFIXES.has(suffix) || stats.size > 2_000_000) continue
    out.push(full)
  }
  return out
}

const allowed = new Set(allowList().map(entry => entry.path))
const offenders = []

for (const full of walk(root)) {
  const path = relative(root, full).split(sep).join('/')
  if (allowed.has(path)) continue
  const lines = readFileSync(full, 'utf-8').split('\n')
  lines.forEach((line, index) => {
    if (TOKEN_PATTERN.test(line.replace(MODEL_TAG_PATTERN, ''))) offenders.push(`${path}:${index + 1}`)
  })
}

if (!existsSync(join(root, 'THIRD_PARTY_NOTICES.md'))) {
  console.error('brand: THIRD_PARTY_NOTICES.md is missing — the vendored licence must travel with the code')
  process.exit(2)
}

if (offenders.length) {
  console.error(`brand: ${offenders.length} occurrence(s) of the upstream token:`)
  for (const offender of offenders) console.error(`  ${offender}`)
  process.exit(1)
}

console.log('brand: clean')
