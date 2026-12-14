/**
 * The brand graphics are the banner, not a redraw of it: every visible cell in
 * the grid becomes one path per glyph, and the names are cmdr-*.
 */

import { describe, expect, it } from 'vitest'
import {
  composeGlyphs,
  loadFont,
  parseBanner,
  renderAssets,
  renderFaviconSvg,
  renderMarkSvg,
  renderWordmarkSvg,
  splitGlyphs,
  type GlyphFont,
} from '../../src/brand/assets.js'

const banner = [
  '█ ██',
  '█ ██',
  '█ ██',
].join('\n')

const font: GlyphFont = loadFont({
  ascent: 8,
  lineHeight: 10,
  cellWidth: 8,
  glyphs: {
    '█': { path: 'M0 0H8V8H0Z', advance: 8 },
    ' ': { path: '', advance: 8 },
  },
})

describe('brand assets', () => {
  it('parses the banner and rejects an unknown character', () => {
    const grid = parseBanner(`${banner}\n`)
    expect(grid.width).toBe(4)
    expect(grid.height).toBe(3)
    expect(() => parseBanner('█x█')).toThrow(/Unknown banner character/)
    expect(() => parseBanner('')).toThrow(/empty/)
  })

  it('finds the letter groups', () => {
    const grid = parseBanner(banner)
    expect(splitGlyphs(grid)).toEqual([
      { start: 0, end: 0 },
      { start: 2, end: 3 },
    ])
  })

  it('renders one path per visible cell, flipped to SVG’s y axis', () => {
    const grid = parseBanner(banner)
    const paths = composeGlyphs(grid, font)
    expect(paths).toHaveLength(9)
    expect(paths[0]).toBe('<path d="M0 0H8V8H0Z" transform="translate(0 8) scale(1 -1)"/>')
    expect(paths.every(path => path.includes('scale(1 -1)'))).toBe(true)
  })

  it('renders the wordmark, the mark and the favicon', () => {
    const grid = parseBanner(banner)
    const assets = renderAssets(grid, font)
    expect(assets.map(asset => asset.name)).toEqual([
      'cmdr-banner.svg',
      'cmdr-mark.svg',
      'cmdr-favicon.svg',
    ])

    for (const asset of assets) {
      expect(asset.content.startsWith('<svg')).toBe(true)
      expect(asset.content).toContain('aria-label="cmdr"')
      expect(asset.content.endsWith('</svg>\n')).toBe(true)
    }

    expect(renderWordmarkSvg(grid, font)).toContain('viewBox="0 0 32 30"')
    expect(renderMarkSvg(grid, font)).toContain('width="512"')
    expect(renderFaviconSvg(grid, font)).toContain('width="64"')
  })

  it('is deterministic', () => {
    const grid = parseBanner(banner)
    expect(renderWordmarkSvg(grid, font)).toBe(renderWordmarkSvg(grid, font))
  })

  it('refuses a glyph without an outline instead of drawing a hole', () => {
    const grid = parseBanner('█')
    expect(() => composeGlyphs(grid, loadFont({ ascent: 0, lineHeight: 1, cellWidth: 1, glyphs: {} })))
      .toThrow(/No outline/)
  })
})
