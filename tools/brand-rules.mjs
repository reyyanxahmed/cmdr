/**
 * What the brand guard looks for, shared by tools/brand-check.mjs and the brand-guard test.
 *
 * The upstream token may survive only where it is not branding — the spans that
 * tools/brand-exemptions.json protects (URLs and slugs of upstream infrastructure and
 * third-party repositories, Nous model names, ...), which tools/rebrand.py leaves untouched
 * for the same reason. Upstream's mark (the caduceus glyph) is guarded too.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const TOKEN = ['her', 'mes'].join('')
export const TOKEN_PATTERN = new RegExp(TOKEN, 'i')
/** Registry model tags: the token immediately followed by a version, e.g. 3:8b. */
export const MODEL_TAG_PATTERN = new RegExp(`${TOKEN}\\d+(?::[\\w.-]+)?`, 'gi')

/** Upstream marks that are not text: each swapped by the rebrand. */
export function markPatterns(root) {
  const data = JSON.parse(readFileSync(join(root, 'tools', 'brand-exemptions.json'), 'utf-8'))
  return (data.glyphs ?? []).map(g => g.from)
}

export function protectPatterns(root) {
  const data = JSON.parse(readFileSync(join(root, 'tools', 'brand-exemptions.json'), 'utf-8'))
  return data.protect.map(rule => ({
    name: rule.name,
    regex: new RegExp(rule.pattern.replaceAll('{T}', TOKEN), 'gi'),
    onlyIfContainsToken: Boolean(rule.onlyIfContainsToken),
    unless: rule.unless ? new RegExp(rule.unless, 'i') : null,
  }))
}

/** The line with every protected span blanked out. */
export function stripProtected(line, protect) {
  let out = line.replace(MODEL_TAG_PATTERN, '')
  for (const rule of protect) {
    out = out.replace(rule.regex, match =>
      (rule.onlyIfContainsToken && !TOKEN_PATTERN.test(match)) || rule.unless?.test(match)
        ? match : ' '.repeat(match.length))
  }
  return out
}

/** 1-based line numbers that still carry the token or an upstream mark. */
export function offendingLines(text, protect, marks) {
  const hits = []
  text.split('\n').forEach((line, index) => {
    if (marks.some(mark => line.includes(mark))) { hits.push(index + 1); return }
    if (!TOKEN_PATTERN.test(line)) return
    if (TOKEN_PATTERN.test(stripProtected(line, protect))) hits.push(index + 1)
  })
  return hits
}

/** Licence files under the vendored engine travel byte-for-byte (MIT), like vendor/engine/LICENSE. */
export function isVendoredLicence(path) {
  return path.startsWith('vendor/engine/') && /(^|\/)(LICEN[CS]E|COPYING|NOTICE)(\.[a-z]+)?$/i.test(path)
}
