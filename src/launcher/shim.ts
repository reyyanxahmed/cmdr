/**
 * The `cmdr` command for programs that do not inherit your shell's PATH.
 *
 * The desktop app, launched from the Dock or Finder, gets a bare PATH (/usr/bin:/bin:…), so it
 * cannot find an npm-installed `cmdr`. It looks for a published launcher at `$CMDR_HOME/bin/cmdr`
 * instead and trusts the install directory that launcher reports. This module publishes that
 * launcher: a two-line shell script that runs this launcher with absolute paths. It is rewritten
 * whenever cmdr runs and its contents changed (a new Node, a moved install), and never touched
 * otherwise.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

/** A `node` path that survives Node upgrades: a PATH entry that resolves to this Node, else this Node. */
export function stableNode(execPath: string = process.execPath, pathEnv: string = process.env.PATH ?? ''): string {
  let real: string
  try {
    real = realpathSync(execPath)
  } catch {
    return execPath
  }
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, 'node')
    try {
      if (realpathSync(candidate) === real) return candidate
    } catch {
      // not here
    }
  }
  return execPath
}

const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`

export function shimScript(node: string, entry: string): string {
  return [
    '#!/bin/sh',
    "# cmdr's launcher, for programs that do not inherit your shell's PATH (the desktop app).",
    '# Written by cmdr (npm); rewritten when cmdr runs and this changed.',
    `exec ${quote(node)} ${quote(entry)} "$@"`,
    '',
  ].join('\n')
}

/** Publish `$home/bin/cmdr` running `entry` with `node`; returns its path, or null where not applicable. */
export function publishShim(home: string, entry: string, node: string = stableNode()): string | null {
  if (process.platform === 'win32' || !existsSync(entry)) return null
  const target = join(home, 'bin', 'cmdr')
  const script = shimScript(node, entry)
  try {
    if (readFileSync(target, 'utf8') === script) return target
  } catch {
    // missing or unreadable: write it
  }
  mkdirSync(join(home, 'bin'), { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  writeFileSync(tmp, script, { mode: 0o755 })
  renameSync(tmp, target)
  return target
}
