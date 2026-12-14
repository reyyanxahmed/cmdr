/**
 * The mascot is pure animation: frames of text per effort level, all the same
 * shape, faster as the effort rises. The tests animate it without a terminal.
 */

import { describe, expect, it } from 'vitest'
import {
  MASCOT_ANIMATIONS,
  MASCOT_NAME,
  compactMascot,
  mascotFor,
  mascotSummary,
  playMascot,
  renderMascot,
} from '../../src/cli/mascot.js'
import { EFFORT_CONFIGS, EFFORT_LEVELS, normalizeEffort } from '../../src/core/types.js'

describe('effort levels', () => {
  it('offers five levels, with max as the old name for ultra', () => {
    expect(EFFORT_LEVELS).toEqual(['low', 'medium', 'high', 'xhigh', 'ultra'])
    expect(normalizeEffort('max')).toBe('ultra')
    expect(normalizeEffort('xhigh')).toBe('xhigh')
    expect(normalizeEffort('nope')).toBeUndefined()
    expect(normalizeEffort(undefined)).toBeUndefined()
  })

  it('thinks more and runs hotter as effort rises', () => {
    expect(EFFORT_CONFIGS.low.thinkingEnabled).toBe(false)
    expect(EFFORT_CONFIGS.medium.thinkingEnabled).toBeUndefined()
    expect(EFFORT_CONFIGS.high.thinkingEnabled).toBe(true)
    expect(EFFORT_CONFIGS.xhigh.thinkingEnabled).toBe(true)
    expect(EFFORT_CONFIGS.ultra.thinkingEnabled).toBe(true)
    expect(EFFORT_CONFIGS.xhigh.temperature).toBeGreaterThan(EFFORT_CONFIGS.high.temperature)
    expect(EFFORT_CONFIGS.ultra.maxTokensMultiplier).toBeGreaterThan(EFFORT_CONFIGS.xhigh.maxTokensMultiplier)
    expect(EFFORT_CONFIGS.max).toEqual(EFFORT_CONFIGS.ultra)
  })
})

describe('mascot', () => {
  it('has one animation per level, three lines per frame, all the same width', () => {
    for (const effort of EFFORT_LEVELS) {
      const animation = MASCOT_ANIMATIONS[effort]
      expect(animation.effort).toBe(effort)
      expect(animation.frames.length).toBeGreaterThanOrEqual(3)
      const width = animation.frames[0][0].length
      for (const frame of animation.frames) {
        expect(frame).toHaveLength(3)
        for (const line of frame) expect(line).toHaveLength(width)
      }
      expect(animation.compact.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('moves faster as the effort rises', () => {
    const intervals = EFFORT_LEVELS.map(effort => MASCOT_ANIMATIONS[effort].intervalMs)
    for (let index = 1; index < intervals.length; index++) {
      expect(intervals[index]).toBeLessThan(intervals[index - 1])
    }
  })

  it('normalizes max to ultra and a typo to medium', () => {
    expect(mascotFor('max').effort).toBe('ultra')
    expect(mascotFor('nope').effort).toBe('medium')
    expect(mascotFor(undefined).effort).toBe('medium')
    expect(mascotFor('xhigh').state).toBe('overdrive')
  })

  it('renders a frame and a compact line', () => {
    const animation = MASCOT_ANIMATIONS.high
    const plain = (value: string): string => value.replace(/\x1b\[[0-9;]*m/g, '')
    const frame = renderMascot(animation, 0)
    expect(frame).toHaveLength(3)
    expect(plain(frame[0])).toBe('   ▲      ')
    expect(plain(compactMascot(animation, 0))).toBe('(>_<)    ')

    // Frames wrap around, so a long run cannot index past the end.
    expect(renderMascot(animation, animation.frames.length)).toEqual(renderMascot(animation, 0))
    expect(renderMascot(animation, -1)).toEqual(renderMascot(animation, animation.frames.length - 1))
  })

  it('summarizes every state for a non-terminal', () => {
    const summary = mascotSummary()
    expect(summary).toContain(MASCOT_NAME)
    for (const effort of EFFORT_LEVELS) expect(summary).toContain(effort)
    expect(summary).toContain('pure animation')
  })

  it('plays the frames without a terminal and restores the line', async () => {
    const writes: string[] = []
    const played = await playMascot(MASCOT_ANIMATIONS.medium, {
      write: text => writes.push(text),
      sleep: async () => undefined,
      frames: 4,
    })

    expect(played).toBe(true)
    expect(writes[0]).toContain(`${MASCOT_NAME} · working`)
    expect(writes.join('')).toContain('\x1b[2A')
    expect(writes[writes.length - 1]).toBe('\n')
  })

  it('stops when asked', async () => {
    let frames = 0
    await playMascot(MASCOT_ANIMATIONS.low, {
      write: () => undefined,
      sleep: async () => { frames++ },
      stop: () => frames >= 2,
    })
    expect(frames).toBe(2)
  })
})
