/**
 * cmdr rain — the cinematic rain, rendered as text.
 *
 * Every glyph is a real character in a real cell: no image mode, no frame
 * buffer, no dependency. Columns fall independently with a head, a tail and a
 * brightness that fades down the tail; the head is the accent, the body fades
 * to the background. The scene is deterministic from its seed, so the tests
 * render the same frames every time.
 */

/** Halfwidth katakana, digits and the name: the rain's alphabet. */
export const RAIN_CHARS =
  'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789cmdr'

export interface RainOptions {
  width: number
  height: number
  /** 0.2–2: columns per cell of width. */
  density?: number
  /** Rows per tick: one row per tick at 1. */
  speed?: number
  seed?: number
  charset?: string
  /** Head colour, `#rrggbb`. */
  color?: string
}

export interface RainCell {
  char: string
  /** 3 head, 2 body, 1 tail, 0 empty. */
  level: 0 | 1 | 2 | 3
}

interface Drop {
  column: number
  head: number
  length: number
  speed: number
  glyphs: string[]
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Rain {
  readonly width: number
  readonly height: number
  private readonly charset: string
  private readonly next: () => number
  private readonly drops: Drop[] = []
  private tick = 0

  constructor(options: RainOptions) {
    this.width = Math.max(1, options.width)
    this.height = Math.max(1, options.height)
    this.charset = Array.from(options.charset ?? RAIN_CHARS).join('')
    this.next = random(options.seed ?? 42)

    const density = Math.min(Math.max(options.density ?? 0.6, 0.05), 1)
    const speed = Math.min(Math.max(options.speed ?? 1, 0.2), 4)
    const columns = Math.max(1, Math.round(this.width * density))

    // One drop per column: two heads in one column would read as a glitch.
    const shuffled = Array.from({ length: this.width }, (_, index) => index)
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swap = Math.floor(this.next() * (index + 1))
      ;[shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]]
    }

    for (let index = 0; index < columns; index++) {
      this.drops.push({
        column: shuffled[index],
        head: Math.floor(this.next() * this.height),
        length: 4 + Math.floor(this.next() * Math.max(4, this.height * 0.6)),
        speed: speed * (0.6 + this.next() * 0.8),
        glyphs: Array.from({ length: this.height + 8 }, () => this.glyph()),
      })
    }
  }

  private glyph(): string {
    return this.charset[Math.floor(this.next() * this.charset.length)]
  }

  /** Advance the rain by one tick. */
  step(): void {
    this.tick++
    for (const drop of this.drops) {
      drop.head += drop.speed
      if (drop.head - drop.length > this.height) {
        drop.head = -Math.floor(this.next() * 4)
        drop.length = 4 + Math.floor(this.next() * Math.max(4, this.height * 0.6))
      }
      // A new glyph now and then, so a column does not freeze its text.
      if (this.tick % 3 === 0) {
        drop.glyphs[Math.floor(this.next() * drop.glyphs.length)] = this.glyph()
      }
    }
  }

  /** The visible frame: one row of cells per terminal row. */
  render(): RainCell[][] {
    const rows: RainCell[][] = Array.from({ length: this.height }, () =>
      Array.from({ length: this.width }, () => ({ char: ' ', level: 0 as const })))

    for (const drop of this.drops) {
      for (let offset = 0; offset < drop.length; offset++) {
        const row = Math.floor(drop.head) - offset
        if (row < 0 || row >= this.height) continue
        if (drop.column < 0 || drop.column >= this.width) continue
        const level: RainCell['level'] = offset === 0 ? 3 : offset < 3 ? 2 : 1
        // A head over an existing trail wins: it is the brightest cell.
        const existing = rows[row][drop.column]
        if (existing.level > level) continue
        rows[row][drop.column] = { char: drop.glyphs[(row + offset) % drop.glyphs.length], level }
      }
    }

    return rows
  }
}

/** Render a frame as ANSI text, one string per row. */
export function renderRainFrame(rows: readonly RainCell[][], color = '#2dd4bf'): string[] {
  const parse = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '')
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ]
  }
  const [r, g, b] = parse(color)
  const dim = (factor: number): string => {
    const value = (channel: number): number => Math.round(channel * factor)
    return `\x1b[38;2;${value(r)};${value(g)};${value(b)}m`
  }
  const glow = dim(1)
  const body = dim(0.65)
  const tail = dim(0.35)
  const reset = '\x1b[0m'

  return rows.map(row => row.map((cell) => {
    if (cell.level === 0) return ' '
    const tint = cell.level === 3 ? glow : cell.level === 2 ? body : tail
    return `${tint}${cell.char}${reset}`
  }).join(''))
}

export interface RainDeps {
  write: (text: string) => void
  sleep?: (ms: number) => Promise<void>
  stop?: () => boolean
}

export interface RainPlayOptions extends RainOptions {
  fps?: number
  /** Seconds; 0 runs until stopped. */
  duration?: number
  /** Hide the cursor and use the alternate screen. */
  screen?: boolean
}

/** Play the rain; returns false when it was skipped (no TTY, zero size). */
export async function playRain(options: RainPlayOptions, deps: RainDeps): Promise<boolean> {
  if (options.width <= 0 || options.height <= 0) return false

  const scene = new Rain(options)
  const fps = Math.min(Math.max(options.fps ?? 30, 5), 60)
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const durationMs = (options.duration ?? 0) * 1000
  const started = Date.now()

  if (options.screen !== false) deps.write('\x1b[?1049h\x1b[?25l\x1b[2J')
  try {
    while (true) {
      if (deps.stop?.()) break
      if (durationMs > 0 && Date.now() - started >= durationMs) break

      const frame = renderRainFrame(scene.render(), options.color)
      // Home the cursor rather than clearing: the cells overwrite in place.
      deps.write(`\x1b[H${frame.join('\r\n')}`)
      scene.step()
      await sleep(Math.round(1000 / fps))
    }
    return true
  } finally {
    if (options.screen !== false) deps.write('\x1b[0m\x1b[?25h\x1b[?1049l')
  }
}
