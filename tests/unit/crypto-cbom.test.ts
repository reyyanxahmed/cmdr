/**
 * The crypto tool and the CBOM: what a security task can actually run, and what
 * the scanner does and does not claim.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, createHmac, generateKeyPairSync, sign } from 'node:crypto'
import { constantTimeEquals, cryptoTool } from '../../src/security/crypto-tool.js'
import { buildCbom, scanTree } from '../../src/security/cbom.js'
import { pqcCapabilities } from '../../src/security/pqc.js'

const context = { cwd: process.cwd() } as unknown as Parameters<typeof cryptoTool.execute>[1]
const run = (input: Record<string, unknown>) => cryptoTool.execute(input as never, context)

describe('crypto tool', () => {
  it('hashes to the same digest as node, for every offered algorithm', async () => {
    for (const algorithm of ['sha256', 'sha384', 'sha512', 'sha3-256', 'blake2b512']) {
      const result = await run({ action: 'hash', algorithm, data: 'cmdr' })
      expect(result.data).toBe(`${algorithm} ${createHash(algorithm).update('cmdr').digest('hex')}`)
    }
  })

  it('reads base64 and hex input', async () => {
    const b64 = Buffer.from('hello').toString('base64')
    const viaBase64 = await run({ action: 'hash', data: b64, encoding: 'base64' })
    const viaUtf8 = await run({ action: 'hash', data: 'hello' })
    expect(viaBase64.data).toBe(viaUtf8.data)
    const viaHex = await run({ action: 'hash', data: Buffer.from('hello').toString('hex'), encoding: 'hex' })
    expect(viaHex.data).toBe(viaUtf8.data)
  })

  it('refuses an unknown hash instead of guessing', async () => {
    const result = await run({ action: 'hash', algorithm: 'md4', data: 'x' })
    expect(result.isError).toBe(true)
    expect(result.data).toMatch(/Unknown hash/)
  })

  it('computes an HMAC that matches node', async () => {
    const result = await run({ action: 'hmac', algorithm: 'sha256', key: 'k', data: 'm' })
    expect(result.data).toBe(`hmac-sha256 ${createHmac('sha256', 'k').update('m').digest('hex')}`)
  })

  it('signs and verifies a round trip, and rejects a tampered payload', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    const signature = sign(null, Buffer.from('payload'), privateKey).toString('base64')
    const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

    expect((await run({ action: 'verify', key: pem, data: 'payload', algorithm: signature })).data).toBe('valid')
    const tampered = await run({ action: 'verify', key: pem, data: 'payload!', algorithm: signature })
    expect(tampered.isError).toBe(true)
    expect(tampered.data).toBe('invalid')
  })

  it('reports PQC status without overclaiming', async () => {
    const result = await run({ action: 'pqc' })
    const capabilities = pqcCapabilities()
    expect(result.data).toContain(capabilities.verdict)
    expect(result.data).toContain(capabilities.opensslLibrary)
  })

  it('bounds the random action', async () => {
    const result = await run({ action: 'random', bytes: 99999 })
    const bytes = Buffer.from(result.data.split(': ')[1], 'base64')
    expect(bytes.length).toBe(4096)
  })

  it('compares in constant time', () => {
    expect(constantTimeEquals('abc', 'abc')).toBe(true)
    expect(constantTimeEquals('abc', 'abd')).toBe(false)
    expect(constantTimeEquals('abc', 'abcd')).toBe(false)
  })
})

describe('CBOM', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmdr-cbom-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('finds the weaknesses it claims to, with file and line', async () => {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(
      join(dir, 'src', 'bad.ts'),
      [
        "import { createHash, createCipher } from 'crypto'",
        "const digest = createHash('md5').update(x).digest('hex')",
        'const token = Math.random().toString(36)',
        "axios.get(url, { rejectUnauthorized: false })",
        "const legacy = createCipher('rc4', password)",
      ].join('\n'),
    )
    writeFileSync(join(dir, 'src', 'good.ts'), "import { createHash } from 'crypto'\ncreateHash('sha256')\n")

    const findings = await scanTree(dir)
    const algorithms = findings.map(finding => finding.algorithm)
    expect(algorithms).toContain('MD5')
    expect(algorithms).toContain('TLS verification disabled')
    expect(algorithms).toContain('createCipher')
    expect(findings.find(finding => finding.algorithm === 'MD5')?.line).toBe(2)
    // A modern hash in a sibling file is not a finding.
    expect(findings.some(finding => finding.file.includes('good.ts') && finding.risk !== 'low')).toBe(false)
  })

  it('ignores its own rule table and comments', async () => {
    writeFileSync(join(dir, 'rules.ts'), "  { pattern: /\\b(rc4|rc2)\\b/i, algorithm: 'RC4', risk: 'critical' },\n")
    writeFileSync(join(dir, 'notes.ts'), "// do not use rc4 here\nconst x = 1\n")
    const findings = await scanTree(dir)
    expect(findings).toEqual([])
  })

  it('emits CycloneDX 1.6 with crypto components and the runtime record', async () => {
    writeFileSync(join(dir, 'bad.py'), "h = hashlib.md5(data)\n")
    const findings = await scanTree(dir)
    const cbom = buildCbom(dir, findings) as Record<string, unknown>

    expect(cbom.bomFormat).toBe('CycloneDX')
    expect(cbom.specVersion).toBe('1.6')
    expect(String(cbom.serialNumber)).toMatch(/^urn:uuid:/)
    const components = cbom.components as Array<Record<string, unknown>>
    expect(components.some(component => component.type === 'cryptographic-asset')).toBe(true)
    const metadata = cbom.metadata as Record<string, unknown>
    const properties = metadata.properties as Array<{ name: string; value: string }>
    expect(properties.some(property => property.name === 'cmdr:pqc:verdict')).toBe(true)
  })

  it('is stable enough to diff between runs', async () => {
    writeFileSync(join(dir, 'a.ts'), "createHash('sha1')\n")
    const first = await scanTree(dir)
    const second = await scanTree(dir)
    expect(second).toEqual(first)
  })
})
