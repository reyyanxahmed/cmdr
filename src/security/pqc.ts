/**
 * Post-quantum support — what this machine can actually do, and how to use it.
 *
 * Three layers, each honest about its limits:
 *
 *   1. Transport. TLS 1.3 with a hybrid group (X25519MLKEM768) is preferred
 *      wherever the runtime's OpenSSL advertises it. Node exposes the group list
 *      through `ecdhCurve`, so a handshake can be *asked* for hybrid PQC — and
 *      the negotiated group is then read back, not assumed.
 *   2. Key encapsulation. Node 22 has no ML-KEM API, so ML-KEM-768 runs through
 *      the OpenSSL binary when it provides FIPS 203 (`openssl list -kem-algorithms`,
 *      `pkeyutl -encap`/`-decap`). That is native to the machine, not a library
 *      bolted on.
 *   3. Signatures. Ed25519 in-process; ML-DSA (FIPS 204) through the OpenSSL
 *      binary when it advertises the parameter set. A missing algorithm is
 *      reported as missing rather than simulated.
 *
 * A capability that is missing is reported as missing. A "secure" checkbox that
 * lies is worse than no checkbox.
 */

import { execFileSync } from 'child_process'
import * as cryptoApi from 'crypto'
import { X509Certificate } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { connect, type ConnectionOptions, type TLSSocket } from 'tls'
import { mlDsaAlgorithms } from './ml-dsa.js'

/** Hybrid groups, most preferred first. OpenSSL names them; Node passes them through. */
export const PQC_GROUPS = ['X25519MLKEM768', 'SecP256r1MLKEM768', 'X25519', 'P-256'] as const

/** The groups that are actually post-quantum hybrids (not the classical fallbacks). */
export const HYBRID_GROUPS = new Set(['X25519MLKEM768', 'SecP256r1MLKEM768', 'X25519Kyber768Draft00'])

export interface PqcCapabilities {
  node: string
  /** The OpenSSL Node was built against. */
  opensslLibrary: string
  /** The `openssl` binary on PATH, if there is one. */
  opensslBinary: string | null
  /** Does the library expose an ML-KEM API (Node 24+ does). */
  mlKemApi: boolean
  /** Is `X25519MLKEM768` in the TLS group list? */
  hybridTlsGroup: boolean
  /** Can the binary do ML-KEM keygen/encap/decap? */
  mlKemCli: boolean
  /** Which ML-KEM parameter sets the binary advertises. */
  mlKemParameterSets: string[]
  /** Which ML-DSA parameter sets the binary advertises. */
  mlDsaParameterSets: string[]
  /** Signature algorithms available for signing (classical today). */
  signatures: string[]
  /** One line an operator can act on. */
  verdict: string
}

let cached: PqcCapabilities | null = null

function opensslBinaryVersion(): string | null {
  try {
    const out = execFileSync('openssl', ['version'], { encoding: 'utf-8', timeout: 5_000 })
    const match = out.match(/OpenSSL\s+([0-9][^\s]*)/)
    return match ? match[1] : out.trim()
  } catch {
    return null
  }
}

function kemAlgorithms(): string[] {
  try {
    const out = execFileSync('openssl', ['list', '-kem-algorithms'], { encoding: 'utf-8', timeout: 10_000 })
    return out
      .split('\n')
      .map(line => line.trim())
      .filter(line => /ML-KEM|Kyber/i.test(line))
      .map(line => {
        const match = line.match(/\b(ML-KEM-\d+)\b/i)
        return match ? match[1].toUpperCase() : line
      })
  } catch {
    return []
  }
}

/**
 * Does this runtime know the hybrid group? The honest test is to attempt a
 * handshake, which needs a peer; without one, ask the OpenSSL binary whether the
 * *library* would offer it (`openssl ciphers -groups` is not a thing, but
 * `openssl list -tls-groups` is). Both answers are recorded.
 */
function libraryTlsGroups(): string[] {
  try {
    const out = execFileSync('openssl', ['list', '-tls-groups'], { encoding: 'utf-8', timeout: 10_000 })
    return out
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function pqcCapabilities(refresh = false): PqcCapabilities {
  if (cached && !refresh) return cached

  const binary = opensslBinaryVersion()
  const sets = kemAlgorithms()
  const nodeGroups = libraryTlsGroups()
  const hybrid = Array.from(HYBRID_GROUPS).some(group => nodeGroups.includes(group))

  // `mlKem` appears in Node 24's crypto namespace; type it loosely so this builds on 22.
  const mlKemApi = typeof (cryptoApi as { mlKem?: unknown }).mlKem === 'object' &&
    (cryptoApi as { mlKem?: unknown }).mlKem !== null

  const mldsa = mlDsaAlgorithms()

  const signatures: string[] = ['ed25519', 'rsa-pss', 'ecdsa']
  if (mldsa.length > 0) signatures.push('ml-dsa')

  let verdict: string
  if (hybrid && sets.length > 0 && mldsa.length > 0) {
    verdict = 'transport, ML-KEM and ML-DSA available'
  } else if (hybrid && sets.length > 0) {
    verdict = 'transport and ML-KEM available; ML-DSA needs an OpenSSL binary with FIPS 204 signatures'
  } else if (hybrid) {
    verdict = 'hybrid TLS groups available; ML-KEM key encapsulation needs a newer OpenSSL binary'
  } else if (sets.length > 0 && mldsa.length > 0) {
    verdict = 'ML-KEM and ML-DSA available through the OpenSSL binary; this runtime cannot offer hybrid TLS groups'
  } else if (sets.length > 0) {
    verdict = 'ML-KEM available through the OpenSSL binary; this runtime cannot offer hybrid TLS groups'
  } else if (mldsa.length > 0) {
    verdict = 'ML-DSA available through the OpenSSL binary; this runtime cannot offer hybrid TLS groups'
  } else {
    verdict = 'no post-quantum capability: classical TLS only'
  }

  cached = {
    node: process.version,
    opensslLibrary: process.versions.openssl ?? 'unknown',
    opensslBinary: binary,
    mlKemApi,
    hybridTlsGroup: hybrid,
    mlKemCli: sets.length > 0,
    mlKemParameterSets: sets,
    mlDsaParameterSets: mldsa,
    signatures,
    verdict,
  }
  return cached
}

/**
 * TLS options that ask for hybrid PQC first and fall back in a known order.
 * `ecdhCurve` is a colon-separated preference list in OpenSSL.
 */
export function secureTlsOptions(extra: Partial<ConnectionOptions> = {}): ConnectionOptions {
  const capabilities = pqcCapabilities()
  const groups = capabilities.hybridTlsGroup ? PQC_GROUPS : PQC_GROUPS.slice(2)
  return {
    minVersion: 'TLSv1.3',
    ecdhCurve: groups.join(':'),
    ...extra,
  }
}

export interface TlsProbe {
  host: string
  port: number
  ok: boolean
  protocol: string | null
  cipher: string | null
  /** The key-exchange group the peer agreed to, e.g. X25519MLKEM768. */
  group: string | null
  /** True only when the negotiated group is a hybrid post-quantum one. */
  postQuantum: boolean
  /** A short, non-verdict note for the operator. */
  note: string
  certificate?: {
    subject: string
    issuer: string
    validFrom: string
    validTo: string
    daysRemaining: number
    fingerprint256: string
    subjectAltNames: string[]
  }
  error?: string
}

/**
 * Handshake with a host and report what was negotiated. This is the check that
 * makes the transport claim real: it reads the group back off the socket.
 */
export function probeTls(host: string, port = 443, timeoutMs = 8_000): Promise<TlsProbe> {
  return new Promise((resolve) => {
    const base: TlsProbe = {
      host,
      port,
      ok: false,
      protocol: null,
      cipher: null,
      group: null,
      postQuantum: false,
      note: '',
    }

    let settled = false
    const done = (probe: TlsProbe): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(probe)
    }

    const socket: TLSSocket = connect(
      secureTlsOptions({
        host,
        port,
        servername: host,
        // Probe, do not trust: a bad certificate is reported, not fatal to the check.
        rejectUnauthorized: false,
      }),
      () => {
        try {
          const ephemeral = socket.getEphemeralKeyInfo()
          const group = ephemeral && 'name' in ephemeral ? String(ephemeral.name) : null
          const certificate = socket.getPeerCertificate(false)
          const x509 = certificate?.raw ? new X509Certificate(certificate.raw) : null
          const validTo = certificate?.valid_to ? new Date(certificate.valid_to) : null

          done({
            ...base,
            ok: true,
            protocol: socket.getProtocol(),
            cipher: socket.getCipher()?.name ?? null,
            group,
            postQuantum: group ? HYBRID_GROUPS.has(group) : false,
            note: group && HYBRID_GROUPS.has(group)
              ? 'hybrid post-quantum key exchange'
              : 'classical key exchange: a future quantum adversary could record and decrypt this traffic',
            certificate: x509 && validTo
              ? {
                  subject: x509.subject,
                  issuer: x509.issuer,
                  validFrom: x509.validFrom,
                  validTo: x509.validTo,
                  daysRemaining: Math.round((validTo.getTime() - Date.now()) / 86_400_000),
                  fingerprint256: x509.fingerprint256,
                  subjectAltNames: x509.subjectAltName?.split(', ').map(name => name.replace(/^DNS:/, '')) ?? [],
                }
              : undefined,
          })
        } catch (error) {
          done({ ...base, ok: true, error: error instanceof Error ? error.message : String(error) })
        }
      },
    )

    socket.setTimeout(timeoutMs, () => done({ ...base, error: `timed out after ${timeoutMs}ms` }))
    socket.on('error', error => done({ ...base, error: error.message }))
  })
}

// ---------------------------------------------------------------------------
// ML-KEM through the OpenSSL binary
// ---------------------------------------------------------------------------

export class PqcError extends Error {}

const ALLOWED_SETS = new Set(['ML-KEM-512', 'ML-KEM-768', 'ML-KEM-1024'])

function requireMlKem(parameterSet: string): void {
  const capabilities = pqcCapabilities()
  if (!capabilities.mlKemCli) {
    throw new PqcError(
      'ML-KEM is unavailable: the openssl binary does not advertise it. Install OpenSSL 3.5+ or run on a runtime that exposes an ML-KEM API.',
    )
  }
  if (!ALLOWED_SETS.has(parameterSet)) {
    throw new PqcError(`Unknown ML-KEM parameter set "${parameterSet}". Use one of ${[...ALLOWED_SETS].join(', ')}.`)
  }
}

/** Generate a key pair. Returns PEM text: the private key and its public half. */
export function mlKemKeygen(parameterSet = 'ML-KEM-768'): { privateKey: string; publicKey: string } {
  requireMlKem(parameterSet)
  const privateKey = execFileSync('openssl', ['genpkey', '-algorithm', parameterSet], {
    encoding: 'utf-8',
    timeout: 20_000,
  })
  const publicKey = execFileSync('openssl', ['pkey', '-pubout'], {
    input: privateKey,
    encoding: 'utf-8',
    timeout: 20_000,
  })
  return { privateKey, publicKey }
}

/**
 * Encapsulate against a public key: the ciphertext goes to the peer, the shared
 * secret stays here. Both are base64 so they survive JSON.
 */
export function mlKemEncapsulate(publicKeyPem: string): { ciphertext: string; sharedSecret: string } {
  requireMlKem('ML-KEM-768')
  const directory = mkScratch()
  try {
    writeFileSync(join(directory, 'pub.pem'), publicKeyPem, { mode: 0o600 })
    execFileSync(
      'openssl',
      ['pkeyutl', '-encap', '-inkey', join(directory, 'pub.pem'), '-pubin', '-out', join(directory, 'ct.bin'), '-secret', join(directory, 'ss.bin')],
      { timeout: 20_000 },
    )
    return {
      ciphertext: readFileSync(join(directory, 'ct.bin')).toString('base64'),
      sharedSecret: readFileSync(join(directory, 'ss.bin')).toString('base64'),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Decapsulate with the private key: recovers the same shared secret. */
export function mlKemDecapsulate(privateKeyPem: string, ciphertextBase64: string): { sharedSecret: string } {
  requireMlKem('ML-KEM-768')
  const directory = mkScratch()
  try {
    writeFileSync(join(directory, 'key.pem'), privateKeyPem, { mode: 0o600 })
    writeFileSync(join(directory, 'ct.bin'), Buffer.from(ciphertextBase64, 'base64'), { mode: 0o600 })
    execFileSync(
      'openssl',
      ['pkeyutl', '-decap', '-inkey', join(directory, 'key.pem'), '-in', join(directory, 'ct.bin'), '-out', join(directory, 'ss.bin')],
      { timeout: 20_000 },
    )
    return { sharedSecret: readFileSync(join(directory, 'ss.bin')).toString('base64') }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** A private directory per operation: key material never sits in a predictable path. */
function mkScratch(): string {
  const directory = mkdtempSync(join(tmpdir(), 'cmdr-pqc-'))
  return directory
}

