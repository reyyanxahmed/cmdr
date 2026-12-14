/**
 * PQC support is only worth anything if it is reported honestly.
 *
 * These tests exercise the capability report, the TLS preference order, the
 * verdict logic, and ML-KEM through the OpenSSL binary when the machine has it.
 * They never claim a capability the runtime does not have.
 */

import { describe, expect, it } from 'vitest'
import { HYBRID_GROUPS, PQC_GROUPS, pqcCapabilities, probeTls, secureTlsOptions } from '../../src/security/pqc.js'
import { mlKemDecapsulate, mlKemEncapsulate, mlKemKeygen, PqcError } from '../../src/security/pqc.js'

describe('capabilities', () => {
  it('reports the runtime truthfully and consistently', () => {
    const first = pqcCapabilities()
    const second = pqcCapabilities(true)
    expect(second.node).toBe(process.version)
    expect(second.opensslLibrary).toBe(first.opensslLibrary)
    expect(typeof second.hybridTlsGroup).toBe('boolean')
    expect(typeof second.mlKemCli).toBe('boolean')
    expect(second.verdict.length).toBeGreaterThan(10)
  })

  it('does not claim an ML-KEM API that Node does not expose', () => {
    const capabilities = pqcCapabilities()
    const namespace = process.versions.node.split('.')[0]
    // Node 22 has no mlKem namespace; if this ever flips, the check must notice.
    if (Number(namespace) < 24) {
      expect(capabilities.mlKemApi).toBe(false)
    }
    expect(typeof capabilities.mlKemApi).toBe('boolean')
  })

  it('lists only parameter sets it can actually use', () => {
    const capabilities = pqcCapabilities()
    for (const set of capabilities.mlKemParameterSets) {
      expect(['ML-KEM-512', 'ML-KEM-768', 'ML-KEM-1024']).toContain(set)
    }
    if (!capabilities.mlKemCli) expect(capabilities.mlKemParameterSets).toEqual([])
  })
})

describe('TLS preference', () => {
  it('asks for TLS 1.3 and lists the groups in preference order', () => {
    const options = secureTlsOptions()
    expect(options.minVersion).toBe('TLSv1.3')
    const groups = String(options.ecdhCurve).split(':')
    const expected = pqcCapabilities().hybridTlsGroup ? [...PQC_GROUPS] : PQC_GROUPS.slice(2)
    expect(groups).toEqual(expected)
    expect(groups).toContain('X25519')
    expect(groups).toContain('P-256')
  })

  it('drops hybrid groups when the runtime cannot offer them', () => {
    const capabilities = pqcCapabilities()
    const groups = String(secureTlsOptions().ecdhCurve).split(':')
    if (!capabilities.hybridTlsGroup) {
      for (const hybrid of HYBRID_GROUPS) expect(groups).not.toContain(hybrid)
    } else {
      expect(groups[0]).toBe('X25519MLKEM768')
    }
  })

  it('lets a caller override pieces without losing the defaults', () => {
    const options = secureTlsOptions({ servername: 'example.test' })
    expect(options.servername).toBe('example.test')
    expect(options.minVersion).toBe('TLSv1.3')
  })
})

describe('probe', () => {
  it('fails cleanly for a host that cannot resolve', async () => {
    const probe = await probeTls('cmdr.invalid.example.test', 443, 2_000)
    expect(probe.ok).toBe(false)
    expect(probe.error).toBeTruthy()
    expect(probe.postQuantum).toBe(false)
  })
})

describe('ML-KEM through the OpenSSL binary', () => {
  const capabilities = pqcCapabilities()

  it.skipIf(!capabilities.mlKemCli)('generates a key pair whose halves are PEM', () => {
    const keys = mlKemKeygen('ML-KEM-768')
    expect(keys.privateKey).toContain('PRIVATE KEY')
    expect(keys.publicKey).toContain('PUBLIC KEY')
    expect(keys.publicKey.length).toBeGreaterThan(500)
  })

  it.skipIf(!capabilities.mlKemCli)('encapsulates and decapsulates to the same secret', () => {
    const keys = mlKemKeygen('ML-KEM-768')
    const { ciphertext, sharedSecret } = mlKemEncapsulate(keys.publicKey)
    const recovered = mlKemDecapsulate(keys.privateKey, ciphertext)
    expect(recovered.sharedSecret).toBe(sharedSecret)
    // 32-byte secret, base64.
    expect(Buffer.from(sharedSecret, 'base64')).toHaveLength(32)
  })

  it.skipIf(!capabilities.mlKemCli)('produces a different secret each time', () => {
    const keys = mlKemKeygen('ML-KEM-768')
    const first = mlKemEncapsulate(keys.publicKey)
    const second = mlKemEncapsulate(keys.publicKey)
    expect(first.sharedSecret).not.toBe(second.sharedSecret)
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it.skipIf(!capabilities.mlKemCli)('refuses an unknown parameter set', () => {
    expect(() => mlKemKeygen('ML-KEM-4096')).toThrow(PqcError)
  })

  it('says why when ML-KEM is unavailable, rather than failing silently', () => {
    if (capabilities.mlKemCli) return
    expect(() => mlKemKeygen()).toThrow(/ML-KEM is unavailable/)
  })
})
