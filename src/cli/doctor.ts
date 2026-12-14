/**
 * cmdr doctor — what is wired up, and what is not.
 *
 * The honest version of a status command: it checks rather than asserts, and
 * reports a failing check as a failure. Exit code is 0 when every required
 * check passes, 1 otherwise, so it can gate a script.
 */

import { access, readFile } from 'fs/promises'
import { constants } from 'fs'
import { join } from 'path'
import * as os from 'os'
import { GREEN, RED, YELLOW, DIM, PURPLE, WHITE } from './theme.js'
import { loadConfig } from '../config/config-loader.js'
import { commandExists } from '../tools/shell/shell-executor.js'
import { listToolsets } from '../tools/toolsets.js'
import { getModelInfo } from '../llm/model-registry.js'
import { PROVIDERS, availability } from '../llm/providers.js'
import { t, getLocale } from '../i18n/index.js'
import { EngineBridge } from '../engine/bridge.js'
import { pqcCapabilities } from '../security/pqc.js'

export type CheckState = 'ok' | 'warn' | 'fail'

export interface Check {
  name: string
  state: CheckState
  detail: string
  required: boolean
}

const REQUIRED_NODE_MAJOR = 20
const DEFAULT_RUNTIME_URL = 'http://localhost:11434'

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK)
    return true
  } catch {
    return false
  }
}

/** The configured inference endpoint, from the environment or the default. */
function runtimeUrl(): string {
  return process.env.CMDR_OLLAMA_URL ?? DEFAULT_RUNTIME_URL
}

async function checkRuntime(url: string): Promise<Check> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2_000)
    const response = await fetch(`${url}/api/tags`, { signal: controller.signal })
    clearTimeout(timer)

    if (!response.ok) {
      return { name: 'runtime', state: 'fail', detail: `${url} answered ${response.status}`, required: false }
    }

    const payload = (await response.json()) as { models?: Array<{ name: string }> }
    const models = payload.models ?? []
    if (models.length === 0) {
      return { name: 'runtime', state: 'warn', detail: `${url} reachable, no models pulled`, required: false }
    }
    return {
      name: 'runtime',
      state: 'ok',
      detail: `${url} — ${models.length} model(s), e.g. ${models[0].name}`,
      required: false,
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { name: 'runtime', state: 'warn', detail: `${url} unreachable (${reason})`, required: false }
  }
}

async function checkEngine(vendored: string): Promise<Check> {
  const status = await new EngineBridge({ root: vendored }).status()
  return status.state === 'absent'
    ? { name: 'engine', state: 'warn', detail: t('engine.absent', { path: vendored }, status.detail), required: false }
    : { name: 'engine', state: 'ok', detail: status.detail, required: false }
}

export async function runDoctor(): Promise<number> {
  const cwd = process.cwd()
  const config = await loadConfig(cwd)
  const checks: Check[] = []

  const nodeMajor = Number(process.versions.node.split('.')[0])
  checks.push({
    name: 'node',
    state: nodeMajor >= REQUIRED_NODE_MAJOR ? 'ok' : 'fail',
    detail: `v${process.versions.node}${nodeMajor >= REQUIRED_NODE_MAJOR ? '' : ` (needs >= ${REQUIRED_NODE_MAJOR})`}`,
    required: true,
  })

  checks.push({
    name: 'platform',
    state: 'ok',
    detail: `${os.platform()} ${os.release()} / ${process.arch}`,
    required: true,
  })

  const { resolveStartup, readSavedChoice } = await import('../llm/startup-resolve.js')
  const { firstKeyedProvider } = await import('../llm/providers.js')
  const choice = resolveStartup({
    envProvider: process.env.CMDR_PROVIDER,
    envModel: process.env.CMDR_MODEL,
    saved: await readSavedChoice().catch(() => ({})),
    keyed: firstKeyedProvider(),
  })
  checks.push({
    name: 'provider',
    state: 'ok',
    detail: `${choice.provider} (model ${choice.model ?? 'picked from Ollama at start'}; from ${choice.source})`,
    required: false,
  })

  const modelInfo = getModelInfo(config.defaultModel)
  if (modelInfo) {
    checks.push({
      name: 'model',
      state: 'ok',
      detail: `${config.defaultModel} — ${modelInfo.parameterSize}, ${(modelInfo.contextLength / 1024).toFixed(0)}k ctx${modelInfo.supportsTools ? ', tools' : ', no tools'}`,
      required: false,
    })
  }

  checks.push(await checkRuntime(runtimeUrl()))
  checks.push(await checkEngine(join(cwd, 'vendor', 'engine')))

  const [hasGit, hasRg] = await Promise.all([commandExists('git'), commandExists('rg')])
  checks.push({
    name: 'git',
    state: hasGit ? 'ok' : 'warn',
    detail: hasGit ? 'available' : 'missing — git tools will fail',
    required: false,
  })
  checks.push({
    name: 'ripgrep',
    state: hasRg ? 'ok' : 'warn',
    detail: hasRg ? 'available' : 'missing — grep falls back to a slower reader',
    required: false,
  })

  const userConfig = join(os.homedir(), '.cmdr', 'config.toml')
  const hasUserConfig = await fileExists(userConfig)
  checks.push({
    name: 'config',
    state: 'ok',
    detail: hasUserConfig ? userConfig : `${userConfig} (not created; defaults in use)`,
    required: false,
  })

  const hasProjectFile = await fileExists(join(cwd, 'CMDR.md'))
  checks.push({
    name: 'project',
    state: hasProjectFile ? 'ok' : 'warn',
    detail: hasProjectFile ? 'CMDR.md loaded' : 'no CMDR.md — run /init to add project instructions',
    required: false,
  })

  const toolsets = listToolsets()
  checks.push({
    name: 'toolsets',
    state: 'ok',
    detail: `${toolsets.length} available: ${toolsets.slice(0, 8).join(', ')}…`,
    required: false,
  })

  const ready = PROVIDERS.filter(provider => availability(provider).ready)
  checks.push({
    name: 'providers',
    state: ready.length > 0 ? 'ok' : 'warn',
    detail: `${ready.length}/${PROVIDERS.length} usable: ${ready.map(p => p.name).join(', ')}`,
    required: false,
  })

  const pqc = pqcCapabilities()
  checks.push({
    name: 'post-quantum',
    state: pqc.hybridTlsGroup ? 'ok' : pqc.mlKemCli ? 'warn' : 'warn',
    detail: pqc.verdict,
    required: false,
  })

  checks.push({
    name: 'locale',
    state: 'ok',
    detail: `${getLocale()} (${process.env.CMDR_LANG ? 'CMDR_LANG' : process.env.LANG ? 'LANG' : 'default'})`,
    required: false,
  })

  const servers = config.mcp?.servers ?? []
  checks.push({
    name: 'mcp',
    state: 'ok',
    detail: servers.length === 0
      ? 'no servers configured'
      : `${servers.length} configured: ${servers.map(server => server.name).join(', ')}`,
    required: false,
  })

  const mark = (state: CheckState): string =>
    state === 'ok' ? GREEN('✓') : state === 'warn' ? YELLOW('!') : RED('✗')

  console.log('')
  console.log(`  ${PURPLE.bold(t('doctor.title', {}, 'cmdr doctor'))} ${DIM(cwd)}`)
  console.log('')
  for (const check of checks) {
    console.log(`  ${mark(check.state)} ${WHITE(check.name.padEnd(10))} ${DIM(check.detail)}`)
  }
  console.log('')

  const failures = checks.filter(check => check.required && check.state === 'fail')
  if (failures.length > 0) {
    console.log(`  ${RED(t('doctor.failed', { count: failures.length }, `${failures.length} required check(s) failed`))}`)
    console.log('')
    return 1
  }

  const warnings = checks.filter(check => check.state === 'warn').length
  console.log(
    `  ${
      warnings === 0
        ? GREEN(t('doctor.allPassed', {}, 'All checks passed.'))
        : YELLOW(t('doctor.warnings', { count: warnings }, `${warnings} warning(s), nothing blocking.`))
    }`,
  )
  console.log('')
  return 0
}

/** Read a value the config file holds, for `cmdr config get`. */
export async function readConfigValue(key: string): Promise<string | undefined> {
  const path = join(os.homedir(), '.cmdr', 'config.toml')
  if (!(await fileExists(path))) return undefined
  const text = await readFile(path, 'utf-8')
  const match = text.match(new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(.+)$`, 'm'))
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : undefined
}
