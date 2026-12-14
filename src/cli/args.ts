/**
 * CLI argument parsing.
 */

import type { EffortLevel } from '../core/types.js'

export interface CliArgs {
  model?: string
  ollamaUrl?: string
  provider?: string
  help?: boolean
  version?: boolean
  prompt?: string
  dangerouslySkipPermissions?: boolean
  resume?: string
  continue?: boolean
  verbose?: boolean
  cwd?: string
  team?: string
  maxTurns?: number
  outputFormat?: 'text' | 'json' | 'stream-json'
  effort?: EffortLevel
  fast?: boolean
  image?: string
  // serve subcommand
  serve?: boolean
  port?: number
  host?: string
  // buddy
  noBuddy?: boolean
  // daemon subcommand
  daemon?: string  // 'start' | 'status' | 'stop'
  watch?: string[]
  onChange?: string
  // browser
  browser?: boolean
  // toolset selection
  toolsets?: string[]
  doctor?: boolean
  tools?: boolean
  config?: string
  configKey?: string
  configValue?: string
  configRaw?: boolean
  locale?: string
  localeValue?: string
  pqc?: string
  pqcTarget?: string
  setup?: boolean
  importAgent?: string
  dryRun?: boolean
  skills?: string
  acp?: boolean
  update?: string
  approvals?: string
  intro?: string
  mascot?: boolean
  providersList?: boolean
  rain?: string
  rainColor?: string
  rainSpeed?: number
  rainDensity?: number
  rainDuration?: number
  // super-saiyan
  saiyan?: string
  verify?: string
  tokenBudget?: number
  legTurns?: number
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {}
  let i = 0

  while (i < argv.length) {
    const arg = argv[i]

    switch (arg) {
      case '--model':
      case '-m':
        args.model = argv[++i]
        break
      case '--ollama-url':
      case '-u':
        args.ollamaUrl = argv[++i]
        break
      case '--provider':
        args.provider = argv[++i]
        break
      case '--help':
      case '-h':
        args.help = true
        break
      case '--version':
      case '-v':
        args.version = true
        break
      case '--prompt':
      case '-p':
        args.prompt = argv[++i]
        break
      case '--dangerously-skip-permissions':
        args.dangerouslySkipPermissions = true
        break
      case '--resume':
      case '-r':
        args.resume = argv[++i]
        break
      case '--continue':
      case '-c':
        args.continue = true
        break
      case '--cwd':
        args.cwd = argv[++i]
        break
      case '--verbose':
        args.verbose = true
        break
      case '--max-turns':
        args.maxTurns = parseInt(argv[++i], 10)
        break
      case '--team':
      case '-t':
        args.team = argv[++i]
        break
      case '--output-format':
        args.outputFormat = argv[++i] as 'text' | 'json' | 'stream-json'
        break
      case '--effort':
      case '-e':
        args.effort = argv[++i] as EffortLevel
        break
      case '--fast':
        args.fast = true
        break
      case '--image':
      case '-i':
        args.image = argv[++i]
        break
      case 'serve':
        args.serve = true
        break
      case 'pqc':
        args.pqc = argv[++i] || 'status' // status|probe|cbom
        if (args.pqc === 'probe' || args.pqc === 'cbom') args.pqcTarget = argv[++i]
        break
      case 'locale':
        args.locale = argv[++i] // show|list|set
        if (args.locale === 'set') args.localeValue = argv[++i]
        break
      case 'saiyan':
      case 'super-saiyan': {
        // Goal words run until the first flag, so flags may follow the goal.
        const words: string[] = []
        while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) words.push(argv[++i])
        args.saiyan = words.join(' ')
        break
      }
      case '--verify':
        args.verify = argv[++i]
        break
      case '--budget':
      case '--token-budget':
        args.tokenBudget = parseInt(argv[++i], 10) || undefined
        break
      case '--leg-turns':
        args.legTurns = parseInt(argv[++i], 10) || undefined
        break
      case 'doctor':
        args.doctor = true
        break
      case 'setup':
        args.setup = true
        break
      case 'mascot':
        args.mascot = true
        break
      case 'providers':
        args.providersList = true
        break
      case 'intro': {
        const next = argv[i + 1]
        if (next && !next.startsWith('-')) { args.intro = next; i++ } else args.intro = 'mascot'
        break
      }
      case 'rain': {
        const next = argv[i + 1]
        if (next && !next.startsWith('-')) { args.rain = next; i++ } else args.rain = 'cinematic'
        break
      }
      case 'import': {
        const next = argv[i + 1]
        if (next && !next.startsWith('-')) { args.importAgent = next; i++ } else args.importAgent = 'all'
        break
      }
      case '--dry-run':
        args.dryRun = true
        break
      case 'skills':
        args.skills = argv[++i] || 'ledger'
        break
      case 'acp':
        args.acp = true
        break
      case 'update':
        args.update = argv[++i] || 'check'
        break
      case '--approvals':
        args.approvals = argv[++i] || 'remote'
        break
      case '--intro': {
        const next = argv[i + 1]
        if (next && !next.startsWith('-')) { args.intro = next; i++ } else args.intro = 'mascot'
        break
      }
      case '--rain': {
        const next = argv[i + 1]
        if (next && !next.startsWith('-')) { args.rain = next; i++ } else args.rain = 'cinematic'
        break
      }
      case '--rain-color':
        args.rainColor = argv[++i]
        break
      case '--rain-speed':
        args.rainSpeed = Number(argv[++i]) || undefined
        break
      case '--rain-density':
        args.rainDensity = Number(argv[++i]) || undefined
        break
      case '--rain-duration':
        args.rainDuration = Number(argv[++i]) || undefined
        break
      case 'config':
        args.config = argv[++i] // get|set|unset|list
        if (args.config === 'get' || args.config === 'set' || args.config === 'unset') {
          args.configKey = argv[++i]
          if (args.config === 'set') args.configValue = argv[++i]
        }
        break
      case '--raw':
        args.configRaw = true
        break
      case 'tools':
        args.tools = true
        break
      case 'daemon':
        args.daemon = argv[++i] // start|status|stop
        break
      case '--watch':
        if (!args.watch) args.watch = []
        args.watch.push(argv[++i])
        break
      case '--on-change':
        args.onChange = argv[++i]
        break
      case '--port':
        args.port = parseInt(argv[++i], 10)
        break
      case '--host':
        args.host = argv[++i]
        break
      case '--no-buddy':
        args.noBuddy = true
        break
      case '--browser':
        args.browser = true
        break
      case '--toolsets':
        args.toolsets = (argv[++i] ?? '').split(',').map(t => t.trim()).filter(Boolean)
        break
      default:
        // If no flag prefix, treat as inline prompt
        if (!arg.startsWith('-') && !args.prompt) {
          args.prompt = argv.slice(i).join(' ')
          i = argv.length
        }
        break
    }

    i++
  }

  return args
}

export function printHelp(): void {
  console.log(`
  cmdr — local-first multi-agent coding tool

  Usage:
    cmdr [options] [prompt]
    cmdr saiyan <goal> [--verify <cmd>] [--max-turns N] [--budget TOKENS]
    cmdr saiyan resume [id] | cmdr saiyan status
    cmdr serve [options]
    cmdr setup | cmdr import [claude|codex|opencode|cursor|all]
    cmdr doctor | cmdr tools | cmdr config <get|set|unset|list>
    cmdr skills ledger | cmdr acp | cmdr mascot | cmdr intro | cmdr rain
    cmdr providers
    cmdr pqc [status|probe <host>|cbom [path]]

  Options:
    -m, --model <name>       Set the model (auto-detects if omitted)
    --provider <name>        Provider: ollama, openai, anthropic, qwen,
                              openrouter, xai, minimax, zai, gemini, portal
    -u, --ollama-url <url>   Ollama server URL (default: http://localhost:11434)
    -p, --prompt <text>      Run a single prompt and exit
    -r, --resume <id>        Resume a previous session
    -c, --continue           Resume most recent session for this directory
    -t, --team <preset>      Run in team mode (review, fullstack, security)
    --cwd <path>             Set working directory
    --verbose                Print full tool output (default: collapsed)
    --max-turns <n>          Maximum agent turns before stopping
    --output-format <fmt>    Output format: text (default), json, stream-json
    -e, --effort <level>     Effort level: low, medium (default), high, xhigh, ultra
    --fast                   Alias for --effort low
    -i, --image <path>       Attach an image to the prompt (vision models)
    --no-buddy               Disable buddy companion on startup
    --toolsets <names>       Toolsets for this run, comma separated (e.g. core,git,web)
    --browser                Enable browser automation tools (requires playwright-core)
    cmdr mascot              Play the mascot's animation for the effort level
    --intro                  Play the mascot's animation before the session
    --rain [scene]           Play the rain (--rain-color, --rain-speed,
                              --rain-density, --rain-duration)
    --approvals <mode>       For serve: remote holds calls for a desktop card
    -h, --help               Show this help
    -v, --version            Show version
    --dangerously-skip-permissions  Auto-approve all tool calls (yolo mode)

  Super-saiyan options (run a goal until it is done):
    --verify <cmd>           Completion is accepted only when this exits 0
    --max-turns <n>          Total turn budget across the run (default 200)
    --budget <tokens>        Total token budget (default: none)
    --leg-turns <n>          Turns between compaction checkpoints (default 25)
    Exit code: 0 completed, 2 blocked/stalled/exhausted, 1 failed

  Serve options:
    --port <n>               HTTP server port (default: 4141)
    --host <addr>            HTTP server host (default: 127.0.0.1)

  Daemon options:
    --watch <path>           Directory to watch (repeatable)
    --on-change <cmd>        Command to run on file change

  Examples:
    cmdr                           Start interactive REPL
    cmdr setup                     First run: check Ollama, pick a model
    cmdr intro                     The wordmark assembles, then start
    cmdr rain --rain-duration 8     The cinematic rain, then exit
    cmdr "fix the failing tests"   Run a single prompt
    cmdr saiyan "make CI green" --verify "npm test"
                                   Keep going until npm test passes
    cmdr -m llama3.1:8b            Start with a specific model
    cmdr serve --port 8080         Start HTTP/SSE server
    cmdr daemon start --watch src/ --on-change "npm run lint"
`)
}
