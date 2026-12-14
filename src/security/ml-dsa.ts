/**
 * ML-DSA — post-quantum signatures through the OpenSSL binary.
 *
 * Node exposes no ML-DSA API in 22/24, but OpenSSL 3.5+ carries FIPS 204 as a
 * provider algorithm. The binary is therefore the transport: keys are PEM, the
 * message is signed as-is (`pkeyutl -rawin`, no prehash), and the signature is
 * the raw FIPS 204 blob. Nothing is simulated: when the binary cannot do it,
 * this module says so and the caller reports it as unavailable.
 */

import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

export const ML_DSA_ALGORITHMS = ['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87'] as const
export type MlDsaAlgorithm = (typeof ML_DSA_ALGORITHMS)[number]

/** Run openssl in a throwaway directory; the directory is always removed. */
function inTemp<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'cmdr-mldsa-'))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function openssl(args: string[], input?: string): Buffer {
  return execFileSync('openssl', args, {
    encoding: 'buffer',
    timeout: 20_000,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

/** Which ML-DSA parameter sets the binary advertises. Empty when it has none. */
export function mlDsaAlgorithms(): MlDsaAlgorithm[] {
  try {
    const out = execFileSync('openssl', ['list', '-signature-algorithms'], { encoding: 'utf-8', timeout: 10_000 })
    const found: MlDsaAlgorithm[] = []
    for (const algorithm of ML_DSA_ALGORITHMS) {
      if (out.toUpperCase().includes(algorithm.toUpperCase())) found.push(algorithm)
    }
    return found
  } catch {
    return []
  }
}

export interface MlDsaKeyPair {
  algorithm: MlDsaAlgorithm
  privateKey: string
  publicKey: string
}

/** Generate a key pair. Throws when the binary has no ML-DSA provider. */
export function mlDsaKeygen(algorithm: MlDsaAlgorithm = 'ML-DSA-65'): MlDsaKeyPair {
  if (!mlDsaAlgorithms().includes(algorithm)) {
    throw new Error(`openssl does not advertise ${algorithm}; ML-DSA signatures are unavailable.`)
  }

  return inTemp((dir) => {
    const keyPath = join(dir, 'key.pem')
    const pubPath = join(dir, 'pub.pem')
    openssl(['genpkey', '-algorithm', algorithm, '-out', keyPath])
    openssl(['pkey', '-in', keyPath, '-pubout', '-out', pubPath])
    return {
      algorithm,
      privateKey: readFileSync(keyPath, 'utf-8'),
      publicKey: readFileSync(pubPath, 'utf-8'),
    }
  })
}

/** Sign a message. The message is signed directly; ML-DSA hashes internally. */
export function mlDsaSign(privateKey: string, message: Buffer): Buffer {
  return inTemp((dir) => {
    const keyPath = join(dir, 'key.pem')
    const messagePath = join(dir, 'message.bin')
    const signaturePath = join(dir, 'signature.bin')
    writeFileSync(keyPath, privateKey, { mode: 0o600 })
    writeFileSync(messagePath, message)
    openssl(['pkeyutl', '-sign', '-inkey', keyPath, '-rawin', '-in', messagePath, '-out', signaturePath])
    return readFileSync(signaturePath)
  })
}

/** Verify a signature. Returns false for a bad signature, throws for a bad key. */
export function mlDsaVerify(publicKey: string, message: Buffer, signature: Buffer): boolean {
  return inTemp((dir) => {
    const keyPath = join(dir, 'pub.pem')
    const messagePath = join(dir, 'message.bin')
    const signaturePath = join(dir, 'signature.bin')
    writeFileSync(keyPath, publicKey)
    writeFileSync(messagePath, message)
    writeFileSync(signaturePath, signature)
    try {
      const out = execFileSync(
        'openssl',
        ['pkeyutl', '-verify', '-pubin', '-inkey', keyPath, '-rawin', '-in', messagePath, '-sigfile', signaturePath],
        { encoding: 'utf-8', timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      return /Verified Successfully/i.test(out)
    } catch (error) {
      // A failed verification exits non-zero; anything else is a real error.
      const stderr = (error as { stderr?: Buffer | string }).stderr?.toString() ?? ''
      if (/verification fail|signature failure|bad signature|invalid/i.test(stderr)) return false
      if (error instanceof Error && /non-zero/i.test(error.message)) return false
      throw error
    }
  })
}
