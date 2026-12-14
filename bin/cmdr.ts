#!/usr/bin/env node

/**
 * cmdr — CLI entry point.
 *
 * Open-source multi-agent coding tool for your terminal.
 * Powered by local LLMs via Ollama.
 */

import { parseArgs, printHelp } from '../src/cli/args.js'
import { startRepl } from '../src/cli/repl.js'
import { startServer } from '../src/server/index.js'
import { CmdrDaemon } from '../src/cli/daemon.js'
import { runDoctor } from '../src/cli/doctor.js'
import { listToolsets, resolveTools, ToolsetError } from '../src/tools/toolsets.js'
import { configGet, configSet, configUnset, configList } from '../src/config/config-command.js'
import { localeCommand, readSavedLocale } from '../src/i18n/locale-command.js'
import { setLocale, detectLocale, t } from '../src/i18n/index.js'
import { pqcCapabilities, probeTls } from '../src/security/pqc.js'
import { buildCbom, scanTree } from '../src/security/cbom.js'
import { GREEN, PURPLE, DIM, WHITE, YELLOW, renderError, CYAN } from '../src/cli/theme.js'
import { OllamaAdapter } from '../src/llm/ollama.js'
import { PROVIDERS, availability, defaultModelFor, firstKeyedProvider } from '../src/llm/providers.js'
import { checkForUpdate } from '../src/cli/update-checker.js'
import { runSetup } from '../src/cli/setup.js'
import { resolveStartup, readSavedChoice, type StartupChoice } from '../src/llm/startup-resolve.js'
import { loadCmdrEnv } from '../src/config/api-key-store.js'
import { runWizard, shouldOnboard, applySavedTheme } from '../src/cli/onboarding/index.js'
import { planImport, applyImport } from '../src/cli/import-agent.js'
import { SkillLedger } from '../src/skills/ledger.js'
import { runAcp } from '../src/acp/adapter.js'
import { createAcpAgentFactory } from '../src/acp/session.js'
import { playRain } from '../src/cli/rain.js'
import { mascotFor, mascotSummary, playMascot } from '../src/cli/mascot.js'
import * as readline from 'readline'
import chalk from 'chalk'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { version: VERSION } = require('../../package.json')

function isRecommendedModel(modelName: string): boolean {
  const name = modelName.toLowerCase()
  return name.includes('coder') || name.includes('code') || name.includes('deepseek')
}

function defaultModelIndex(models: string[]): number {
  const recommended = models.findIndex(isRecommendedModel)
  return recommended >= 0 ? recommended : 0
}

/** Prompt user to pick a model from the list. */
function promptModelSelection(models: string[]): Promise<string> {
  const fallbackIndex = defaultModelIndex(models)

  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    typeof (process.stdin as NodeJS.ReadStream).setRawMode !== 'function'
  ) {
    console.log(`  ${DIM('Non-interactive terminal detected, using:')} ${GREEN(models[fallbackIndex])}`)
    return Promise.resolve(models[fallbackIndex])
  }

  return new Promise((resolve) => {
    const stdin = process.stdin as NodeJS.ReadStream
    const stdout = process.stdout
    const wasRaw = Boolean(stdin.isRaw)
    let selected = fallbackIndex
    let renderedLines = 0

    const clearRendered = (): void => {
      if (renderedLines <= 0) return
      readline.moveCursor(stdout, 0, -renderedLines)
      readline.clearScreenDown(stdout)
      renderedLines = 0
    }

    const renderMenu = (): void => {
      clearRendered()
      const menuWidth = process.stdout.columns || 80
      const maxModelWidth = Math.max(14, menuWidth - 24)
      const compact = (value: string): string => {
        if (value.length <= maxModelWidth) return value
        return `${value.slice(0, Math.max(1, maxModelWidth - 3))}...`
      }

      const lines: string[] = [
        '',
        `  ${PURPLE.bold('Model Matrix')}`,
        `  ${DIM('Use ↑/↓ to target, Enter to initialize')}`,
        '',
      ]

      for (let i = 0; i < models.length; i++) {
        const isActive = i === selected
        const isRecommended = isRecommendedModel(models[i])
        const pointer = isActive ? CYAN.bold('▶') : DIM('·')
        const ordinal = DIM(`${String(i + 1).padStart(2, ' ')}.`)
        const modelName = compact(models[i])
        const modelLabel = isActive
          ? chalk.bgHex('#11303A').hex('#B7FFE3').bold(` ${modelName} `)
          : DIM(modelName)
        const recommendation = isRecommended
          ? isActive
            ? ` ${GREEN('●')} ${DIM('recommended')}`
            : ` ${DIM('· recommended')}`
          : ''
        lines.push(`  ${pointer} ${ordinal} ${modelLabel}${recommendation}`)
      }

      lines.push('')
      lines.push(`  ${DIM('Esc picks default:')} ${GREEN(models[fallbackIndex])}`)

      stdout.write(lines.join('\n'))
      renderedLines = lines.length - 1
    }

    const cleanup = (): void => {
      stdin.off('keypress', onKeypress)
      if (typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(wasRaw)
      }
      stdin.pause()
      stdout.write('\x1B[?25h')
    }

    const finish = (chosenModel: string, statusLine: string): void => {
      cleanup()
      clearRendered()
      console.log(statusLine)
      resolve(chosenModel)
    }

    const onKeypress = (input: string, key: readline.Key): void => {
      if (key.ctrl && key.name === 'c') {
        cleanup()
        clearRendered()
        stdout.write('\n')
        process.exit(130)
      }

      if (key.name === 'up') {
        selected = (selected - 1 + models.length) % models.length
        renderMenu()
        return
      }

      if (key.name === 'down') {
        selected = (selected + 1) % models.length
        renderMenu()
        return
      }

      if (key.name === 'return') {
        finish(models[selected], `  ${DIM('Selected model:')} ${GREEN(models[selected])}`)
        return
      }

      if (key.name === 'escape') {
        finish(models[fallbackIndex], `  ${DIM('Using default model:')} ${GREEN(models[fallbackIndex])}`)
        return
      }

      if (input && /^\d$/.test(input)) {
        const idx = parseInt(input, 10) - 1
        if (idx >= 0 && idx < models.length) {
          selected = idx
          renderMenu()
        }
      }
    }

    readline.emitKeypressEvents(stdin)
    stdin.setRawMode?.(true)
    stdin.resume()
    stdout.write('\x1B[?25l')
    stdin.on('keypress', onKeypress)

    renderMenu()
  })
}

/**
 * Play the mascot's animation for an effort level. No terminal means no
 * animation: it prints the frames instead of pretending to move them.
 */
async function runMascot(effort: string | undefined, frames: number): Promise<number> {
  const animation = mascotFor(effort)
  if (!process.stdout.isTTY) {
    console.log(mascotSummary())
    return 0
  }

  let stopped = false
  const onData = (chunk: Buffer): void => {
    if (chunk.toString().toLowerCase() === 'q' || chunk.toString() === '\u0003') stopped = true
  }
  process.stdin.setRawMode?.(true)
  process.stdin.resume()
  process.stdin.on('data', onData)
  await playMascot(animation, {
    write: text => process.stdout.write(text),
    stop: () => stopped,
    frames,
  })
  process.stdin.setRawMode?.(false)
  process.stdin.pause()
  process.stdin.off('data', onData)
  return 0
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))

  if (args.help) {
    printHelp()
    process.exit(0)
  }

  if (args.version) {
    console.log(`${PURPLE.bold('cmdr')} ${GREEN(`v${VERSION}`)}`)
    process.exit(0)
  }

  // Refuse an unknown toolset before connecting to anything: a typo should fail
  // fast and name the catalogue, not start a session with tools quietly missing.
  if (args.toolsets?.length) {
    try {
      // Dynamic MCP toolsets are only known after the servers connect; the
      // early check covers the static catalogue and leaves those to the REPL.
      resolveTools(args.toolsets.filter(name => !name.startsWith('mcp-')))
    } catch (error) {
      if (error instanceof ToolsetError) {
        console.error(renderError(error.message))
        process.exit(1)
      }
      throw error
    }
  }

  // Keys saved by onboarding or /apikey live in ~/.cmdr/env; the shell's own
  // environment wins over the file.
  await loadCmdrEnv().catch(() => 0)
  await applySavedTheme().catch(() => {})

  const ollamaUrl = args.ollamaUrl ?? process.env.CMDR_OLLAMA_URL ?? 'http://localhost:11434'
  const startupChoice = async (): Promise<StartupChoice> => resolveStartup({
    flagProvider: args.provider,
    flagModel: args.model,
    envProvider: process.env.CMDR_PROVIDER,
    envModel: process.env.CMDR_MODEL,
    saved: await readSavedChoice(args.cwd ? (await import('path')).resolve(args.cwd) : process.cwd()).catch(() => ({})),
    keyed: firstKeyedProvider(),
  })

  // Resolve the locale before printing anything (saved preference, then env).
  const savedLocale = await readSavedLocale()
  setLocale(savedLocale ?? detectLocale())

  // Handle 'pqc' subcommand: cmdr pqc [status|probe <host>|cbom [path]]
  if (args.pqc) {
    if (args.pqc === 'status') {
      const c = pqcCapabilities()
      const row = (label: string, value: string): string => `  ${DIM(label.padEnd(18))} ${WHITE(value)}`
      console.log('')
      console.log(`  ${PURPLE.bold('Post-quantum readiness')}`)
      console.log('')
      console.log(row('node', c.node))
      console.log(row('openssl library', c.opensslLibrary))
      console.log(row('openssl binary', c.opensslBinary ?? 'not found'))
      console.log(row('ML-KEM API', c.mlKemApi ? 'yes' : 'no'))
      console.log(row('hybrid TLS group', c.hybridTlsGroup ? 'offered' : 'not offered by this runtime'))
      console.log(row('ML-KEM via binary', c.mlKemCli ? c.mlKemParameterSets.join(', ') : 'no'))
      console.log(row('signatures', c.signatures.join(', ')))
      console.log('')
      console.log(`  ${c.hybridTlsGroup ? GREEN('●') : YELLOW('!')} ${c.verdict}`)
      console.log('')
      process.exit(c.hybridTlsGroup || c.mlKemCli ? 0 : 1)
    }

    if (args.pqc === 'probe') {
      if (!args.pqcTarget) {
        console.error(renderError('Usage: cmdr pqc probe <host>[:port]'))
        process.exit(1)
      }
      const [host, portText] = args.pqcTarget.split(':')
      const probe = await probeTls(host, Number(portText) || 443)
      if (!probe.ok) {
        console.error(renderError(`${host}: ${probe.error ?? 'handshake failed'}`))
        process.exit(1)
      }
      console.log('')
      console.log(`  ${PURPLE.bold(`${probe.host}:${probe.port}`)}`)
      console.log('')
      console.log(`  ${DIM('protocol')}      ${probe.protocol ?? 'unknown'}`)
      console.log(`  ${DIM('cipher')}        ${probe.cipher ?? 'unknown'}`)
      console.log(`  ${DIM('key exchange')}  ${probe.group ?? 'unknown'}`)
      console.log(`  ${probe.postQuantum ? GREEN('●') : YELLOW('!')} ${probe.note}`)
      if (probe.certificate) {
        console.log(`  ${DIM('issuer')}        ${probe.certificate.issuer}`)
        console.log(`  ${DIM('valid to')}      ${probe.certificate.validTo} (${probe.certificate.daysRemaining} days)`)
        console.log(`  ${DIM('fingerprint')}   ${probe.certificate.fingerprint256}`)
      }
      console.log('')
      process.exit(probe.postQuantum ? 0 : 1)
    }

    if (args.pqc === 'cbom') {
      const target = args.pqcTarget ?? process.cwd()
      const findings = await scanTree(target)
      const cbom = buildCbom(target, findings)
      const out = JSON.stringify(cbom, null, 2)
      const { writeFileSync } = await import('fs')
      const file = 'cbom.json'
      writeFileSync(file, out, 'utf-8')
      console.log(`${findings.length} cryptographic finding(s) in ${target}`)
      for (const finding of findings.slice(0, 30)) {
        console.log(`  ${finding.risk.padEnd(8)} ${finding.file}:${finding.line}  ${finding.algorithm}`)
      }
      if (findings.length > 30) console.log(`  … ${findings.length - 30} more`)
      console.log(`
Wrote ${file}`)
      process.exit(findings.some(f => f.risk === 'critical') ? 1 : 0)
    }

    console.error(renderError('Usage: cmdr pqc [status|probe <host>|cbom [path]]'))
    process.exit(1)
  }

  // Handle 'locale' subcommand: cmdr locale [show|list|set <tag>]
  if (args.locale !== undefined) {
    const outcome = await localeCommand(args.locale || 'show', args.localeValue)
    if (!outcome.ok) {
      console.error(renderError(outcome.message))
      process.exit(1)
    }
    console.log(outcome.message)
    process.exit(0)
  }

  // Handle 'config' subcommand: cmdr config get|set|unset|list
  if (args.config) {
    const action = args.config
    let outcome: { ok: boolean; message: string }

    if (action === 'get' && args.configKey) {
      outcome = await configGet(args.configKey, { raw: args.configRaw })
    } else if (action === 'set' && args.configKey && args.configValue !== undefined) {
      outcome = await configSet(args.configKey, args.configValue)
    } else if (action === 'unset' && args.configKey) {
      outcome = await configUnset(args.configKey)
    } else if (action === 'list') {
      outcome = await configList()
    } else {
      console.error(renderError('Usage: cmdr config get <key> [--raw] | set <key> <value> | unset <key> | list'))
      process.exit(1)
    }

    if (!outcome.ok) {
      console.error(renderError(outcome.message))
      process.exit(1)
    }
    console.log(outcome.message)
    process.exit(0)
  }

  // Handle 'doctor' subcommand: cmdr doctor
  if (args.doctor) {
    process.exit(await runDoctor())
  }

  // The provider catalogue: cmdr providers
  if (args.providersList) {
    console.log('')
    console.log(`  ${PURPLE.bold('Providers')} ${DIM(`(${PROVIDERS.length})`)}`)
    console.log('')
    for (const spec of PROVIDERS) {
      const state = availability(spec)
      const mark = state.ready ? GREEN('●') : DIM('○')
      const key = spec.kind === 'local' ? 'no key' : (spec.envKeys?.[0] ?? 'client id')
      console.log(
        `  ${mark} ${spec.name.padEnd(12)} ${DIM(spec.kind.padEnd(7))} ${WHITE((spec.defaultModel ?? '').padEnd(34))} ${DIM(key)}`,
      )
    }
    console.log('')
    console.log(`  ${DIM('Pick one:')} cmdr --provider mistral -m mistral-large-latest`)
    console.log(`  ${DIM('A key is enough:')} export MISTRAL_API_KEY=...`)
    console.log('')
    process.exit(0)
  }

  // Handle 'tools' subcommand: cmdr tools
  if (args.tools) {
    const names = listToolsets()
    console.log('')
    console.log(`  ${PURPLE.bold(t('tools.title', {}, 'Toolsets'))} ${DIM(`(${names.length})`)}`)
    console.log('')
    for (const name of names) console.log(`  ${GREEN('•')} ${name}`)
    console.log('')
    console.log(`  ${DIM(t('tools.usage', {}, 'Use with:'))} cmdr --toolsets core,git,web`)
    console.log('')
    process.exit(0)
  }

  // First-run wizard: cmdr setup [--model M]
  if (args.setup) {
    // In a terminal, setup is the wizard; scripts and explicit flags keep the
    // non-interactive path.
    if (process.stdin.isTTY && process.stdout.isTTY && !args.model && !args.provider) {
      const outcome = await runWizard({ mode: 'setup', ollamaUrl, version: VERSION })
      if (outcome && outcome !== 'skip') {
        console.log(`${GREEN('✓')} Set up: ${outcome.provider} · ${outcome.model}. Start with: cmdr`)
        process.exit(0)
      }
      console.log(DIM('Setup left; nothing changed.'))
      process.exit(0)
    }
    const result = await runSetup({ model: args.model, yes: !process.stdin.isTTY }, {
      log: line => console.log(`  ${DIM(line)}`),
    })
    console.log(result.ok ? `${GREEN('✓')} ${result.message}` : renderError(result.message))
    process.exit(result.ok ? 0 : 1)
  }

  // Import from another agent: cmdr import [claude|codex|opencode|cursor|all] [--dry-run]
  if (args.importAgent) {
    const from = ['claude', 'codex', 'opencode', 'cursor', 'all'].includes(args.importAgent)
      ? args.importAgent as 'claude' | 'codex' | 'opencode' | 'cursor' | 'all'
      : 'all'
    const plan = await planImport({ from })
    console.log('')
    console.log(`  ${PURPLE.bold('Import plan')}`)
    console.log('')
    for (const source of plan.sources) {
      console.log(`  ${source.found ? GREEN('●') : DIM('○')} ${source.agent.padEnd(9)} ${DIM(source.path)}`)
      console.log(`    ${DIM(source.note)}`)
    }
    for (const note of plan.notes) console.log(`  ${YELLOW('!')} ${note}`)
    console.log('')
    if (args.dryRun) {
      console.log(`  ${DIM('Dry run: nothing was written.')}`)
      process.exit(0)
    }
    const path = await applyImport(plan)
    console.log(`  ${GREEN('✓')} Wrote ${path}`)
    console.log('')
    process.exit(0)
  }

  // Skill ledger: cmdr skills ledger
  if (args.skills) {
    const ledger = new SkillLedger()
    const entries = await ledger.entries()
    console.log('')
    console.log(`  ${PURPLE.bold('Skill ledger')} ${DIM(`(${entries.length})`)}`)
    console.log('')
    for (const entry of entries.slice(0, 40)) {
      console.log(`  ${GREEN('•')} ${entry.id.padEnd(24)} ${DIM(entry.source.padEnd(8))} used ${String(entry.uses).padStart(3)}× ${DIM(entry.lastUsed.slice(0, 10))}`)
    }
    if (entries.length === 0) console.log(`  ${DIM('No skills recorded yet.')}`)
    console.log('')
    process.exit(0)
  }

  // ACP adapter: cmdr acp — newline-delimited JSON-RPC on stdio
  if (args.acp) {
    const provider = args.provider ?? firstKeyedProvider() ?? 'ollama'
    const model = args.model ?? process.env.CMDR_MODEL ?? defaultModelFor(provider) ?? 'gpt-5'
    const createAgent = await createAcpAgentFactory(process.cwd(), model)
    await runAcp({ input: process.stdin, output: process.stdout, cwd: process.cwd(), createAgent })
    process.exit(0)
  }

  // Rain: cmdr rain [scene] — the cinematic rain, then exit
  if (args.rain) {
    if (!process.stdout.isTTY) {
      console.error(renderError('cmdr rain needs a terminal.'))
      process.exit(1)
    }
    const width = Math.min(process.stdout.columns || 80, 160)
    const height = Math.max(6, (process.stdout.rows || 24) - 1)
    const played = await playRain(
      {
        width,
        height,
        density: args.rainDensity,
        speed: args.rainSpeed,
        color: args.rainColor,
        duration: args.rainDuration ?? 0,
      },
      { write: text => process.stdout.write(text) },
    )
    process.exit(played ? 0 : 1)
  }

  // Mascot: cmdr mascot — the animation for the effort, until q
  if (args.mascot) {
    process.exit(await runMascot(args.effort, 0))
  }

  // Intro: cmdr intro — one loop of the mascot's animation, then the session
  if (args.intro) {
    await runMascot(args.effort, 6)
  }

  // Handle 'serve' subcommand: cmdr serve [--port N] [--host H] [-m model]
  if (args.serve) {
    const choice = await startupChoice()
    const provider = choice.provider
    const model = choice.model ?? defaultModelFor(provider) ?? 'qwen3-coder:latest'
    await startServer({
      port: args.port ?? 4141,
      host: args.host ?? '127.0.0.1',
      approvals: args.approvals === 'remote' ? 'remote' : 'off',
      model,
      ollamaUrl,
      provider,
    })
    return
  }

  // Handle 'daemon' subcommand: cmdr daemon start|status|stop
  if (args.daemon) {
    const cwd = args.cwd ? (await import('path')).resolve(args.cwd) : process.cwd()
    switch (args.daemon) {
      case 'start': {
        if (!args.watch || args.watch.length === 0) {
          console.error(renderError('--watch <path> required for daemon start'))
          process.exit(1)
        }
        if (!args.onChange) {
          console.error(renderError('--on-change <command> required for daemon start'))
          process.exit(1)
        }
        const daemon = new CmdrDaemon({ watchPaths: args.watch, onChange: args.onChange, cwd })
        await daemon.start()
        break
      }
      case 'status': {
        const info = await CmdrDaemon.status(cwd)
        if (info) {
          console.log(`${GREEN('●')} Daemon running (PID ${info.pid})`)
          console.log(`  Watching: ${info.watchPaths.join(', ')}`)
          console.log(`  On change: ${info.onChange}`)
          console.log(`  Started: ${info.startedAt}`)
        } else {
          console.log(`${DIM('○')} No daemon running for this directory`)
        }
        break
      }
      case 'stop': {
        const stopped = await CmdrDaemon.stopByPid(cwd)
        if (stopped) {
          console.log(`${GREEN('✓')} Daemon stopped`)
        } else {
          console.log(`${DIM('○')} No daemon running to stop`)
        }
        break
      }
      default:
        console.error(renderError(`Unknown daemon command: ${args.daemon}. Use: start, status, stop`))
        process.exit(1)
    }
    return
  }

  // Provider and model: one resolver (flag, env, explicit model, saved choice,
  // first key, Ollama). Ollama is only contacted when it is the one chosen, and
  // when it is not running cmdr offers to connect a hosted provider instead of
  // exiting — unless --provider ollama asked for it by name.
  // First launch in a terminal: the setup wizard, once. It saves the provider,
  // model, theme and permission mode, which the resolution below then reads.
  const interactiveLaunch = !!(process.stdin.isTTY && process.stdout.isTTY) && !args.prompt && args.saiyan === undefined
  if (await shouldOnboard({ interactive: interactiveLaunch && !args.provider && !args.model })) {
    const outcome = await runWizard({ mode: 'first-run', ollamaUrl, version: VERSION })
    if (outcome === null) process.exit(0)
  }

  let { provider, model, source } = await startupChoice()
  if (provider === 'ollama') {
    const ollama = new OllamaAdapter(ollamaUrl)
    let installed: string[] | null = null
    try { installed = await ollama.listModels() } catch { installed = null }

    if (installed && installed.length > 0) {
      if (!model) model = await promptModelSelection(installed)
    } else {
      const interactive = process.stdin.isTTY && process.stdout.isTTY && source !== 'flag'
        && !args.saiyan && !args.prompt
      const outcome = interactive ? await runWizard({ mode: 'no-provider', ollamaUrl, version: VERSION }) : null
      const onboarded = outcome && outcome !== 'skip' ? outcome : null
      if (onboarded) {
        provider = onboarded.provider
        model = onboarded.model
      } else if (!interactive) {
        console.error(renderError(installed
          ? 'Ollama is running but has no models. Pull one (ollama pull qwen3-coder) or set a hosted key.'
          : `No provider is reachable: no API key is set and Ollama is not running at ${ollamaUrl}.\n` +
            '  Set a key (export OPENAI_API_KEY=..., or any provider in `cmdr providers`),\n' +
            '  or run `cmdr` in a terminal to connect one interactively.'))
        process.exit(1)
      } else {
        process.exit(0)
      }
    }
  }

  // Override working directory if --cwd is specified
  if (args.cwd) {
    const { resolve } = await import('path')
    const target = resolve(args.cwd)
    process.chdir(target)
  }

  // Non-blocking update check (fire-and-forget, prints after welcome banner)
  checkForUpdate(VERSION).catch(() => {})

  try {
    await startRepl({
      model: model!,
      ollamaUrl,
      provider,
      version: VERSION,
      initialPrompt: args.prompt,
      dangerouslySkipPermissions: args.dangerouslySkipPermissions,
      resume: args.resume,
      continue: args.continue,
      verbose: args.verbose,
      team: args.team,
      maxTurns: args.maxTurns,
      outputFormat: args.outputFormat,
      effort: args.fast ? 'low' : args.effort,
      image: args.image,
      noBuddy: args.noBuddy,
      browser: args.browser,
      toolsets: args.toolsets,
      saiyan: args.saiyan,
      verify: args.verify,
      tokenBudget: args.tokenBudget,
      legTurns: args.legTurns,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(renderError(msg))
    process.exit(1)
  }
}

main()
