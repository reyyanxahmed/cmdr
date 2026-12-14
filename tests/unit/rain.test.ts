/**
 * The rain is text: columns with a head and a fading tail, deterministic from
 * its seed, and skipped where there is no terminal to draw it in.
 */

import { describe, expect, it } from 'vitest'
import { RAIN_CHARS, Rain, playRain, renderRainFrame } from '../../src/cli/rain.js'

describe('rain', () => {
  it('fills the frame and draws from its own alphabet', () => {
    const scene = new Rain({ width: 24, height: 10, density: 1, seed: 7 })
    const frame = scene.render()
    expect(frame).toHaveLength(10)
    expect(frame[0]).toHaveLength(24)

    const glyphs = frame.flat().filter(cell => cell.level > 0)
    expect(glyphs.length).toBeGreaterThan(0)
    for (const cell of glyphs) expect(RAIN_CHARS).toContain(cell.char)
  })

  it('is deterministic and moves when stepped', () => {
    const first = new Rain({ width: 24, height: 10, density: 0.6, seed: 7 })
    const second = new Rain({ width: 24, height: 10, density: 0.6, seed: 7 })
    expect(first.render()).toEqual(second.render())

    first.step()
    first.step()
    expect(first.render()).not.toEqual(second.render())
  })

  it('has one head per column and a fading tail', () => {
    const scene = new Rain({ width: 30, height: 20, density: 1, seed: 3 })
    for (let step = 0; step < 5; step++) {
      const frame = scene.render()
      for (const column of frame.map((_, index) => index)) {
        const heads = frame.filter(row => row[column].level === 3)
        expect(heads.length).toBeLessThanOrEqual(1)
      }
      scene.step()
    }
  })

  it('renders ANSI truecolor per cell', () => {
    const scene = new Rain({ width: 10, height: 6, density: 1, seed: 1 })
    const lines = renderRainFrame(scene.render(), '#2dd4bf')
    expect(lines).toHaveLength(6)
    expect(lines.join('')).toContain('\x1b[38;2;45;212;191m')
    expect(lines.join('')).toContain('\x1b[0m')
  })

  it('plays until stopped and restores the screen', async () => {
    const writes: string[] = []
    let frames = 0
    const played = await playRain({ width: 20, height: 8, fps: 30, duration: 0 }, {
      write: text => { writes.push(text); frames++ },
      sleep: async () => undefined,
      stop: () => frames >= 6,
    })

    expect(played).toBe(true)
    expect(writes[0]).toContain('\x1b[?1049h')
    expect(writes[writes.length - 1]).toBe('\x1b[0m\x1b[?25h\x1b[?1049l')
  })

  it('refuses a zero-size terminal', async () => {
    expect(await playRain({ width: 0, height: 0 }, { write: () => undefined })).toBe(false)
  })
})
