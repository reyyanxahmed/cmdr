/**
 * crypto — the primitives a security task actually needs, with PQC where it works.
 *
 * Everything here is local: no provider, no network beyond an optional TLS probe.
 * The actions are the ones an operator reaches for during a review or a red-team
 * engagement — hash a blob, verify a signature, check what a host negotiates,
 * wrap a secret for a post-quantum peer — rather than a menu of every algorithm
 * Node happens to link.
 */

import { createHash, createHmac, generateKeyPairSync, randomBytes, sign, verify, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { defineTool } from '../tools/registry.js'
import { mlKemDecapsulate, mlKemEncapsulate, mlKemKeygen, pqcCapabilities, probeTls } from './pqc.js'
import { mlDsaKeygen, mlDsaSign, mlDsaVerify, ML_DSA_ALGORITHMS } from './ml-dsa.js'

const HASHES = ['sha256', 'sha384', 'sha512', 'sha3-256', 'sha3-512', 'blake2b512', 'blake2s256'] as const

function hex(buffer: Buffer): string {
  return buffer.toString('hex')
}

/** Constant-time comparison, so a verification loop cannot be timed. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf-8')
  const right = Buffer.from(b, 'utf-8')
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export const cryptoTool = defineTool({
  name: 'crypto',
  description:
    'Local cryptography for security work: hashes, HMACs, signatures, TLS posture probes, ML-KEM key ' +
    'encapsulation and ML-DSA signatures. ' +
    'action=pqc reports what this machine can do (hybrid TLS, ML-KEM, ML-DSA); ' +
    'action=tls_probe reads the negotiated group and certificate off a live handshake; ' +
    'action=mlkem_* moves a post-quantum shared secret; ' +
    'action=mldsa_* signs and verifies with FIPS 204 through the OpenSSL binary. ' +
    'Nothing leaves the machine except a TLS probe you asked for.',

  inputSchema: z.object({
    action: z.enum([
      'hash', 'hmac', 'random', 'sign', 'verify',
      'tls_probe', 'pqc', 'mlkem_keygen', 'mlkem_encaps', 'mlkem_decaps',
      'mldsa_keygen', 'mldsa_sign', 'mldsa_verify',
    ]),
    algorithm: z.string().optional().describe(`For hash/hmac: one of ${HASHES.join(', ')}. Default sha256.`),
    data: z.string().optional().describe('Input text, or base64 when encoding=base64.'),
    encoding: z.enum(['utf8', 'base64', 'hex']).optional().describe('How to read data. Default utf8.'),
    key: z.string().optional().describe('For hmac: the secret. For verify: the public key (PEM).'),
    host: z.string().optional().describe('For tls_probe: hostname.'),
    port: z.number().optional().describe('For tls_probe: port, default 443.'),
    bytes: z.number().optional().describe('For random: how many bytes, default 32.'),
    parameterSet: z.enum(['ML-KEM-512', 'ML-KEM-768', 'ML-KEM-1024']).optional().describe('For mlkem_keygen.'),
    privateKey: z.string().optional().describe('For mlkem_decaps: private key (PEM).'),
    publicKey: z.string().optional().describe('For mlkem_encaps: public key (PEM).'),
    ciphertext: z.string().optional().describe('For mlkem_decaps: base64 ciphertext.'),
    signature: z.string().optional().describe('For mldsa_verify: base64 signature.'),
    mldsaAlgorithm: z.enum(['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']).optional()
      .describe('For mldsa_keygen: parameter set. Default ML-DSA-65.'),
  }),

  execute: async (input) => {
    const decode = (): Buffer => {
      const raw = input.data ?? ''
      if (input.encoding === 'base64') return Buffer.from(raw, 'base64')
      if (input.encoding === 'hex') return Buffer.from(raw, 'hex')
      return Buffer.from(raw, 'utf-8')
    }

    switch (input.action) {
      case 'hash': {
        const algorithm = (input.algorithm ?? 'sha256') as (typeof HASHES)[number]
        if (!HASHES.includes(algorithm)) {
          return { data: `Unknown hash "${algorithm}". Use one of ${HASHES.join(', ')}.`, isError: true }
        }
        const digest = createHash(algorithm).update(decode()).digest()
        return { data: `${algorithm} ${hex(digest)}` }
      }

      case 'hmac': {
        if (!input.key) return { data: 'hmac needs a key.', isError: true }
        const algorithm = (input.algorithm ?? 'sha256') as (typeof HASHES)[number]
        if (!HASHES.includes(algorithm)) {
          return { data: `Unknown hash "${algorithm}". Use one of ${HASHES.join(', ')}.`, isError: true }
        }
        const mac = createHmac(algorithm, input.key).update(decode()).digest()
        return { data: `hmac-${algorithm} ${hex(mac)}` }
      }

      case 'random': {
        const bytes = Math.min(Math.max(input.bytes ?? 32, 1), 4096)
        return { data: `${bytes} bytes: ${randomBytes(bytes).toString('base64')}` }
      }

      case 'sign': {
        if (!input.data) return { data: 'sign needs data.', isError: true }
        const { privateKey } = generateKeyPairSync('ed25519')
        const signature = sign(null, Buffer.from(input.data, 'utf-8'), privateKey)
        const publicKey = privateKey.export({ type: 'spki', format: 'pem' }).toString()
        return {
          data: `ed25519 signature (base64):\n${signature.toString('base64')}\n\npublic key for verification:\n${publicKey}`,
        }
      }

      case 'verify': {
        if (!input.key || !input.data || !input.algorithm) {
          return { data: 'verify needs key (PEM public key), data and algorithm (the base64 signature).', isError: true }
        }
        try {
          const ok = verify(null, Buffer.from(input.data, 'utf-8'), input.key, Buffer.from(input.algorithm, 'base64'))
          return { data: ok ? 'valid' : 'invalid', isError: !ok }
        } catch (error) {
          return { data: `verify failed: ${error instanceof Error ? error.message : String(error)}`, isError: true }
        }
      }

      case 'pqc': {
        const capabilities = pqcCapabilities()
        const lines = [
          `node              ${capabilities.node}`,
          `openssl (library) ${capabilities.opensslLibrary}`,
          `openssl (binary)  ${capabilities.opensslBinary ?? 'not found'}`,
          `ML-KEM API        ${capabilities.mlKemApi ? 'yes' : 'no'}`,
          `hybrid TLS group  ${capabilities.hybridTlsGroup ? 'offered' : 'not offered by this runtime'}`,
          `ML-KEM via binary ${capabilities.mlKemCli ? capabilities.mlKemParameterSets.join(', ') : 'no'}`,
          `ML-DSA via binary ${capabilities.mlDsaParameterSets.length > 0 ? capabilities.mlDsaParameterSets.join(', ') : 'no'}`,
          `signatures        ${capabilities.signatures.join(', ')}`,
          '',
          capabilities.verdict,
        ]
        return { data: lines.join('\n') }
      }

      case 'tls_probe': {
        if (!input.host) return { data: 'tls_probe needs a host.', isError: true }
        const probe = await probeTls(input.host, input.port ?? 443)
        if (!probe.ok) {
          return { data: `${probe.host}:${probe.port} — ${probe.error ?? 'handshake failed'}`, isError: true }
        }
        const lines = [
          `${probe.host}:${probe.port}`,
          `  protocol      ${probe.protocol ?? 'unknown'}`,
          `  cipher        ${probe.cipher ?? 'unknown'}`,
          `  key exchange  ${probe.group ?? 'unknown'}${probe.postQuantum ? ' (hybrid post-quantum)' : ''}`,
          `  ${probe.note}`,
        ]
        if (probe.certificate) {
          lines.push(
            `  subject       ${probe.certificate.subject}`,
            `  issuer        ${probe.certificate.issuer}`,
            `  valid to      ${probe.certificate.validTo} (${probe.certificate.daysRemaining} days)`,
            `  fingerprint   ${probe.certificate.fingerprint256}`,
          )
        }
        return { data: lines.join('\n'), isError: probe.certificate ? probe.certificate.daysRemaining < 0 : false }
      }

      case 'mlkem_keygen': {
        const parameterSet = input.parameterSet ?? 'ML-KEM-768'
        try {
          const keys = mlKemKeygen(parameterSet)
          return { data: `${parameterSet} key pair\n\nprivate:\n${keys.privateKey}\npublic:\n${keys.publicKey}` }
        } catch (error) {
          return { data: error instanceof Error ? error.message : String(error), isError: true }
        }
      }

      case 'mlkem_encaps': {
        if (!input.publicKey) return { data: 'mlkem_encaps needs publicKey (PEM).', isError: true }
        try {
          const result = mlKemEncapsulate(input.publicKey)
          return {
            data: `ciphertext (base64):\n${result.ciphertext}\n\nshared secret (base64):\n${result.sharedSecret}\n\nSend the ciphertext; keep the secret.`,
          }
        } catch (error) {
          return { data: error instanceof Error ? error.message : String(error), isError: true }
        }
      }

      case 'mlkem_decaps': {
        if (!input.privateKey || !input.ciphertext) {
          return { data: 'mlkem_decaps needs privateKey (PEM) and ciphertext (base64).', isError: true }
        }
        try {
          const result = mlKemDecapsulate(input.privateKey, input.ciphertext)
          return { data: `shared secret (base64):\n${result.sharedSecret}` }
        } catch (error) {
          return { data: error instanceof Error ? error.message : String(error), isError: true }
        }
      }

      case 'mldsa_keygen': {
        const algorithm = input.mldsaAlgorithm ?? 'ML-DSA-65'
        if (!ML_DSA_ALGORITHMS.includes(algorithm)) {
          return { data: `Unknown parameter set "${algorithm}". Use ${ML_DSA_ALGORITHMS.join(', ')}.`, isError: true }
        }
        try {
          const keys = mlDsaKeygen(algorithm)
          return { data: `${algorithm} key pair\n\nprivate:\n${keys.privateKey}\npublic:\n${keys.publicKey}` }
        } catch (error) {
          return { data: error instanceof Error ? error.message : String(error), isError: true }
        }
      }

      case 'mldsa_sign': {
        if (!input.privateKey) return { data: 'mldsa_sign needs privateKey (PEM).', isError: true }
        if (!input.data) return { data: 'mldsa_sign needs data.', isError: true }
        try {
          const signature = mlDsaSign(input.privateKey, decode())
          return { data: `signature (base64):\n${signature.toString('base64')}` }
        } catch (error) {
          return { data: error instanceof Error ? error.message : String(error), isError: true }
        }
      }

      case 'mldsa_verify': {
        if (!input.key) return { data: 'mldsa_verify needs key (PEM public key).', isError: true }
        if (!input.data) return { data: 'mldsa_verify needs data.', isError: true }
        if (!input.signature) return { data: 'mldsa_verify needs signature (base64).', isError: true }
        try {
          const ok = mlDsaVerify(input.key, decode(), Buffer.from(input.signature, 'base64'))
          return { data: ok ? 'valid' : 'invalid', isError: !ok }
        } catch (error) {
          return { data: `verify failed: ${error instanceof Error ? error.message : String(error)}`, isError: true }
        }
      }

      default:
        return { data: `Unknown action: ${String(input.action)}`, isError: true }
    }
  },
})

/** Constant-time string comparison, for callers that compare tokens or MACs. */
export function constantTimeEquals(a: string, b: string): boolean {
  return safeEqual(a, b)
}
