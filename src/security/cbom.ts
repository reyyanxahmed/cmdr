/**
 * CBOM — a cryptography bill of materials for a repository or a host.
 *
 * CycloneDX 1.6 has a crypto component type; this emits that shape rather than an
 * invented one, so the output can be handed to a normal scanner. Two sources:
 *
 *   - a tree scan: file names and imports that imply an algorithm (md5, rc4,
 *     des, a fixed IV, `verify=False`), each with file and line;
 *   - the runtime: which of those the toolchain can offer, and whether PQC is
 *     among them.
 *
 * The scan is a grep with judgement, not a data-flow analysis: it finds evidence
 * for a human to read, and says so in the output.
 */

import { readdir, readFile } from 'fs/promises'
import { extname, join, relative } from 'path'
import { pqcCapabilities } from './pqc.js'

export interface CryptoFinding {
  file: string
  line: number
  /** What was seen. */
  evidence: string
  /** The algorithm or practice it implies. */
  algorithm: string
  /** Why it matters. */
  risk: 'critical' | 'high' | 'medium' | 'low'
  note: string
}

interface Rule {
  pattern: RegExp
  algorithm: string
  risk: CryptoFinding['risk']
  note: string
}

/** Deliberately narrow: a rule that fires on everything is a rule nobody reads. */
const RULES: Rule[] = [
  { pattern: /\bcreateHash\(\s*['"]md5['"]/i, algorithm: 'MD5', risk: 'high', note: 'broken collision resistance' },
  { pattern: /\bcreateHash\(\s*['"]sha1['"]/i, algorithm: 'SHA-1', risk: 'high', note: 'broken collision resistance' },
  { pattern: /\b(rc4|rc2)\b/i, algorithm: 'RC4', risk: 'critical', note: 'broken stream cipher' },
  { pattern: /\bDES\b(?!\w)/, algorithm: 'DES', risk: 'critical', note: '56-bit key, brute-forced in hours' },
  { pattern: /\b3DES\b|\bdes-ede3\b/i, algorithm: '3DES', risk: 'high', note: 'deprecated, small block size' },
  { pattern: /\bcreateCipher\b/i, algorithm: 'createCipher', risk: 'critical', note: 'derives a key from a password without a KDF' },
  { pattern: /\bECB\b|aes-128-ecb|aes-256-ecb/i, algorithm: 'AES-ECB', risk: 'high', note: 'leaks plaintext structure' },
  { pattern: /Math\.random\(\)/, algorithm: 'Math.random', risk: 'low', note: 'fine for jitter and animation; wrong for tokens, ids or keys' },
  { pattern: /\brandom\.random\(\)/, algorithm: 'random.random', risk: 'medium', note: 'predictable; wrong for tokens, ids or keys' },
  { pattern: /rejectUnauthorized\s*:\s*false/, algorithm: 'TLS verification disabled', risk: 'critical', note: 'accepts any certificate' },
  { pattern: /verify\s*=\s*False/, algorithm: 'TLS verification disabled', risk: 'critical', note: 'accepts any certificate' },
  { pattern: /\bmode\s*=\s*['"]?cbc/i, algorithm: 'AES-CBC', risk: 'medium', note: 'needs a MAC to be safe; prefer GCM' },
  { pattern: /\biv\s*=\s*['"][0-9a-f]{8,}['"]/i, algorithm: 'fixed IV', risk: 'high', note: 'reusing an IV breaks the mode' },
  { pattern: /\b(pickle\.loads|yaml\.load\()/, algorithm: 'unsafe deserialisation', risk: 'critical', note: 'not crypto, but it is how keys get stolen' },
  { pattern: /\bpassword\s*==\s*/, algorithm: 'plaintext password compare', risk: 'critical', note: 'compare a hash, in constant time' },
]

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.venv', '.npm-cache', '.npm-logs', 'vendor'])
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.py', '.go', '.rb', '.java', '.rs', '.php'])
const MAX_FILE_BYTES = 400_000

/** Scan a tree. Returns findings in file order, so two runs diff cleanly. */
export async function scanTree(root: string, limit = 200): Promise<CryptoFinding[]> {
  const findings: CryptoFinding[] = []

  async function walk(directory: string): Promise<void> {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (findings.length >= limit) return
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(full)
        continue
      }
      if (!EXTENSIONS.has(extname(entry.name))) continue

      let text: string
      try {
        const raw = await readFile(full)
        if (raw.byteLength > MAX_FILE_BYTES) continue
        text = raw.toString('utf-8')
      } catch {
        continue
      }

      const lines = text.split('\n')
      for (const [index, line] of lines.entries()) {
        // A rule inside a comment is noise; a rule inside a string is not.
        const trimmed = line.trim()
        if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) continue
        // This scanner's own rule table names what it looks for.
        if (/pattern:\s*\//.test(line)) continue
        for (const rule of RULES) {
          if (!rule.pattern.test(line)) continue
          findings.push({
            file: relative(root, full),
            line: index + 1,
            evidence: trimmed.slice(0, 160),
            algorithm: rule.algorithm,
            risk: rule.risk,
            note: rule.note,
          })
        }
      }
    }
  }

  await walk(root)
  return findings
}

/** CycloneDX 1.6 with crypto components, plus the runtime's own capability record. */
export function buildCbom(root: string, findings: CryptoFinding[]): Record<string, unknown> {
  const capabilities = pqcCapabilities()
  const serial = `urn:uuid:${crypto.randomUUID()}`

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: serial,
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: [{ vendor: 'cmdr', name: 'cmdr', version: '4.0.0' }],
      component: { type: 'application', name: root.split('/').pop() ?? 'project', 'bom-ref': 'root' },
      properties: [
        { name: 'cmdr:pqc:verdict', value: capabilities.verdict },
        { name: 'cmdr:pqc:hybridTlsGroup', value: String(capabilities.hybridTlsGroup) },
        { name: 'cmdr:pqc:mlKemCli', value: String(capabilities.mlKemCli) },
        { name: 'cmdr:pqc:parameterSets', value: capabilities.mlKemParameterSets.join(', ') },
      ],
    },
    components: [
      {
        type: 'cryptographic-asset',
        'bom-ref': 'crypto:runtime-tls',
        name: 'TLS 1.3',
        cryptoProperties: {
          assetType: 'protocol',
          protocolProperties: { type: 'tls', version: '1.3', cipherSuites: [{ name: 'TLS_AES_256_GCM_SHA384' }] },
        },
      },
      {
        type: 'cryptographic-asset',
        'bom-ref': 'crypto:ml-kem-768',
        name: 'ML-KEM-768',
        cryptoProperties: {
          assetType: 'algorithm',
          algorithmProperties: {
            primitive: 'kem',
            parameterSetIdentifier: '768',
            executionEnvironment: capabilities.mlKemCli ? 'software-plain-ram' : 'unavailable',
            certificationLevel: ['none'],
          },
        },
      },
    ],
    vulnerabilities: findings.map((finding, index) => ({
      'bom-ref': `finding-${index + 1}`,
      id: `CMDR-CRYPTO-${index + 1}`,
      source: { name: 'cmdr' },
      description: `${finding.algorithm}: ${finding.note}`,
      detail: `${finding.file}:${finding.line} — ${finding.evidence}`,
      ratings: [{ severity: finding.risk, method: 'other' }],
    })),
  }
}
