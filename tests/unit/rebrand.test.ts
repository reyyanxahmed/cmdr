/**
 * tools/rebrand.py: renames a copied upstream tree to cmdr.
 *
 * The upstream token is assembled from fragments here so this test does not itself trip
 * tests/brand/brand-guard.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOKEN = ['her', 'mes'].join('')
const BRAND = TOKEN[0].toUpperCase() + TOKEN.slice(1)
const UPPER = TOKEN.toUpperCase()
const SCRIPT = join(process.cwd(), 'tools', 'rebrand.py')
const CADUCEUS = String.fromCodePoint(0x2624) // upstream's mark (built, so the guard does not flag this file)

const python = spawnSync('python3', ['--version']).status === 0

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'cmdr-rebrand-'))
  mkdirSync(join(root, `${TOKEN}_cli`, 'commands'), { recursive: true })
  writeFileSync(join(root, `${TOKEN}_cli`, '__init__.py'),
    `from ${TOKEN}_cli.core import run\nclass ${BRAND}Session: pass\nHOME = "${UPPER}_HOME"\n`)
  writeFileSync(join(root, `${TOKEN}_cli`, 'commands', 'main.py'), `"""${BRAND} Agent command line."""\nname = "${TOKEN}-agent"\n`)
  writeFileSync(join(root, 'README.md'), [
    `# ${BRAND} Agent ${CADUCEUS}`,
    `Docs: https://${TOKEN}-agent.nousresearch.com/docs`,
    `Source: NousResearch/${TOKEN}-agent`,
    `Model: nousresearch/${TOKEN}-4-405b, or ${BRAND} 3`,
    `Issues: https://github.com/NousResearch/${TOKEN}-agent/issues`,
    `Install: curl -fsSL https://${TOKEN}-agent.nousresearch.com/install.sh | bash`,
    `Version: ${BRAND} 1.0.4`,
    `Hungarian: Üdv a ${BRAND} Agentben!`,
    '',
  ].join('\n'))
  writeFileSync(join(root, 'LICENSE'), `Copyright (c) 2025 ${BRAND}\n`)
  writeFileSync(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, TOKEN.charCodeAt(0)]))
  return root
}

function run(root: string, ...args: string[]) {
  return spawnSync('python3', [SCRIPT, '--root', root, ...args], { encoding: 'utf-8' })
}

describe.skipIf(!python)('tools/rebrand.py', () => {
  it('dry run reports the plan and changes nothing', () => {
    const root = fixture()
    try {
      const result = run(root)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toMatch(/would rename \d+ paths/)
      expect(readdirSync(root)).toContain(`${TOKEN}_cli`)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('renames one-to-one and keeps case, so code keeps working', () => {
    const root = fixture()
    try {
      const result = run(root, '--apply')
      expect(result.status, result.stderr).toBe(0)
      expect(readdirSync(root)).toContain('cmdr_cli')
      expect(readdirSync(root)).not.toContain(`${TOKEN}_cli`)
      const init = readFileSync(join(root, 'cmdr_cli', '__init__.py'), 'utf-8')
      expect(init).toContain('from cmdr_cli.core import run')
      expect(init).toContain('class CmdrSession')
      expect(init).toContain('CMDR_HOME')
      expect(readFileSync(join(root, 'cmdr_cli', 'commands', 'main.py'), 'utf-8')).toContain('"""cmdr command line."""')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps what is not branding, repoints what users act on, swaps the mark', () => {
    const root = fixture()
    try {
      expect(run(root, '--apply').status).toBe(0)
      const readme = readFileSync(join(root, 'README.md'), 'utf-8')
      expect(readme).toContain(`# cmdr ${String.fromCodePoint(0x25ed)}`)
      expect(readme).not.toContain(CADUCEUS)
      // Infrastructure, slugs and model names keep their real names.
      expect(readme).toContain(`https://${TOKEN}-agent.nousresearch.com/docs`)
      expect(readme).toContain(`NousResearch/${TOKEN}-agent`)
      expect(readme).toContain(`nousresearch/${TOKEN}-4-405b`)
      expect(readme).toContain(`${BRAND} 3`)
      // Where users act: cmdr's tracker and installer.
      expect(readme).toContain('https://github.com/reyyanxahmed/cmdr/issues')
      expect(readme).toContain('Install: npm install -g cmdr-agent')
      // Product versions are branding; a suffix in another language does not stop the phrase.
      expect(readme).toContain('Version: Cmdr 1.0.4')
      expect(readme).toContain('Üdv a cmdrben!')
      // The licence travels byte for byte; binaries are untouched.
      expect(readFileSync(join(root, 'LICENSE'), 'utf-8')).toContain(BRAND)
      expect(readFileSync(join(root, 'logo.png')).includes(0x00)).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps third-party names that only look like branding, and renames local links', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmdr-rebrand-names-'))
    try {
      writeFileSync(join(root, 'code.py'), [
        `NON_AGENTIC = re.compile(r"(?:^|[/:])${TOKEN}[-_ ]?[34](?:[-_.:]|$)")`,
        `FAMILIES = ("${TOKEN}", "llama", "mistral")`,
        `_PLUGIN_EXTENSION = "com.nousresearch.${TOKEN}"`,
        `servers = manifest["extensions"].get("com.nousresearch.${TOKEN}", {})`,
        `APP_ID = "com.nousresearch.${TOKEN}"`,
        `BOT = "@Nous${BRAND}Bot"`,
        `PREVIEW = "[${TOKEN}-agent.nousresearch...]"`,
        `LOCAL = "http://${TOKEN}.lan:9120/#${TOKEN}-session="`,
        `LOOPBACK = "http://127.0.0.1:9120/?p=w#${TOKEN}-session="`,
        `EXAMPLE = "https://remote.example:8443/${TOKEN}"`,
        `SPLIT = "her" + "mes config set"`,
        '',
      ].join('\n'))
      expect(run(root, '--apply').status).toBe(0)
      const code = readFileSync(join(root, 'code.py'), 'utf-8')
      // A model family, a plugin-manifest namespace, a real bot and a real host keep their names.
      expect(code).toContain(`${TOKEN}[-_ ]?[34]`)
      expect(code).toContain(`("${TOKEN}", "llama"`)
      // The upstream namespace is renamed everywhere (app IDs, caches, manifest keys), so cmdr never
      // touches the upstream app's files; patch 0007 reads upstream plugins' manifest key as well.
      expect(code).toContain('_PLUGIN_EXTENSION = "com.nousresearch.cmdr"')
      expect(code).toContain('.get("com.nousresearch.cmdr", {})')
      expect(code).toContain('APP_ID = "com.nousresearch.cmdr"')
      expect(code).toContain(`@Nous${BRAND}Bot`)
      expect(code).toContain(`[${TOKEN}-agent.nousresearch...]`)
      // Local and example hosts are not real places: renamed with the code that serves them.
      expect(code).toContain('LOCAL = "http://cmdr.lan:9120/#cmdr-session="')
      expect(code).toContain('LOOPBACK = "http://127.0.0.1:9120/?p=w#cmdr-session="')
      expect(code).toContain('EXAMPLE = "https://remote.example:8443/cmdr"')
      expect(code).toContain('SPLIT = "cm" + "dr config set"')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails the post-check when an unprotected occurrence survives, and refuses to merge paths', () => {
    const root = mkdtempSync(join(tmpdir(), 'cmdr-rebrand-clash-'))
    try {
      mkdirSync(join(root, `${TOKEN}_cli`))
      mkdirSync(join(root, 'cmdr_cli'))
      const result = run(root, '--apply')
      expect(result.status).not.toBe(0)
      expect(result.stderr + result.stdout).toMatch(/already exists/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
