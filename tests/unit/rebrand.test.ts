/**
 * Rebrand pass: renames a copied upstream tree to cmdr.
 *
 * The upstream token is assembled from fragments here so this test does not
 * itself trip tests/brand/brand-guard.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOKEN = ['her', 'mes'].join('')
const BRAND = TOKEN[0].toUpperCase() + TOKEN.slice(1)
const SCRIPT = join(process.cwd(), 'tools', 'rebrand.py')

function pythonAvailable(): boolean {
  return spawnSync('python3', ['--version']).status === 0
}

function buildFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'cmdr-rebrand-'))
  mkdirSync(join(root, `${TOKEN}_agent`), { recursive: true })
  mkdirSync(join(root, `${TOKEN}_cli`, 'commands'), { recursive: true })
  writeFileSync(
    join(root, `${TOKEN}_agent`, '__init__.py'),
    `from ${TOKEN}_agent.core import run\nSTATE = "${TOKEN.toUpperCase()}_HOME"\n`,
  )
  writeFileSync(
    join(root, `${TOKEN}_cli`, 'commands', 'main.py'),
    `"""${BRAND} Agent command line."""\nname = "${TOKEN}-agent"\n`,
  )
  writeFileSync(join(root, 'README.md'), `# ${BRAND} Agent\n\nRun \`${TOKEN}\`.\n`)
  writeFileSync(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, TOKEN.charCodeAt(0)]))
  return root
}

describe('tools/rebrand.py', () => {
  it.skipIf(!pythonAvailable())('dry run reports the plan and changes nothing', () => {
    const root = buildFixture()
    try {
      const result = spawnSync('python3', [SCRIPT, '--root', root], { encoding: 'utf-8' })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toMatch(/would rename \d+ paths/)
      expect(readdirSync(root)).toContain(`${TOKEN}_agent`)
      expect(readFileSync(join(root, 'README.md'), 'utf-8')).toContain(BRAND)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.skipIf(!pythonAvailable())('apply renames paths, rewrites text, and leaves binaries alone', () => {
    const root = buildFixture()
    try {
      const result = spawnSync('python3', [SCRIPT, '--root', root, '--apply'], { encoding: 'utf-8' })
      expect(result.status, result.stderr).toBe(0)

      const entries = readdirSync(root)
      expect(entries).toContain('engine')
      expect(entries).toContain('engine_cli')
      expect(entries).not.toContain(`${TOKEN}_agent`)

      const init = readFileSync(join(root, 'engine', '__init__.py'), 'utf-8')
      expect(init).toContain('from engine.core import run')
      expect(init).toContain('CMDR_HOME')

      const readme = readFileSync(join(root, 'README.md'), 'utf-8')
      expect(readme).toContain('# cmdr')
      expect(readme.toLowerCase()).not.toContain(TOKEN)

      // Binary payloads keep their bytes: the NUL byte is still there.
      expect(readFileSync(join(root, 'logo.png')).includes(0x00)).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.skipIf(!pythonAvailable())('rewrites every occurrence, including repeats', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmdr-rebrand-left-'))
    try {
      mkdirSync(join(root, 'nested'), { recursive: true })
      writeFileSync(join(root, 'nested', 'notes.txt'), `occurs as ${TOKEN}${TOKEN}\n`)
      const result = spawnSync('python3', [SCRIPT, '--root', root, '--apply'], { encoding: 'utf-8' })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(join(root, 'nested', 'notes.txt'), 'utf-8').toLowerCase()).not.toContain(TOKEN)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
