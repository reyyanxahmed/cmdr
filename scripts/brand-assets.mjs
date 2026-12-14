#!/usr/bin/env node

/**
 * cmdr brand assets — write the banner, the mark and the favicon.
 *
 * The work is in src/brand/assets.ts; this only reads the source files and
 * writes the output, so it needs the build (npm run assets builds first).
 *
 * Usage: npm run assets [-- --check]
 * `--check` writes nothing and exits 1 when a file on disk is stale.
 */

import { readFile, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { existsSync } from 'fs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ASSETS = join(ROOT, 'assets')
const MODULE = join(ROOT, 'dist', 'src', 'brand', 'assets.js')

if (!existsSync(MODULE)) {
  console.error('dist/src/brand/assets.js is missing. Run: npm run build')
  process.exit(1)
}

const { loadFont, parseBanner, renderAssets } = await import(MODULE)

const check = process.argv.includes('--check')
const grid = parseBanner(await readFile(join(ASSETS, 'cmdr-banner.txt'), 'utf-8'))
const font = loadFont(JSON.parse(await readFile(join(ASSETS, 'cmdr-glyphs.json'), 'utf-8')))

let stale = 0
for (const asset of renderAssets(grid, font)) {
  const path = join(ASSETS, asset.name)
  if (check) {
    let current = null
    try {
      current = await readFile(path, 'utf-8')
    } catch {
      current = null
    }
    if (current !== asset.content) {
      console.error(`stale: assets/${asset.name}`)
      stale++
    }
    continue
  }
  await writeFile(path, asset.content, 'utf-8')
  console.log(`wrote assets/${asset.name}`)
}

if (check && stale > 0) {
  console.error('Run: npm run assets')
  process.exit(1)
}
