#!/usr/bin/env node
/**
 * cmdr — the persistent special agent for your terminal.
 *
 * This is the launcher: it prepares the engine's runtime (once per version) and hands the command
 * line to the engine. See src/launcher/index.ts.
 */

const [major] = process.versions.node.split('.').map(Number)
if (major < 20) {
  process.stderr.write(`cmdr needs Node.js 20 or newer (this is ${process.versions.node}).\n`)
  process.exit(1)
}

const { main } = await import('../src/launcher/index.js')
process.exit(await main())
