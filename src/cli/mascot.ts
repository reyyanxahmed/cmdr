/**
 * cmdr's mascot — a cadet that animates with the effort level.
 *
 * The mascot is pure animation: three lines of text that move, not a shaded
 * picture. Each effort level has its own loop — a sleepy idle at `low`, a typing
 * cadet at `medium`, sparks at `high`, an overdrive at `xhigh` and a radiant
 * one at `ultra` — and each has a compact one-line form for the status bar.
 *
 * The frames are data, so the tests animate the mascot without a terminal.
 */

import chalk from 'chalk'
import { type EffortLevel, type MascotEffort, normalizeEffort } from '../core/types.js'

export const MASCOT_NAME = 'cadet'

export interface MascotAnimation {
  /** The level this animation is for. */
  effort: MascotEffort
  /** One word: idle, working, focused, overdrive, radiant. */
  state: string
  /** What the animation is doing, in one line. */
  description: string
  /** Milliseconds per frame. */
  intervalMs: number
  /** `#rrggbb` for the sprite. */
  color: string
  /** Three lines per frame, all the same width. */
  frames: string[][]
  /** One-line frames for the status bar. */
  compact: string[]
}

function check(animation: MascotAnimation): MascotAnimation {
  const lines = animation.frames[0]?.length ?? 0
  const width = animation.frames[0]?.[0]?.length ?? 0
  if (lines !== 3) throw new Error(`mascot ${animation.effort}: a frame needs three lines`)
  for (const frame of animation.frames) {
    if (frame.length !== lines) throw new Error(`mascot ${animation.effort}: frames differ in height`)
    for (const line of frame) {
      if (line.length !== width) throw new Error(`mascot ${animation.effort}: line "${line}" is not ${width} wide`)
    }
  }
  const compactWidth = animation.compact[0]?.length ?? 0
  for (const line of animation.compact) {
    if (line.length !== compactWidth) throw new Error(`mascot ${animation.effort}: compact lines differ in width`)
  }
  return animation
}

export const MASCOT_ANIMATIONS: Record<MascotEffort, MascotAnimation> = {
  low: check({
    effort: 'low',
    state: 'idle',
    description: 'Asleep: the antenna blinks and a z drifts off.',
    intervalMs: 900,
    color: '#72808f',
    frames: [
      ['   ▲      ', '  ( -_- ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( --- ) ', '  /|_|\\   '],
      ['   ▲  z   ', '  ( -_- ) ', '  /|_|\\   '],
      ['   ▲   z  ', '  ( -_- ) ', '  /|_|\\   '],
    ],
    compact: ['(-_-)    ', '(-_-) z  ', '(-_-) zZ ', '(-_-)  z '],
  }),
  medium: check({
    effort: 'medium',
    state: 'working',
    description: 'Working: the cadet types, one keystroke at a time.',
    intervalMs: 520,
    color: '#2dd4bf',
    frames: [
      ['   ▲      ', '  ( •_• ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( •_• )▌', '  /|_|\\   '],
      ['   ▲      ', '  ( •_• ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( •_• )▌', '  /|_|\\   '],
    ],
    compact: ['(•_•)    ', '(•_•)▌   ', '(•_•)    ', '(•_•)▌   '],
  }),
  high: check({
    effort: 'high',
    state: 'focused',
    description: 'Focused: arms working, a spark on each pass.',
    intervalMs: 320,
    color: '#7cff5b',
    frames: [
      ['   ▲      ', '  ( >_< ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( >_< ) ', '  \\|_|/   '],
      ['   ▲      ', '  ( >_< )✶', '  /|_|\\   '],
      ['   ▲      ', '  ( >_< ) ', '  \\|_|/   '],
    ],
    compact: ['(>_<)    ', '(>_<)✶   ', '(>_<)    ', '(>_<)✶   '],
  }),
  xhigh: check({
    effort: 'xhigh',
    state: 'overdrive',
    description: 'Overdrive: sparks at the antenna and at the arm.',
    intervalMs: 200,
    color: '#fbbf24',
    frames: [
      ['   ▲      ', '  ( >_< )✶', '  /|_|\\   '],
      ['  ✶▲✶     ', '  ( >_< ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( >_< ) ', ' ✶/|_|\\   '],
      ['   ▲      ', '  ( >_< )✶', '  /|_|\\   '],
    ],
    compact: ['(>_<)✶   ', '(>_<)✶✶  ', '(>_<)✶   ', '(>_<) ✶  '],
  }),
  ultra: check({
    effort: 'ultra',
    state: 'radiant',
    description: 'Radiant: the cadet burns bright, and the halo turns.',
    intervalMs: 130,
    color: '#ff5d5d',
    frames: [
      ['  ✶▲✶     ', '  ( ✦_✦ ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( ✦_✦ )✹', '  /|_|\\   '],
      [' ✶ ▲ ✶    ', '  ( ✦_✦ ) ', '  /|_|\\   '],
      ['   ▲      ', '  ( ✦_✦ )✹', '  /|_|\\   '],
    ],
    compact: ['(✦_✦)    ', '(✦_✦)✹   ', '(✦_✦) ✹  ', '(✦_✦)✹   '],
  }),
}

/** The animation for a level; an unknown level gets `medium`, `max` gets `ultra`. */
export function mascotFor(level: EffortLevel | string | undefined): MascotAnimation {
  const normalized = normalizeEffort(typeof level === 'string' ? level : undefined)
  return MASCOT_ANIMATIONS[normalized ?? 'medium']
}

/** One frame, colored, ready to write. */
export function renderMascot(animation: MascotAnimation, frame: number): string[] {
  const index = ((frame % animation.frames.length) + animation.frames.length) % animation.frames.length
  const tint = chalk.hex(animation.color)
  return animation.frames[index].map(line => tint(line))
}

/** The compact one-line form, colored, for the status bar. */
export function compactMascot(animation: MascotAnimation, frame: number): string {
  const index = ((frame % animation.compact.length) + animation.compact.length) % animation.compact.length
  return chalk.hex(animation.color)(animation.compact[index])
}

/** A plain table of every state: what a non-terminal gets instead of the loop. */
export function mascotSummary(): string {
  const lines = [
    `  ${MASCOT_NAME} — one mascot, one animation per effort level`,
    '',
    '  level   state       every    animation',
  ]
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'ultra'] as MascotEffort[]) {
    const animation = MASCOT_ANIMATIONS[effort]
    lines.push(
      `  ${effort.padEnd(7)} ${animation.state.padEnd(11)} ${`${animation.intervalMs}ms`.padEnd(8)} ${animation.description}`,
    )
    for (const frame of animation.frames) {
      for (const line of frame) lines.push(`      ${line.trimEnd()}`)
      lines.push('')
    }
  }
  lines.push(`  ${MASCOT_NAME} is pure animation: the frames move, nothing is drawn as a shaded picture.`)
  return lines.join('\n')
}

export interface MascotDeps {
  write: (text: string) => void
  sleep?: (ms: number) => Promise<void>
  /** Called before each frame; true stops the loop. */
  stop?: () => boolean
  /** Frames to play; 0 loops until stopped. */
  frames?: number
}

/** Play the animation in place; returns false when there was nothing to draw. */
export async function playMascot(animation: MascotAnimation, deps: MascotDeps): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const total = deps.frames ?? 0
  const height = animation.frames[0].length

  deps.write(`  ${chalk.hex(animation.color)(`${MASCOT_NAME} · ${animation.state}`)} ${chalk.hex('#72808f')(`· ${animation.effort}`)}\n`)
  deps.write(renderMascot(animation, 0).join('\n'))

  let played = 1
  while (total === 0 || played < total) {
    if (deps.stop?.()) break
    await sleep(animation.intervalMs)
    if (deps.stop?.()) break
    deps.write(`\r\x1b[${height - 1}A`)
    deps.write(renderMascot(animation, played).join('\n'))
    played++
  }

  deps.write('\n')
  return true
}
