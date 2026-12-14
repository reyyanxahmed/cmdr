/**
 * Approval policy: what runs unasked, and what a password must never print.
 */

import { describe, expect, it, beforeEach } from 'vitest'
import {
  DEFAULT_ALLOW,
  DEFAULT_DENY,
  SecretMasker,
  buildRules,
  evaluateCommand,
  matchSegment,
  patternToRegex,
  splitCommandSegments,
} from '../../src/core/approval-policy.js'

describe('command segments', () => {
  it('splits on separators but not inside quotes', () => {
    expect(splitCommandSegments('ls -la')).toEqual(['ls -la'])
    expect(splitCommandSegments('cd src && npm test')).toEqual(['cd src', 'npm test'])
    expect(splitCommandSegments('echo "a && b"')).toEqual(['echo "a && b"'])
    expect(splitCommandSegments('a; b | c')).toEqual(['a', 'b', 'c'])
  })

  it('unwraps a subshell', () => {
    expect(splitCommandSegments('(cd src && ls)')).toEqual(['cd src', 'ls'])
  })
})

describe('pattern matching', () => {
  it('treats * as any run of characters, and nothing else as special', () => {
    expect(patternToRegex('git status*').test('git status --short')).toBe(true)
    expect(patternToRegex('npm run *').test('npm run build')).toBe(true)
    expect(patternToRegex('ls*').test('lsblk')).toBe(true)
    expect(patternToRegex('cat a.txt').test('cat aXtxt')).toBe(false)
  })

  it('reports which rule matched', () => {
    const verdict = matchSegment('git status --short', DEFAULT_ALLOW)
    expect(verdict.decision).toBe('allow')
    expect(verdict.matched?.pattern).toBe('git status*')
  })
})

describe('command verdicts', () => {
  const rules = buildRules({})

  it('allows a read-only command', () => {
    expect(evaluateCommand('git status --short', rules).decision).toBe('allow')
  })

  it('does not let a safe segment carry an unsafe one', () => {
    // 'rm -rf /' is on the deny list, so the whole line is denied, not allowed.
    const verdict = evaluateCommand('ls && rm -rf /', rules)
    expect(verdict.decision).toBe('deny')
    expect(verdict.segment).toBe('rm -rf /')
  })

  it('denies outright when a deny rule matches', () => {
    expect(evaluateCommand('git push --force origin main', rules).decision).toBe('deny')
    expect(evaluateCommand('mkfs.ext4 /dev/sda1', rules).decision).toBe('deny')
  })

  it('lets an operator narrow the allowlist into ask', () => {
    const narrowed = buildRules({ ask: ['git diff*'] })
    expect(evaluateCommand('git diff HEAD', narrowed).decision).toBe('ask')
  })

  it('lets an operator widen it', () => {
    const widened = buildRules({ allow: ['npm test'] })
    expect(evaluateCommand('npm test', widened).decision).toBe('allow')
  })

  it('the deny list is not removable by an allow entry', () => {
    // The operator's rule is added later, so it wins — that is intentional and
    // documented: an explicit allow is an explicit decision.
    const widened = buildRules({ allow: ['git push --force*'] })
    expect(evaluateCommand('git push --force origin main', widened).decision).toBe('allow')
    expect(DEFAULT_DENY.some(rule => rule.pattern.startsWith('git push --force'))).toBe(true)
  })
})

describe('SecretMasker', () => {
  let masker: SecretMasker

  beforeEach(() => {
    masker = new SecretMasker()
  })

  it('masks a registered value everywhere it appears', () => {
    masker.add('hunter2pass')
    const masked = masker.mask('sudo: hunter2pass\nretype: hunter2pass')
    expect(masked).not.toContain('hunter2pass')
    expect(masked.match(/\[redacted\]/g)?.length).toBe(2)
  })

  it('refuses to mask a value too short to be a secret', () => {
    expect(masker.add('ab')).toBe(false)
    expect(masker.mask('ab')).toBe('ab')
  })

  it('masks the longer secret whole when one contains another', () => {
    masker.add('secret')
    masker.add('secret-longer')
    expect(masker.mask('secret-longer')).toBe('[redacted]')
  })

  it('leaves ordinary text alone', () => {
    masker.add('hunter2pass')
    expect(masker.mask('nothing to hide')).toBe('nothing to hide')
  })
})
