#!/usr/bin/env node
/**
 * Write dist/desktop.json, the manifest `cmdr desktop` trusts: where this release's desktop app is
 * (its GitHub release asset) and its sha256, from dist/desktop/build.json (scripts/build-desktop.mjs).
 *
 *   node scripts/desktop-manifest.mjs [path/to/build.json]
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const build = JSON.parse(readFileSync(process.argv[2] ?? join(root, 'dist', 'desktop', 'build.json'), 'utf-8'))
if (build.version !== pkg.version) {
  throw new Error(`the desktop build is ${build.version}, the package is ${pkg.version}`)
}
const repo = String(pkg.repository?.url ?? pkg.repository ?? '')
  .replace(/^git\+/, '').replace(/\.git$/, '').replace(/^https:\/\/github\.com\//, '')
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`package.json repository is not a GitHub repo: ${repo}`)
const manifest = {
  version: pkg.version,
  app: 'Cmdr.app',
  platforms: {
    'darwin-arm64': {
      url: `https://github.com/${repo}/releases/download/v${pkg.version}/${build.file}`,
      sha256: build.sha256,
      size: build.size,
    },
  },
}
writeFileSync(join(root, 'dist', 'desktop.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`desktop-manifest: ${manifest.platforms['darwin-arm64'].url}`)
