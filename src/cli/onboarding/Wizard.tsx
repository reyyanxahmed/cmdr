/**
 * The setup wizard — cmdr's first-run experience, and `cmdr setup` in a terminal.
 *
 *   welcome → theme → provider → key → model → autonomy → ready
 *
 * Everything recolours live as you move through the themes. The boot sequence
 * on the welcome screen is real: it reports what detection actually found.
 * Esc goes back a step; Ctrl+C leaves without saving.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Text, useApp, useInput, type Key } from 'ink'
import { homedir } from 'os'
import { BUILT_IN_THEMES, type CmdrTheme } from '../themes.js'
import { CMDR_LOGO_COMPACT, CMDR_LOGO_TINY } from '../theme.js'
import { MASCOT_ANIMATIONS } from '../mascot.js'
import { getProvider } from '../../llm/providers.js'
import { checkKey as defaultCheckKey, rankModels, type KeyCheck } from './key-check.js'
import {
  providerChoices, keyVariable, isKeyless, defaultModel,
  type Detected, type PermissionChoice, type WizardResult, type SavedPaths,
} from './flow.js'

// ---------------------------------------------------------------------------
// Props and state
// ---------------------------------------------------------------------------

export type WizardMode = 'first-run' | 'setup' | 'no-provider'

export interface WizardProps {
  readonly mode: WizardMode
  readonly version?: string
  readonly detect: () => Promise<Detected>
  readonly persist: (result: WizardResult) => Promise<SavedPaths>
  /** null: cancelled (Ctrl+C). 'skip': Esc on the welcome screen. */
  readonly onFinish: (outcome: WizardResult | 'skip' | null) => void
  readonly checkKey?: typeof defaultCheckKey
  readonly initialTheme?: string
  readonly columns?: number
}

type Step = 'welcome' | 'theme' | 'provider' | 'key' | 'checking' | 'model' | 'autonomy' | 'done'
const PROGRESS: Step[] = ['theme', 'provider', 'key', 'model', 'autonomy', 'done']

/** One theme per palette (the registry also has aliases). */
export function uniqueThemes(): CmdrTheme[] {
  const seen = new Set<string>()
  return Object.values(BUILT_IN_THEMES).filter(t => (seen.has(t.name) ? false : (seen.add(t.name), true)))
}

const AUTONOMY: ReadonlyArray<{ mode: PermissionChoice; title: string; lines: [string, string] }> = [
  { mode: 'normal', title: 'Ask first', lines: ['Reads freely; asks before it writes a file or runs a command.', 'The right default for your everyday checkout.'] },
  { mode: 'yolo', title: 'Full auto', lines: ['Never asks. Super-Saiyan runs go fully unattended.', 'Use it in a repo or container you can reset.'] },
  { mode: 'strict', title: 'Ask for everything', lines: ['Asks before every tool call, reads included.', 'For unfamiliar code, or when you want to watch every move.'] },
]

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function useTicker(ms: number, active = true): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setTick(t => t + 1), ms)
    return () => clearInterval(id)
  }, [ms, active])
  return tick
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const ch = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t)
  return `#${[16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('')}`
}

function windowed<T>(items: readonly T[], index: number, size: number): { slice: T[]; start: number } {
  const start = Math.max(0, Math.min(index - Math.floor(size / 2), items.length - size))
  return { slice: items.slice(start, start + size), start }
}

/** The text in a chunk of input, control characters removed. A paste can
 *  arrive as one chunk with its trailing newline ("sk-…\r"): keep the text. */
const textOf = (input: string) => input.replace(/[\u0000-\u001f\u007f]/g, '')
const endsLine = (input: string) => input.length > 1 && /[\r\n]/.test(input)

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function Header({ th, step, mode }: { th: CmdrTheme; step: Step; mode: WizardMode }) {
  const at = PROGRESS.indexOf(step === 'checking' ? 'key' : step)
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={th.ui.banner} bold>▲ cmdr</Text>
        <Text color={th.text.secondary}>{mode === 'setup' ? '  ·  setup' : '  ·  first run'}</Text>
        {at >= 0 && <Text color={th.text.secondary}>{`   step ${at + 1} of ${PROGRESS.length}`}</Text>}
      </Box>
      {at >= 0 && (
        <Box>
          {PROGRESS.map((s, i) => (
            <Text key={s} color={i < at ? th.status.success : i === at ? th.text.accent : th.ui.border}>
              {i === at ? '━━━━━━━' : i < at ? '━━━━━━━' : '───────'}{' '}
            </Text>
          ))}
        </Box>
      )}
    </Box>
  )
}

function Hints({ th, items, width }: { th: CmdrTheme; items: Array<[string, string]>; width?: number }) {
  return (
    <Box marginTop={1} width={width} flexShrink={0}>
      <Text wrap="truncate">
        {items.map(([k, label], i) => (
          <Text key={k}>
            {i > 0 && <Text color={th.ui.border}>{'   ·   '}</Text>}
            <Text color={th.text.primary} bold>{k}</Text>
            <Text color={th.text.secondary}>{` ${label}`}</Text>
          </Text>
        ))}
      </Text>
    </Box>
  )
}

function Title({ th, children, sub }: { th: CmdrTheme; children: string; sub?: string }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text color={th.text.primary} bold>{children}</Text>
      {sub && <Text color={th.text.secondary}>{sub}</Text>}
    </Box>
  )
}

interface ListItem { key: string; label: string; badge?: string; tag?: string }

function List({ th, items, index, size = 9, empty }: { th: CmdrTheme; items: ListItem[]; index: number; size?: number; empty?: string }) {
  if (items.length === 0) return <Text color={th.text.secondary}>{empty ?? 'Nothing matches.'}</Text>
  const { slice, start } = windowed(items, index, size)
  const width = Math.max(...items.map(i => i.label.length), 10)
  return (
    <Box flexDirection="column">
      {start > 0 && <Text color={th.text.muted}>{`   ↑ ${start} more`}</Text>}
      {slice.map((item, i) => {
        const on = start + i === index
        return (
          <Box key={item.key}>
            <Text color={on ? th.text.accent : th.ui.border}>{on ? ' › ' : '   '}</Text>
            <Text color={on ? th.text.primary : th.text.secondary} bold={on}>{item.label.padEnd(width + 2)}</Text>
            {item.badge && <Text color={th.status.success}>{`● ${item.badge}  `}</Text>}
            {item.tag && <Text color={th.status.warning}>{item.tag}</Text>}
          </Box>
        )
      })}
      {start + slice.length < items.length && <Text color={th.text.muted}>{`   ↓ ${items.length - start - slice.length} more`}</Text>}
    </Box>
  )
}

function Field({ th, label, value, mask, placeholder }: { th: CmdrTheme; label: string; value: string; mask?: boolean; placeholder?: string }) {
  const shown = mask ? '•'.repeat(Math.min(value.length, 48)) + (value.length > 48 ? '…' : '') : value
  return (
    <Box>
      <Text color={th.text.accent}>{`${label} › `}</Text>
      {shown ? <Text color={th.text.primary}>{shown}</Text> : <Text color={th.text.muted}>{placeholder ?? ''}</Text>}
      <Text color={th.text.accent}>▎</Text>
    </Box>
  )
}

function ThemePreview({ th }: { th: CmdrTheme }) {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={th.ui.border} paddingX={2} paddingY={0} marginLeft={3} width={46}>
      <Text><Text color={th.message.user} bold>❯ </Text><Text color={th.text.primary}>fix the flaky auth test</Text></Text>
      <Text><Text color={th.tool.executing}>⟳ </Text><Text color={th.tool.name} bold>file_read</Text><Text color={th.text.secondary}> src/auth.test.ts</Text></Text>
      <Text color={th.status.error}>{'- expect(token).toBe(undefined)'}</Text>
      <Text color={th.status.success}>{'+ expect(token).toBeUndefined()'}</Text>
      <Text>
        <Text color={th.syntax.keyword}>const </Text><Text color={th.syntax.function}>retry</Text>
        <Text color={th.text.primary}> = </Text><Text color={th.syntax.number}>3</Text>
        <Text color={th.syntax.comment}>  // was 1</Text>
      </Text>
      <Text><Text color={th.status.success}>✓ </Text><Text color={th.message.assistant}>14 passed — the race is gone.</Text></Text>
      <Text><Text color={th.status.warning}>⚡ </Text><Text color={th.text.secondary}>saiyan · leg 2 · 31/200 turns</Text></Text>
    </Box>
  )
}

// ---------------------------------------------------------------------------
// The wizard
// ---------------------------------------------------------------------------

export function Wizard(props: WizardProps) {
  const { exit } = useApp()
  const themes = useMemo(uniqueThemes, [])
  const checkKey = props.checkKey ?? defaultCheckKey
  const columns = props.columns ?? process.stdout.columns ?? 80

  const [step, setStep] = useState<Step>('welcome')
  const [themeIndex, setThemeIndex] = useState(() => Math.max(0, themes.findIndex(t => t.name === props.initialTheme)))
  const th = themes[themeIndex] ?? themes[0]

  const [detected, setDetected] = useState<Detected | null>(null)
  const [bootShown, setBootShown] = useState(0)

  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [provider, setProvider] = useState<string>('')

  const [endpoint, setEndpoint] = useState('')
  const [needEndpoint, setNeedEndpoint] = useState(false)
  const [keyText, setKeyText] = useState('')
  const [envKeyUsed, setEnvKeyUsed] = useState<string | null>(null)
  const [check, setCheck] = useState<KeyCheck | null>(null)
  const [keyError, setKeyError] = useState<string | null>(null)

  const [models, setModels] = useState<string[]>([])
  const [modelText, setModelText] = useState('')
  const [model, setModel] = useState('')
  const [autonomy, setAutonomy] = useState(0)

  const [saved, setSaved] = useState<SavedPaths | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const resultRef = useRef<WizardResult | null>(null)

  const anim = useTicker(60, step === 'welcome' || step === 'checking')
  const finish = (outcome: WizardResult | 'skip' | null) => {
    props.onFinish(outcome)
    exit()
  }

  // Detection runs behind the welcome screen; its lines appear as they land.
  useEffect(() => {
    let live = true
    props.detect().then(d => { if (live) setDetected(d) }).catch(() => {
      if (live) setDetected({ keyed: [], ollama: { url: '', reachable: false, models: [] } })
    })
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (!detected || bootShown >= 3) return
    const id = setTimeout(() => setBootShown(n => n + 1), 260)
    return () => clearTimeout(id)
  }, [detected, bootShown])

  const choices = useMemo(() => (detected ? providerChoices(detected, query) : []), [detected, query])
  const spec = provider ? getProvider(provider) : undefined

  const filteredModels = useMemo(() => {
    const q = modelText.trim().toLowerCase()
    return q ? models.filter(m => m.toLowerCase().includes(q)) : models
  }, [models, modelText])

  // --- transitions -----------------------------------------------------------

  const goProvider = () => { setQuery(''); setCursor(0); setStep('provider') }

  const goModel = (list: string[]) => {
    const preferred = defaultModel(provider, list)
    const ranked = rankModels(list, preferred)
    setModels(ranked)
    setModelText('')
    setCursor(0)
    setStep('model')
  }

  const runCheck = async (key: string) => {
    if (!spec) return
    setStep('checking')
    setCheck(null)
    if (needEndpoint && spec.endpointEnv && endpoint.trim()) process.env[spec.endpointEnv] = endpoint.trim()
    const result = await checkKey(spec, key)
    setCheck(result)
    if (result.status === 'valid') goModel(result.models)
    else if (result.status === 'rejected') {
      setKeyError(result.detail)
      setKeyText('')
      setEnvKeyUsed(null)
      setStep('key')
    }
    // unreachable / unchecked: stay on 'checking' and offer to continue
  }

  const chooseProvider = (name: string) => {
    setProvider(name)
    setKeyError(null)
    setKeyText('')
    setCheck(null)
    setEndpoint('')
    const chosen = getProvider(name)
    if (name === 'ollama') {
      goModel(detected?.ollama.models ?? [])
      return
    }
    if (isKeyless(name)) { goModel([]); return }
    const found = (chosen?.envKeys ?? []).find(k => process.env[k]?.trim())
    setNeedEndpoint(!!chosen?.endpointEnv && !process.env[chosen.endpointEnv]?.trim())
    if (found) {
      setEnvKeyUsed(found)
      setStep('key')
      return
    }
    setEnvKeyUsed(null)
    setStep('key')
  }

  const save = async (chosenModel: string, mode: PermissionChoice) => {
    const envVar = keyVariable(provider)
    const result: WizardResult = {
      provider,
      model: chosenModel,
      theme: th.name,
      permissionMode: mode,
      key: !envKeyUsed && keyText.trim() && envVar ? { envVar, value: keyText.trim() } : undefined,
      extraEnv: needEndpoint && spec?.endpointEnv && endpoint.trim() ? { [spec.endpointEnv]: endpoint.trim() } : undefined,
    }
    resultRef.current = result
    setStep('done')
    try {
      setSaved(await props.persist(result))
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
    }
  }

  // --- keys ------------------------------------------------------------------

  // Ink draws a frame before it re-subscribes the input handler (an effect),
  // so a key pressed the moment a screen appears could reach the previous
  // screen's handler. One stable subscription calls the handler of the latest
  // render instead; the ref is set during render, before the frame is drawn.
  const onKey = (input: string, key: Key) => {
    if (key.ctrl && input === 'c') { finish(null); return }

    const up = key.upArrow || (key.shift && key.tab)
    const down = key.downArrow || (key.tab && !key.shift)
    const back = key.escape
    const erase = key.backspace || key.delete

    switch (step) {
      case 'welcome':
        if (key.return) setStep('theme')
        else if (back) finish(props.mode === 'no-provider' ? null : 'skip')
        return

      case 'theme':
        if (up) setThemeIndex(i => (i - 1 + themes.length) % themes.length)
        else if (down) setThemeIndex(i => (i + 1) % themes.length)
        else if (key.return) goProvider()
        else if (back) setStep('welcome')
        return

      case 'provider':
        if (up) setCursor(c => Math.max(0, c - 1))
        else if (down) setCursor(c => Math.min(choices.length - 1, c + 1))
        else if (key.return) { const c = choices[cursor]; if (c) chooseProvider(c.provider) }
        else if (back) { if (query) { setQuery(''); setCursor(0) } else setStep('theme') }
        else if (erase) { setQuery(q => q.slice(0, -1)); setCursor(0) }
        else if (textOf(input)) { setQuery(q => q + textOf(input)); setCursor(0) }
        return

      case 'key':
        if (back) { goProvider(); return }
        if (envKeyUsed) {
          if (key.return) void runCheck(process.env[envKeyUsed] ?? '')
          else if (input === 'n') { setEnvKeyUsed(null) }
          return
        }
        if (needEndpoint && spec?.endpointEnv && !endpoint.endsWith('\n')) {
          if (key.return && endpoint.trim()) setEndpoint(e => `${e.trim()}\n`)
          else if (erase) setEndpoint(e => e.slice(0, -1))
          else if (textOf(input)) setEndpoint(e => e + textOf(input))
          return
        }
        if (key.return && keyText.trim()) { setKeyError(null); void runCheck(keyText.trim()) }
        else if (erase) setKeyText(k => k.slice(0, -1))
        else if (textOf(input).replace(/\s+/g, '')) {
          // Computed here, not read back from state: a paste that ends in Enter
          // submits the full key in the same event.
          const next = keyText + textOf(input).replace(/\s+/g, '')
          setKeyText(next)
          if (endsLine(input)) { setKeyError(null); void runCheck(next.trim()) }
        }
        return

      case 'checking':
        if (!check || check.status === 'valid' || check.status === 'rejected') return
        if (key.return) goModel([])
        else if (back) { setKeyText(''); setEnvKeyUsed(null); setStep('key') }
        return

      case 'model': {
        if (back) { provider === 'ollama' || isKeyless(provider) ? goProvider() : setStep('key'); return }
        if (filteredModels.length > 0) {
          if (up) setCursor(c => Math.max(0, c - 1))
          else if (down) setCursor(c => Math.min(filteredModels.length - 1, c + 1))
          else if (key.return) { setModel(filteredModels[cursor]); setStep('autonomy') }
          else if (erase) { setModelText(t => t.slice(0, -1)); setCursor(0) }
          else if (textOf(input)) { setModelText(t => t + textOf(input)); setCursor(0) }
        } else {
          if (key.return) {
            const m = modelText.trim() || defaultModel(provider)
            if (m) { setModel(m); setStep('autonomy') }
          } else if (erase) setModelText(t => t.slice(0, -1))
          else if (textOf(input)) setModelText(t => t + textOf(input))
        }
        return
      }

      case 'autonomy':
        if (up) setAutonomy(a => (a - 1 + AUTONOMY.length) % AUTONOMY.length)
        else if (down) setAutonomy(a => (a + 1) % AUTONOMY.length)
        else if (key.return) void save(model, AUTONOMY[autonomy].mode)
        else if (back) setStep('model')
        return

      case 'done':
        if (key.return && (saved || saveError)) finish(saveError ? null : resultRef.current)
        return
    }
  }
  const onKeyRef = useRef(onKey)
  onKeyRef.current = onKey
  useInput((input, key) => onKeyRef.current(input, key))

  // --- screens ---------------------------------------------------------------

  const body = (() => {
    switch (step) {
      case 'welcome': {
        const logo = columns >= 60 ? CMDR_LOGO_COMPACT : CMDR_LOGO_TINY
        const width = Math.max(...logo.map(l => l.length))
        const revealed = Math.min(width, anim * 2)
        const mascot = MASCOT_ANIMATIONS.ultra
        const frame = mascot.frames[Math.floor((anim * 60) / mascot.intervalMs) % mascot.frames.length]
        const node = `node ${process.versions.node} · ${process.platform} ${process.arch}`
        const keys = detected?.keyed.length
          ? detected.keyed.slice(0, 3).map(k => k.envVar).join(', ') + (detected.keyed.length > 3 ? ` +${detected.keyed.length - 3}` : '')
          : 'none set'
        const ollama = detected?.ollama.reachable
          ? `${detected.ollama.models.length} model${detected.ollama.models.length === 1 ? '' : 's'}`
          : 'offline'
        const boot: Array<[string, string, boolean]> = [
          ['runtime', node, true],
          ['API keys in your environment', keys, !!detected?.keyed.length],
          [`ollama @ ${detected?.ollama.url.replace(/^https?:\/\//, '') || 'localhost:11434'}`, ollama, !!detected?.ollama.reachable],
        ]
        return (
          <Box flexDirection="column">
            <Box flexDirection="column" marginBottom={1}>
              {logo.map((line, row) => (
                <Text key={row}>
                  {[...line.slice(0, revealed)].map((ch, col) => (
                    <Text key={col} color={mix(th.ui.banner, th.ui.bannerAccent, col / Math.max(1, width - 1))} bold>{ch}</Text>
                  ))}
                  {revealed < width && <Text color={th.text.accent}>{line[revealed] === ' ' ? ' ' : '▌'}</Text>}
                </Text>
              ))}
            </Box>
            <Text color={th.text.primary} bold>The persistent special agent.</Text>
            <Text color={th.text.secondary}>Give it a goal. It works until the goal is done — and proves it.</Text>
            <Box marginTop={1}>
              <Box flexDirection="column" marginRight={2}>
                {frame.map((l, i) => <Text key={i} color={mascot.color}>{l}</Text>)}
              </Box>
              <Box flexDirection="column">
                {!detected && <Text color={th.text.secondary}>{`${SPINNER[anim % SPINNER.length]} scanning this machine…`}</Text>}
                {detected && boot.slice(0, bootShown).map(([label, value, ok]) => (
                  <Text key={label}>
                    <Text color={th.text.accent}>▸ </Text>
                    <Text color={th.text.secondary}>{label.padEnd(30, '.')} </Text>
                    <Text color={ok ? th.status.success : th.text.muted}>{ok ? '✓ ' : '○ '}{value}</Text>
                  </Text>
                ))}
              </Box>
            </Box>
            {props.mode === 'no-provider' && (
              <Box marginTop={1}><Text color={th.status.warning}>No model provider is ready yet. This takes about a minute.</Text></Box>
            )}
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', 'set up'], ['Esc', props.mode === 'no-provider' ? 'quit' : 'skip for now']]} />
          </Box>
        )
      }

      case 'theme':
        return (
          <Box flexDirection="column">
            <Title th={th} sub="Everything here recolours as you move. Change it later with /theme.">Pick a look</Title>
            <Box>
              <List th={th} index={themeIndex} items={themes.map(t => ({ key: t.name, label: t.name, tag: t.type === 'light' ? 'light' : undefined }))} />
              <ThemePreview th={th} />
            </Box>
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['↑↓', 'browse'], ['Enter', 'use this'], ['Esc', 'back']]} />
          </Box>
        )

      case 'provider': {
        const current = choices[cursor]
        return (
          <Box flexDirection="column">
            <Title th={th} sub="Any of 56 hosted providers with your key, or a model on this machine.">Connect a model</Title>
            <Field th={th} label="search" value={query} placeholder="type to search every provider" />
            <Box marginTop={1} flexDirection="column">
              {!detected
                ? <Text color={th.text.secondary}>scanning…</Text>
                : <List th={th} index={cursor} items={choices.map(c => ({ key: c.provider, label: c.label, badge: c.badge }))} empty={`No provider matches "${query}".`} />}
            </Box>
            {current && <Box marginTop={1}><Text color={th.text.secondary}>{current.detail}</Text></Box>}
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['↑↓', 'move'], ['Enter', 'choose'], ['Esc', query ? 'clear search' : 'back']]} />
          </Box>
        )
      }

      case 'key': {
        if (!spec) return null
        if (envKeyUsed) {
          return (
            <Box flexDirection="column">
              <Title th={th}>{`${spec.label}`}</Title>
              <Text><Text color={th.status.success}>✓ </Text><Text color={th.text.primary}>{`Found ${envKeyUsed} in your environment.`}</Text></Text>
              <Text color={th.text.secondary}>It stays where it is; cmdr reads it at each start.</Text>
              <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', 'verify and use it'], ['n', 'enter a different key'], ['Esc', 'back']]} />
            </Box>
          )
        }
        const askingEndpoint = needEndpoint && !!spec.endpointEnv && !endpoint.endsWith('\n')
        return (
          <Box flexDirection="column">
            <Title th={th} sub={spec.note}>{`${spec.label} API key`}</Title>
            {needEndpoint && spec.endpointEnv && (
              <Field th={th} label={spec.endpointEnv} value={endpoint.trim()} placeholder="required for this provider" />
            )}
            {!askingEndpoint && <Field th={th} label="key" value={keyText} mask placeholder="paste it here — it is never shown" />}
            {keyError && <Box marginTop={1}><Text color={th.status.error}>{`✗ ${keyError} Paste it again.`}</Text></Box>}
            <Box marginTop={1} flexDirection="column">
              <Text color={th.text.secondary}>{`Saved to ~/.cmdr/env as ${keyVariable(provider) ?? 'its variable'}, readable only by you.`}</Text>
              <Text color={th.text.secondary}>{`Checked once against ${spec.label} — nothing else is contacted.`}</Text>
            </Box>
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', askingEndpoint ? 'next' : 'verify'], ['Esc', 'back']]} />
          </Box>
        )
      }

      case 'checking': {
        if (!check) {
          return (
            <Box flexDirection="column">
              <Title th={th}>{spec?.label ?? ''}</Title>
              <Text color={th.text.accent}>{`${SPINNER[anim % SPINNER.length]} verifying the key and fetching models…`}</Text>
            </Box>
          )
        }
        return (
          <Box flexDirection="column">
            <Title th={th}>{spec?.label ?? ''}</Title>
            <Text color={th.status.warning}>{`⚠ ${check.status === 'valid' || check.status === 'rejected' ? '' : check.detail}`}</Text>
            <Text color={th.text.secondary}>The key could not be checked. You can keep it and fix things later with cmdr setup.</Text>
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', 'keep it and continue'], ['Esc', 'enter it again']]} />
          </Box>
        )
      }

      case 'model': {
        const verified = check?.status === 'valid'
        const preferred = defaultModel(provider, models)
        return (
          <Box flexDirection="column">
            <Title
              th={th}
              sub={verified
                ? `✓ Key verified · ${models.length} models available`
                : provider === 'ollama' ? `${models.length} installed on this machine` : undefined}
            >Choose a model</Title>
            {models.length > 0 ? (
              <>
                <Field th={th} label="filter" value={modelText} placeholder="type to filter" />
                <Box marginTop={1}>
                  <List
                    th={th}
                    index={cursor}
                    items={filteredModels.map(m => ({ key: m, label: m, tag: m === preferred ? 'recommended' : undefined }))}
                    empty={`No model matches "${modelText}".`}
                  />
                </Box>
              </>
            ) : (
              <Field th={th} label="model" value={modelText} placeholder={preferred || 'model name'} />
            )}
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', 'choose'], ['Esc', 'back']]} />
          </Box>
        )
      }

      case 'autonomy':
        return (
          <Box flexDirection="column">
            <Title th={th} sub="Applies to every session. Switch any time with /permissions.">How much should cmdr do on its own?</Title>
            {AUTONOMY.map((a, i) => {
              const on = i === autonomy
              return (
                <Box key={a.mode} flexDirection="column" marginBottom={1}>
                  <Text>
                    <Text color={on ? th.text.accent : th.ui.border}>{on ? ' › ' : '   '}</Text>
                    <Text color={on ? th.text.primary : th.text.secondary} bold={on}>{a.title}</Text>
                    {i === 0 && <Text color={th.status.warning}>{'  recommended'}</Text>}
                  </Text>
                  <Text color={th.text.secondary}>{`     ${a.lines[0]}`}</Text>
                  {on && <Text color={th.text.muted}>{`     ${a.lines[1]}`}</Text>}
                </Box>
              )
            })}
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['↑↓', 'move'], ['Enter', 'choose'], ['Esc', 'back']]} />
          </Box>
        )

      case 'done': {
        const r = resultRef.current
        const tilde = (p: string) => (p.startsWith(homedir()) ? `~${p.slice(homedir().length)}` : p)
        const row = (k: string, v: string) => (
          <Box key={k}>
            <Box width={11} flexShrink={0}><Text color={th.text.secondary}>{k}</Text></Box>
            <Text color={th.text.primary} wrap="truncate-middle">{v}</Text>
          </Box>
        )
        return (
          <Box flexDirection="column">
            <Box flexDirection="column" borderStyle="round" borderColor={saveError ? th.status.error : th.status.success} paddingX={2} width={Math.min(70, columns - 2)}>
              <Text color={saveError ? th.status.error : th.status.success} bold>{saveError ? '✗ Could not save' : saved ? '✓ Ready' : 'Saving…'}</Text>
              <Text> </Text>
              {r && row('provider', getProvider(r.provider)?.label ?? r.provider)}
              {r && row('model', r.model)}
              {r && row('theme', r.theme)}
              {r && row('autonomy', AUTONOMY.find(a => a.mode === r.permissionMode)?.title ?? r.permissionMode)}
              {saved && row('settings', tilde(saved.settings))}
              {saved?.keys && row('key', `${tilde(saved.keys)} · owner-only`)}
              {saveError && <Text color={th.status.error}>{saveError}</Text>}
            </Box>
            {!saveError && (
              <Box flexDirection="column" marginTop={1}>
                <Text color={th.text.primary} bold>Try</Text>
                <Text><Text color={th.message.user}>  /saiyan </Text><Text color={th.text.primary}>make the tests pass --verify "npm test"</Text></Text>
                <Text color={th.text.secondary}>     runs until the goal is done, not until a turn limit</Text>
                <Text><Text color={th.message.user}>  @</Text><Text color={th.text.primary}>agent </Text><Text color={th.text.secondary}>delegate · </Text><Text color={th.message.user}>/help </Text><Text color={th.text.secondary}>everything · </Text><Text color={th.message.user}>cmdr setup </Text><Text color={th.text.secondary}>redo this</Text></Text>
              </Box>
            )}
            <Hints th={th} width={Math.max(40, columns - 4)} items={[['Enter', props.mode === 'setup' ? 'finish' : 'start cmdr']]} />
          </Box>
        )
      }
    }
  })()

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Header th={th} step={step} mode={props.mode} />
      {/* A fresh subtree per step: reusing nodes across steps left stale text measurements. */}
      <Box key={step} flexDirection="column">{body}</Box>
    </Box>
  )
}
