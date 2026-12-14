/**
 * Update channels — the small, testable half of desktop auto-update.
 *
 * The Electron shell owns the download and the install; this owns the answers
 * that can be wrong quietly: which channel a version belongs to, whether a
 * check is due, and whether a version is newer. Nothing here installs.
 */

/** `1.4.0-beta.2` is a beta; `1.4.0` is stable. */
export function releaseChannel(version: string): 'stable' | 'beta' {
  return /-[A-Za-z]/.test(version.replace(/^v/, '')) ? 'beta' : 'stable'
}

/** Compare two semver versions; a prerelease sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string): { parts: number[]; prerelease: string | null } => {
    const clean = value.replace(/^v/, '')
    const [core, prerelease] = clean.split('-', 2)
    const parts = core.split('.').map(part => Number.parseInt(part, 10) || 0)
    return { parts: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0], prerelease: prerelease ?? null }
  }

  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < 3; index++) {
    if (left.parts[index] !== right.parts[index]) return left.parts[index] - right.parts[index]
  }

  if (left.prerelease === right.prerelease) return 0
  if (left.prerelease === null) return 1
  if (right.prerelease === null) return -1

  const leftParts = left.prerelease.split('.')
  const rightParts = right.prerelease.split('.')
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index++) {
    const a = leftParts[index]
    const b = rightParts[index]
    if (a === undefined) return -1
    if (b === undefined) return 1
    const aNumber = Number.parseInt(a, 10)
    const bNumber = Number.parseInt(b, 10)
    const aNumeric = !Number.isNaN(aNumber) && String(aNumber) === a
    const bNumeric = !Number.isNaN(bNumber) && String(bNumber) === b
    if (aNumeric && bNumeric && aNumber !== bNumber) return aNumber - bNumber
    if (a !== b) return a < b ? -1 : 1
  }
  return 0
}

export function isNewerVersion(current: string, candidate: string): boolean {
  return compareVersions(candidate, current) > 0
}

/** A beta build checks the beta channel; a stable build checks stable. */
export function channelForVersion(version: string): 'stable' | 'beta' {
  return releaseChannel(version)
}

/** Whether an update check is due, given the last check and the interval. */
export function shouldCheckNow(lastCheck: string | null, now: Date = new Date(), intervalHours = 6): boolean {
  if (!lastCheck) return true
  const previous = Date.parse(lastCheck)
  if (Number.isNaN(previous)) return true
  return now.getTime() - previous >= intervalHours * 3_600_000
}
