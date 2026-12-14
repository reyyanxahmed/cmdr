/**
 * ML-DSA signatures — a round trip through the OpenSSL binary, and a refusal
 * when the binary has no FIPS 204 support. Nothing is simulated.
 */

import { describe, expect, it } from 'vitest'
import { ML_DSA_ALGORITHMS, mlDsaAlgorithms, mlDsaKeygen, mlDsaSign, mlDsaVerify } from '../../src/security/ml-dsa.js'

const available = mlDsaAlgorithms().length > 0

describe('ML-DSA', () => {
  it('reports only parameter sets the binary advertises', () => {
    const algorithms = mlDsaAlgorithms()
    for (const algorithm of algorithms) expect(ML_DSA_ALGORITHMS).toContain(algorithm)
    expect(Array.isArray(algorithms)).toBe(true)
  })

  it.skipIf(!available)('signs and verifies a message', () => {
    const keys = mlDsaKeygen('ML-DSA-44')
    expect(keys.privateKey).toContain('PRIVATE KEY')
    expect(keys.publicKey).toContain('PUBLIC KEY')

    const message = Buffer.from('cmdr: post-quantum check', 'utf-8')
    const signature = mlDsaSign(keys.privateKey, message)
    expect(signature.length).toBeGreaterThan(1000)
    expect(mlDsaVerify(keys.publicKey, message, signature)).toBe(true)
  })

  it.skipIf(!available)('refuses a tampered message and a tampered signature', () => {
    const keys = mlDsaKeygen('ML-DSA-44')
    const message = Buffer.from('the real message', 'utf-8')
    const signature = mlDsaSign(keys.privateKey, message)

    expect(mlDsaVerify(keys.publicKey, Buffer.from('another message', 'utf-8'), signature)).toBe(false)

    const tampered = Buffer.from(signature)
    tampered[0] ^= 0xff
    expect(mlDsaVerify(keys.publicKey, message, tampered)).toBe(false)
  })

  it('names the missing algorithm instead of faking a key pair', () => {
    if (available) {
      const keys = mlDsaKeygen('ML-DSA-87')
      expect(keys.algorithm).toBe('ML-DSA-87')
    } else {
      expect(() => mlDsaKeygen('ML-DSA-65')).toThrow(/ML-DSA/)
    }
  })
})
