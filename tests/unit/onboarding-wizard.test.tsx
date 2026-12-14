/**
 * The setup wizard, driven by keystrokes through Ink with fake terminal streams.
 */
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render } from 'ink'
import { PassThrough, Writable } from 'stream'
import { mkdtemp, rm, readFile, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { Wizard, uniqueThemes } from '../../src/cli/onboarding/Wizard.js'
import { persistResult, type Detected, type WizardResult } from '../../src/cli/onboarding/flow.js'
import type { KeyCheck } from '../../src/cli/onboarding/key-check.js'

const KEYS = { up: '\x1b[A', down: '\x1b[B', enter: '\r', esc: '\x1b', backspace: '\x7f' }
const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

const dirs: string[] = []
afterEach(async () => { while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true }) })

function terminal() {
  const stdin = new PassThrough() as PassThrough & Record<string, unknown>
  Object.assign(stdin, { isTTY: true, setRawMode: () => {}, ref: () => {}, unref: () => {} })
  let frames: string[] = []
  const stdout = new Writable({ write(chunk, _e, cb) { frames.push(chunk.toString()); cb() } }) as Writable & Record<string, unknown>
  Object.assign(stdout, { columns: 110, rows: 60, isTTY: true })
  return {
    stdin, stdout,
    /** The last frame Ink drew, without colour codes. */
    screen: () => strip(frames.at(-1) ?? ''),
    clear: () => { frames = [] },
  }
}

const tick = (ms = 40) => new Promise(r => setTimeout(r, ms))

async function startWizard(opts: {
  detected: Detected
  check?: (key: string) => KeyCheck
  mode?: 'first-run' | 'setup' | 'no-provider'
}) {
  const home = await mkdtemp(join(tmpdir(), 'cmdr-wiz-'))
  dirs.push(home)
  const t = terminal()
  const keysChecked: string[] = []
  let outcome: WizardResult | 'skip' | null | undefined
  const app = render(
    <Wizard
      mode={opts.mode ?? 'first-run'}
      columns={110}
      detect={async () => opts.detected}
      persist={(r) => persistResult(r, { home, version: '9.9.9' })}
      checkKey={async (_spec, key) => { keysChecked.push(key); return (opts.check ?? (() => ({ status: 'valid', models: ['m-big', 'm-small'] })))(key) }}
      onFinish={(o) => { outcome = o }}
    />,
    { stdin: t.stdin as never, stdout: t.stdout as never, debug: true, exitOnCtrlC: false, patchConsole: false },
  )
  // This Ink build resolves waitUntilExit only if it was called before the app
  // exits — runWizard calls it at once, and so does the harness.
  const exited = app.waitUntilExit()
  await tick(120)
  const press = async (...keys: string[]) => {
    for (const k of keys) { t.stdin.write(k); await tick() }
  }
  const type = async (text: string) => { t.stdin.write(text); await tick() }
  /** Wait until the screen shows `text` (animations and async steps take a moment). */
  // Generous: CI runners can be slow. Every step waits for the screen, not the clock.
  const waitFor = async (text: string, ms = 10_000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (t.screen().includes(text)) return
      await tick(30)
    }
    throw new Error(`screen never showed "${text}". Last screen:\n${t.screen()}`)
  }
  return { app: { unmount: () => app.unmount(), waitUntilExit: () => exited }, t, home, press, type, waitFor, keysChecked, outcome: () => outcome }
}

const nothing: Detected = { keyed: [], ollama: { url: 'http://localhost:11434', reachable: false, models: [] } }

describe('setup wizard', { timeout: 60_000 }, () => {
  // Each key that changes the screen is followed by a wait for the screen it
  // should produce, so the tests do not depend on how fast the machine renders.

  /** Welcome → theme (default) → provider list. */
  async function toProviders(w: Awaited<ReturnType<typeof startWizard>>) {
    await w.waitFor('ollama @')
    await w.press(KEYS.enter)
    await w.waitFor('Pick a look')
    await w.press(KEYS.enter)
    await w.waitFor('Connect a model')
  }

  /** Search for a provider and open it. */
  async function choose(w: Awaited<ReturnType<typeof startWizard>>, query: string, label: string, next: string) {
    await w.type(query)
    await w.waitFor(`› ${label}`)
    await w.press(KEYS.enter)
    await w.waitFor(next)
  }

  it('walks a new user from welcome to a saved, verified setup', async () => {
    const w = await startWizard({ detected: nothing })
    await w.waitFor('The persistent special agent.')
    await w.waitFor('ollama @ localhost:11434')
    expect(w.t.screen()).toContain('offline')

    await w.press(KEYS.enter)
    await w.waitFor('Pick a look')
    const themes = uniqueThemes()
    await w.press(KEYS.down)
    await w.waitFor(`› ${themes[1].name}`)
    await w.press(KEYS.down)
    await w.waitFor(`› ${themes[2].name}`)
    await w.press(KEYS.enter)
    await w.waitFor('Connect a model')

    await choose(w, 'gro', 'Groq', 'Groq API key')
    await w.type('gsk-secret-123')
    await w.waitFor('••••••••••••••')
    expect(w.t.screen()).not.toContain('gsk-secret-123')
    await w.press(KEYS.enter)

    await w.waitFor('Key verified · 2 models')
    expect(w.keysChecked).toEqual(['gsk-secret-123'])
    await w.press(KEYS.down)
    await w.waitFor('› m-small')
    await w.press(KEYS.enter)

    await w.waitFor('How much should cmdr do on its own?')
    await w.press(KEYS.down)
    await w.waitFor('› Full auto')
    await w.press(KEYS.enter)

    await w.waitFor('✓ Ready')
    expect(w.t.screen()).toContain('Full auto')
    await w.press(KEYS.enter)
    await w.app.waitUntilExit()

    expect(w.outcome()).toMatchObject({ provider: 'groq', model: 'm-small', theme: themes[2].name, permissionMode: 'yolo' })
    const settings = JSON.parse(await readFile(join(w.home, '.cmdr', 'settings.json'), 'utf-8'))
    expect(settings).toEqual({
      provider: 'groq', model: 'm-small', theme: themes[2].name, permissionMode: 'yolo', onboarded: true, onboardedVersion: '9.9.9',
    })
    expect(await readFile(join(w.home, '.cmdr', 'env'), 'utf-8')).toContain('CMDR_GROQ_API_KEY="gsk-secret-123"')
    expect((await stat(join(w.home, '.cmdr', 'env'))).mode & 0o777).toBe(0o600)
    delete process.env.CMDR_GROQ_API_KEY
  })

  it('accepts a pasted key that arrives with its Enter in the same chunk', async () => {
    const w = await startWizard({ detected: nothing })
    await toProviders(w)
    await choose(w, 'groq', 'Groq', 'Groq API key')
    await w.type('gsk-pasted-456\r')
    await w.waitFor('Key verified')
    expect(w.keysChecked).toEqual(['gsk-pasted-456'])
    w.app.unmount()
  })

  it('sends a rejected key back to the key field', async () => {
    const w = await startWizard({
      detected: nothing,
      check: (key) => key === 'good' ? { status: 'valid', models: [] } : { status: 'rejected', detail: 'Groq rejected the key (HTTP 401).' },
    })
    await toProviders(w)
    await choose(w, 'groq', 'Groq', 'Groq API key')
    await w.type('bad')
    await w.waitFor('•••')
    await w.press(KEYS.enter)
    await w.waitFor('rejected the key (HTTP 401). Paste it again.')
    await w.type('good')
    await w.waitFor('••••')
    await w.press(KEYS.enter)
    await w.waitFor('Choose a model')
    // No model list came back: the default is offered as a typed field.
    expect(w.t.screen()).toContain('llama-3.3-70b-versatile')
    await w.press(KEYS.esc)
    await w.waitFor('Groq API key')
    w.app.unmount()
  })

  it('lets a user continue when the provider cannot be reached', async () => {
    const w = await startWizard({ detected: nothing, check: () => ({ status: 'unreachable', detail: 'Groq did not answer within 8s.' }) })
    await toProviders(w)
    await choose(w, 'groq', 'Groq', 'Groq API key')
    await w.type('k')
    await w.waitFor('•')
    await w.press(KEYS.enter)
    await w.waitFor('did not answer within 8s')
    await w.press(KEYS.enter)
    await w.waitFor('Choose a model')
    w.app.unmount()
  })

  it('puts what is ready first, and uses a key already in the environment', async () => {
    process.env.GROQ_API_KEY = 'from-env'
    try {
      const w = await startWizard({
        detected: { keyed: [{ provider: 'groq', envVar: 'GROQ_API_KEY' }], ollama: { url: 'http://localhost:11434', reachable: true, models: ['qwen3-coder:latest'] } },
      })
      await w.waitFor('GROQ_API_KEY')
      await toProviders(w)
      await w.waitFor('● running')
      const screen = w.t.screen()
      expect(screen.indexOf('Groq')).toBeLessThan(screen.indexOf('Anthropic'))
      expect(screen).toContain('● key found')
      expect(screen).toContain('› Groq')
      await w.press(KEYS.enter)
      await w.waitFor('Found GROQ_API_KEY in your environment.')
      await w.press(KEYS.enter)
      await w.waitFor('Key verified')
      expect(w.keysChecked).toEqual(['from-env'])
      await w.press(KEYS.enter)
      await w.waitFor('How much should cmdr do on its own?')
      await w.press(KEYS.enter)
      await w.waitFor('✓ Ready')
      await w.press(KEYS.enter)
      await w.app.waitUntilExit()
      // The environment's key is not copied anywhere.
      await expect(stat(join(w.home, '.cmdr', 'env'))).rejects.toThrow()
    } finally {
      delete process.env.GROQ_API_KEY
    }
  })

  it('picks an installed Ollama model without asking for a key', async () => {
    const w = await startWizard({
      detected: { keyed: [], ollama: { url: 'http://localhost:11434', reachable: true, models: ['llama3.1:8b', 'qwen3-coder:latest'] } },
    })
    await w.waitFor('2 models')
    await toProviders(w)
    await w.waitFor('› Ollama') // first: it is running
    await w.press(KEYS.enter)
    await w.waitFor('2 installed on this machine')
    await w.type('coder')
    await w.waitFor('› qwen3-coder:latest')
    await w.press(KEYS.enter)
    await w.waitFor('How much should cmdr do on its own?')
    await w.press(KEYS.enter)
    await w.waitFor('✓ Ready')
    await w.press(KEYS.enter)
    await w.app.waitUntilExit()
    expect(w.outcome()).toMatchObject({ provider: 'ollama', model: 'qwen3-coder:latest', permissionMode: 'normal' })
  })

  it('Esc on the welcome screen skips; Ctrl+C cancels', async () => {
    const a = await startWizard({ detected: nothing })
    await a.waitFor('Esc skip for now')
    await a.press(KEYS.esc)
    await a.app.waitUntilExit()
    expect(a.outcome()).toBe('skip')

    const b = await startWizard({ detected: nothing, mode: 'no-provider' })
    await b.waitFor('Esc quit')
    await b.press(KEYS.esc)
    await b.app.waitUntilExit()
    expect(b.outcome()).toBeNull()

    const c = await startWizard({ detected: nothing })
    await c.waitFor('Enter set up')
    await c.press(KEYS.enter)
    await c.waitFor('Pick a look')
    await c.press('\x03')
    await c.app.waitUntilExit()
    expect(c.outcome()).toBeNull()
  })
})
