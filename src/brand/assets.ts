/**
 * cmdr brand assets — the terminal banner, as real graphics.
 *
 * The banner in the README is box-drawing text. This module composes exactly
 * that text as SVG paths, using the outlines of the same font the terminal draws
 * (`assets/cmdr-glyphs.json`, extracted from Menlo Regular): `█` is a block,
 * `║`/`══` are the box strokes, `╔╗╚╝` are the corners. So the graphics and
 * the terminal are one wordmark, not two approximations of one.
 *
 * Nothing is fetched and nothing is invented: the shapes are the font's outlines.
 */

export const ACCENT = '#2dd4bf'
export const BACKGROUND = '#0f1216'

const GLYPH_CHARS = new Set(['█', '╔', '╗', '╚', '╝', '║', '═'])
const BLANK = ' '

export interface BannerGrid {
  lines: string[]
  width: number
  height: number
}

export interface GlyphData {
  path: string
  advance: number
}

export interface GlyphFont {
  source?: string
  unitsPerEm?: number
  ascent: number
  lineHeight: number
  cellWidth: number
  glyphs: Record<string, GlyphData>
}

export function parseBanner(text: string): BannerGrid {
  const lines = text.replace(/\r/g, '').split('\n')
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  if (lines.length === 0) throw new Error('The banner file is empty.')

  const width = Math.max(...lines.map(line => line.length))
  const padded = lines.map(line => line.padEnd(width, ' '))

  for (let row = 0; row < padded.length; row++) {
    for (let column = 0; column < width; column++) {
      const char = padded[row][column]
      if (char !== BLANK && !GLYPH_CHARS.has(char)) {
        throw new Error(`Unknown banner character "${char}" at ${row + 1}:${column + 1}.`)
      }
    }
  }

  return { lines: padded, width, height: lines.length }
}

/** Split the grid into letter groups on all-blank columns. */
export function splitGlyphs(grid: BannerGrid): { start: number; end: number }[] {
  const blank = new Set<number>()
  for (let column = 0; column < grid.width; column++) {
    const allBlank = grid.lines.every(line => line[column] === BLANK)
    if (allBlank) blank.add(column)
  }

  const glyphs: { start: number; end: number }[] = []
  let start: number | null = null
  for (let column = 0; column < grid.width; column++) {
    if (blank.has(column)) {
      if (start !== null) {
        glyphs.push({ start, end: column - 1 })
        start = null
      }
    } else if (start === null) {
      start = column
    }
  }
  if (start !== null) glyphs.push({ start, end: grid.width - 1 })
  return glyphs
}

/** Load the font data; exported so the tests need no files. */
export function loadFont(data: Omit<GlyphFont, 'glyphs'> & { glyphs: Record<string, GlyphData> }): GlyphFont {
  return {
    source: data.source,
    unitsPerEm: data.unitsPerEm,
    ascent: data.ascent,
    lineHeight: data.lineHeight,
    cellWidth: data.cellWidth,
    glyphs: data.glyphs,
  }
}

/**
 * Compose the grid as SVG path elements. The font's y axis points up and SVG's
 * points down, so each glyph is flipped around its baseline.
 */
export function composeGlyphs(
  grid: BannerGrid,
  font: GlyphFont,
  options: { fromColumn?: number; toColumn?: number } = {},
): string[] {
  const fromColumn = options.fromColumn ?? 0
  const toColumn = options.toColumn ?? grid.width - 1
  const paths: string[] = []

  for (let row = 0; row < grid.height; row++) {
    for (let column = fromColumn; column <= toColumn; column++) {
      const char = grid.lines[row][column]
      if (char === BLANK) continue
      const glyph = font.glyphs[char]
      if (!glyph || glyph.advance <= 0 || !glyph.path) throw new Error(`No outline for "${char}".`)

      const x = (column - fromColumn) * font.cellWidth
      const baseline = row * font.lineHeight + font.ascent
      paths.push(`<path d="${glyph.path}" transform="translate(${x} ${baseline}) scale(1 -1)"/>`)
    }
  }

  return paths
}

function wrap(
  width: number,
  height: number,
  body: string,
  background: boolean,
  radius: number,
  label: string,
  viewBox = `0 0 ${width} ${height}`,
): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" role="img" aria-label="${label}">`,
    background ? `<rect width="${width}" height="${height}" rx="${radius}" fill="${BACKGROUND}"/>` : null,
    `<g fill="${ACCENT}">${body}</g>`,
    '</svg>',
    '',
  ].filter(line => line !== null).join('\n')
}

/** The wordmark: the banner grid exactly as it appears in the terminal. */
export function renderWordmarkSvg(grid: BannerGrid, font: GlyphFont): string {
  const units = grid.width * font.cellWidth
  const unitsHeight = grid.height * font.lineHeight
  // A viewBox keeps the outlines exact; the size on screen is readable.
  const width = 520
  const height = Math.round((unitsHeight / units) * width)
  return wrap(
    width,
    height,
    composeGlyphs(grid, font).join(''),
    false,
    0,
    'cmdr',
    `0 0 ${units} ${unitsHeight}`,
  )
}

/** The square mark: the wordmark on the app's background, for a tile. */
export function renderMarkSvg(grid: BannerGrid, font: GlyphFont): string {
  const size = 512
  const padding = 36
  const innerWidth = grid.width * font.cellWidth
  const innerHeight = grid.height * font.lineHeight
  const scale = Math.min((size - padding * 2) / innerWidth, (size - padding * 2) / innerHeight)

  const glyphs = composeGlyphs(grid, font).join('')
  const left = (size - innerWidth * scale) / 2
  const top = (size - innerHeight * scale) / 2
  const body = `<g transform="translate(${left} ${top}) scale(${scale})">${glyphs}</g>`
  return wrap(size, size, body, true, 96, 'cmdr')
}

/** The favicon: the first letter, on a small tile. */
export function renderFaviconSvg(grid: BannerGrid, font: GlyphFont): string {
  const size = 64
  const first = splitGlyphs(grid)[0]
  const innerWidth = (first.end - first.start + 1) * font.cellWidth
  const innerHeight = grid.height * font.lineHeight
  const scale = Math.min((size - 12) / innerWidth, (size - 12) / innerHeight)

  const glyphs = composeGlyphs(grid, font, { fromColumn: first.start, toColumn: first.end }).join('')
  const left = (size - innerWidth * scale) / 2
  const top = (size - innerHeight * scale) / 2
  const body = `<g transform="translate(${left} ${top}) scale(${scale})">${glyphs}</g>`
  return wrap(size, size, body, true, 14, 'cmdr')
}

export interface AssetOutput {
  name: string
  content: string
}

/** All three graphics, named cmdr-*. */
export function renderAssets(grid: BannerGrid, font: GlyphFont): AssetOutput[] {
  return [
    { name: 'cmdr-banner.svg', content: renderWordmarkSvg(grid, font) },
    { name: 'cmdr-mark.svg', content: renderMarkSvg(grid, font) },
    { name: 'cmdr-favicon.svg', content: renderFaviconSvg(grid, font) },
  ]
}
