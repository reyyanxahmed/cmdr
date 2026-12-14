#!/usr/bin/env node
/**
 * Parity matrix generator.
 *
 * Reads the surface catalogue at parity/features.json, checks every row that
 * claims to be covered (native or alias) against cmdr's real registries, and
 * writes parity/matrix.json plus parity/matrix.md.
 *
 * Exit codes:
 *   0  every row is accounted for
 *   1  a row is missing a status or a note, or a covered row names something
 *      cmdr does not register
 */

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const STATUSES = ['native', 'alias', 'partial', 'vendored', 'todo']
const COVERED = ['native', 'alias']

function read(path) {
  return readFileSync(join(ROOT, path), 'utf-8')
}

/** Tool names as cmdr registers them. */
function cmdrTools() {
  // Tool definitions live beside the tool, wherever that is: built-ins under
  // src/tools/built-in, security tools under src/security.
  const dirs = ['src/tools/built-in', 'src/security']
  const names = new Set()
  for (const dir of dirs) {
    for (const file of readdirSync(join(ROOT, dir))) {
      if (!file.endsWith('.ts')) continue
      const text = read(join(dir, file))
      // Only files that define a tool: a helper in the same folder is not one.
      if (!text.includes('defineTool(')) continue
      for (const match of text.matchAll(/name:\s*'([a-z_0-9]+)'/g)) {
        names.add(match[1])
      }
    }
  }
  return names
}

/** Slash command names as cmdr registers them. */
function cmdrCommands() {
  const names = new Set()
  for (const match of read('src/cli/commands.ts').matchAll(/registerCommand\(\{\s*name:\s*'([a-z_]+)'/g)) {
    names.add(match[1])
  }
  return names
}

/** Per-subcommand handlers the REPL implements for a command. */
function cmdrSubcommands() {
  const subs = new Map()
  for (const match of read('src/cli/commands.ts').matchAll(/registerCommand\(\{\s*name:\s*'([a-z_]+)'[\s\S]*?\n\}\)/g)) {
    const body = match[0]
    const found = new Set()
    for (const sub of body.matchAll(/'(save|list|restore|delete|fork|switch|merge|status|clear|index|search|show|refresh|create|install|info)'/g)) {
      found.add(sub[1])
    }
    if (found.size) subs.set(match[1], found)
  }
  return subs
}

/** Provider names from the config enum. */
function cmdrProviders() {
  const schema = read('src/config/schema.ts')
  const match = schema.match(/defaultProvider:\s*z\.enum\(\[([^\]]+)\]\)/)
  if (!match) return new Set()
  return new Set([...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]))
}

function resolveTargets(row, tools, commands, subcommands, providers) {
  if (row.evidence) return [{ target: row.evidence, ok: existsSync(join(ROOT, row.evidence)) }]
  if (!row.target) return []
  const targets = row.target.split(',').map(t => t.trim()).filter(Boolean)
  return targets.map(target => {
    // subcommand form: command:sub
    const [name, sub] = target.split(':')
    if (sub) {
      const owned = subcommands.get(name)
      return { target, ok: Boolean(owned?.has(sub)) }
    }
    if (row.kind === 'tool') return { target, ok: tools.has(name) }
    if (row.kind === 'slash') return { target, ok: commands.has(name) }
    if (row.kind === 'provider') return { target, ok: providers.has(name) }
    return { target, ok: tools.has(name) || commands.has(name) || providers.has(name) }
  })
}

function main() {
  const catalogue = JSON.parse(read('parity/features.json'))
  const pin = JSON.parse(read('parity/pin.json'))
  const tools = cmdrTools()
  const commands = cmdrCommands()
  const subcommands = cmdrSubcommands()
  const providers = cmdrProviders()

  const problems = []
  const rows = []

  for (const area of catalogue.areas) {
    for (const row of area.rows) {
      if (!STATUSES.includes(row.status)) {
        problems.push(`${area.id} / ${row.item}: status "${row.status}" is not one of ${STATUSES.join(', ')}`)
      }
      if (!row.note || row.note.trim().length < 8) {
        problems.push(`${area.id} / ${row.item}: needs a note explaining the status`)
      }
      const resolved = resolveTargets(row, tools, commands, subcommands, providers)
      if (COVERED.includes(row.status) && resolved.length === 0) {
        problems.push(`${area.id} / ${row.item}: marked ${row.status} but names no cmdr target or evidence path`)
      }
      for (const item of resolved) {
        if (!item.ok) {
          problems.push(`${area.id} / ${row.item}: names "${item.target}" but cmdr does not register it`)
        }
      }
      rows.push({ area: area.id, ...row, resolved })
    }
  }

  const counts = Object.fromEntries(STATUSES.map(status => [status, rows.filter(r => r.status === status).length]))
  const total = rows.length
  const covered = counts.native + counts.alias

  // No timestamp: the committed matrix must regenerate byte-for-byte, so CI
  // can fail on a stale matrix instead of rewriting it on every run.
  const matrix = {
    pin,
    totals: { rows: total, ...counts, covered, partialShare: ((counts.partial / total) * 100).toFixed(1) },
    cmdr: { tools: tools.size, commands: commands.size, providers: [...providers] },
    problems,
    rows,
  }
  writeFileSync(join(ROOT, 'parity', 'matrix.json'), JSON.stringify(matrix, null, 2))

  const lines = []
  lines.push('# Parity matrix')
  lines.push('')
  lines.push(`Baseline commit \`${pin.commit}\` (tag ${pin.tag}, released ${pin.released}).`)
  lines.push('')
  lines.push('Regenerate with `npm run parity`. A row marked `native` or `alias` must name something cmdr actually registers; `npm test` fails otherwise.')
  lines.push('')
  lines.push('| Status | Rows | Meaning |')
  lines.push('| --- | --- | --- |')
  lines.push(`| native | ${counts.native} | cmdr implements it itself |`)
  lines.push(`| alias | ${counts.alias} | cmdr implements it under its own name |`)
  lines.push(`| partial | ${counts.partial} | some of it exists; the gap is named in the note |`)
  lines.push(`| vendored | ${counts.vendored} | runs on the vendored engine, not cmdr's own code |`)
  lines.push(`| todo | ${counts.todo} | not built yet |`)
  lines.push('')
  lines.push(`**${covered} of ${total} rows are cmdr's own** (${((covered / total) * 100).toFixed(0)}%); ${counts.todo} remain.`)
  lines.push('')

  for (const area of catalogue.areas) {
    lines.push(`## ${area.title}`)
    lines.push('')
    lines.push('| Item | Status | cmdr | Note |')
    lines.push('| --- | --- | --- | --- |')
    for (const row of rows.filter(r => r.area === area.id)) {
      const target = row.target ? `\`${row.target}\`` : '—'
      lines.push(`| ${row.item} | ${row.status} | ${target} | ${row.note} |`)
    }
    lines.push('')
  }

  if (problems.length) {
    lines.push('## Problems')
    lines.push('')
    for (const problem of problems) lines.push(`- ${problem}`)
    lines.push('')
  }

  writeFileSync(join(ROOT, 'parity', 'matrix.md'), lines.join('\n'))

  console.log(
    `parity: ${total} rows — ${counts.native} native, ${counts.alias} alias, ${counts.partial} partial, ` +
      `${counts.vendored} vendored, ${counts.todo} todo (${((covered / total) * 100).toFixed(0)}% cmdr's own)`,
  )
  console.log('parity: wrote parity/matrix.md and parity/matrix.json')

  if (problems.length) {
    console.error(`parity: ${problems.length} problem(s):`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }
  return 0
}

if (!existsSync(join(ROOT, 'parity', 'features.json'))) {
  console.error('parity: parity/features.json is missing')
  process.exit(2)
}

process.exit(main())
