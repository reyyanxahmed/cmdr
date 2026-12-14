<div align="center">

<a href="assets/cmdr-banner.svg"><img src="assets/cmdr-banner.svg" alt="cmdr" width="520"></a>

**Multi-agent AI coding in your terminal — local or hosted, 50+ providers.**

[![CI](https://github.com/reyyanxahmed/cmdr/actions/workflows/ci.yml/badge.svg)](https://github.com/reyyanxahmed/cmdr/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/cmdr-agent)](https://www.npmjs.com/package/cmdr-agent)
[![npm downloads](https://img.shields.io/npm/dw/cmdr-agent)](https://www.npmjs.com/package/cmdr-agent)
[![GitHub stars](https://img.shields.io/github/stars/reyyanxahmed/cmdr?style=social)](https://github.com/reyyanxahmed/cmdr)
[![Lines of Code](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/reyyanxahmed/cmdr/main/.github/badges/loc.json)](https://github.com/reyyanxahmed/cmdr)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Getting Started](docs/getting-started.md) · [Usage](docs/usage.md) · [Configuration](docs/configuration.md) · [Benchmarks](docs/benchmarks.md)

</div>

---

## What is cmdr?

**cmdr** is an AI coding assistant that runs **on your machine** with [Ollama](https://ollama.ai), or against **56 providers** with your own API key — OpenAI, Anthropic, Gemini, Mistral, Codex, Groq, DeepSeek, OpenRouter, xAI and the rest. Nothing is contacted until you pick one, and the key stays in your environment.

```bash
npm install -g cmdr-agent
cmdr
```

## Contents

- [Screenshots](#screenshots)
- [Highlights](#highlights)
- [Quick Start](#quick-start)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## Screenshots

<p align="center">
  <a href="https://www.npmjs.com/package/cmdr-agent"><img src="https://img.shields.io/npm/v/cmdr-agent" alt="cmdr on npm"></a>
  <br>
  <em><code>npm install -g cmdr-agent</code></em>
</p>

<details>
<summary><strong>More screenshots</strong></summary>
<br>

<p align="center">
  <img src="screenshots/interactive-repl.png" alt="Interactive model picker" width="700">
  <br>
  <em>Interactive model picker — choose from your locally available Ollama models on startup</em>
</p>

<p align="center">
  <img src="screenshots/tool-calling.png" alt="Welcome banner and session dashboard" width="700">
  <br>
  <em>Session dashboard with model info, permission mode, status bar, and operator boot sequence</em>
</p>

<p align="center">
  <img src="screenshots/status-bar.png" alt="Context window usage breakdown" width="700">
  <br>
  <em>Real-time context window tracking — see token usage, remaining capacity, and per-component breakdown</em>
</p>

</details>

## Highlights

| | Feature | |
|---|---|---|
| 🔒 | **Local or hosted** | Ollama on your machine, or any of 56 providers with a key |
| ☁️ | **56 providers** | OpenAI, Anthropic, Gemini, Mistral, Codex, Groq, DeepSeek, OpenRouter, xAI, and the rest — `cmdr providers` |
| 🤖 | **Multi-agent teams** | Code review, full-stack, security audit presets |
| 🛠 | **Toolsets** | Files, shell, processes, git, web, browser, RAG search — selected per run with `--toolsets` |
| ✅ | **Human-in-the-loop** | Approve, deny, or always-allow each tool call |
| 🧠 | **Context compaction** | Multi-stage strategy keeps long conversations in bounds |
| 🔌 | **Plugins & MCP** | Extend with npm modules or Model Context Protocol servers |
| 💾 | **Session persistence** | Auto-save, resume, `--continue`, checkpoints, branches |
| ↩️ | **Undo** | `/undo` reverts any file change the agent made |
| 📊 | **Token tracking** | `/cost` for per-session usage breakdown |
| 📁 | **Project awareness** | Reads `CMDR.md` for project-specific instructions |
| 🌐 | **HTTP API** | `cmdr serve` exposes REST + SSE endpoints |
| 🖼️ | **Vision** | Attach images to prompts with `--image` |
| 🎯 | **Effort levels** | `--effort low\|medium\|high\|xhigh\|ultra` sets the depth (`max` is the old name for ultra) |
| 🔍 | **RAG indexing** | Index codebases and search with embeddings |
| 🌿 | **Branching** | Fork, switch, and merge conversation branches |
| ✅ | **Checkpoints** | Save and restore conversation snapshots |
| 🐾 | **Buddy** | Deterministic ASCII companion that levels up as you code |
| 👁️ | **Daemon mode** | Watch files and run commands on change |
| 🌐 | **Browser agent** | Optional Playwright-based browser automation |
| 🧩 | **VS Code extension** | `@cmdr` chat, inline completions, code actions |
| 🔐 | **Post-quantum transport** | TLS 1.3 with a hybrid PQC group where the runtime offers one, read back per request |
| 🛡 | **Security toolset** | Hashes, signatures, TLS posture probes, ML-KEM, CBOM export — `cmdr --toolsets security` |
| 🔏 | **Post-quantum signatures** | ML-DSA-44/65/87 through the OpenSSL binary, sign and verify, not simulated |
| 🎞 | **Mascot & rain** | a cadet that animates with the effort level, and `cmdr rain` — pure animation, no shaded art |
| 🖥 | **Desktop approvals** | `cmdr serve --approvals remote` holds a tool call for a card that shows its diff |
| 🧩 | **Editors (ACP)** | `cmdr acp` speaks the Agent Client Protocol on stdio, for Zed and other editors |
| ☁️ | **Cloud providers** | MiniMax and Z.ai, plus the portal-hosted tool gateway, each with its own key |
| 📦 | **Execution backends** | Local, one hardened Docker container, or ssh — chosen per command |
| 🚀 | **First-run setup** | `cmdr setup` checks Ollama, picks a coding model, writes the config |
| 🔁 | **Migration** | `cmdr import` reads Claude, Codex, OpenCode and Cursor settings |

## Quick Start

```bash
# 1. A model: local with Ollama, or hosted with a key
ollama pull qwen3-coder:latest
# or: export OPENAI_API_KEY=...

# 2. Install cmdr
npm install -g cmdr-agent

# 3. Go — setup writes the provider and the model
cmdr setup
cmdr
```

The command is `cmdr`; `cmdr-agent` works too, for the package name.

```bash
# One-shot mode
cmdr "fix the failing tests"

# Pick a model
cmdr -m llama3.1:8b

# Multi-agent review
cmdr --team review

# Attach an image
cmdr --image screenshot.png "what's wrong with this UI?"

# Control reasoning depth
cmdr --effort max "architect a plugin system"

# Quick mode (alias for --effort low)
cmdr --fast "rename this variable"

# Start HTTP API server
cmdr serve --port 3120 --model qwen3-coder:latest

# Daemon mode — watch and react
cmdr daemon start --watch src --on-change "npm test"

# First run
cmdr setup

# The mascot, then the rain
cmdr mascot --effort ultra
cmdr rain --rain-color '#2dd4bf' --rain-duration 8

# Desktop with approval cards and diffs
cmdr serve --approvals remote

# Editor integration
cmdr acp

# Import settings from another agent (dry run first)
cmdr import --dry-run

# Narrow the tools for this run
cmdr --toolsets core,git "fix the failing tests"
cmdr --toolsets safe "explain the auth flow"

# What is wired up?
cmdr doctor

# Security work
cmdr pqc status                 # what this machine can do, honestly
cmdr pqc probe example.com      # what a host negotiates
cmdr --toolsets security "review src/auth for weak cryptography"
```

## Documentation

| Page | Description |
|------|-------------|
| [Getting Started](docs/getting-started.md) | Installation, first run, verify |
| [Usage](docs/usage.md) | CLI flags, slash commands, built-in tools |
| [Multi-Agent Teams](docs/multi-agent.md) | Team presets and orchestration |
| [Plugins & MCP](docs/plugins.md) | Plugin system and MCP integration |
| [Configuration](docs/configuration.md) | Config files, env vars, permissions, CMDR.md |
| [Benchmarks](docs/benchmarks.md) | Eval suite and HumanEval results |
| [Architecture](docs/architecture.md) | Project structure and development setup |
| [Editors (ACP)](docs/acp.md) | Agent Client Protocol for Zed and other editors |
| [Desktop](docs/desktop.md) | The page, approval cards, auto-update, the graphics |
| [Security](docs/security.md) | Post-quantum transport, ML-KEM, ML-DSA, CBOM |

## What's New in v4

- **`cmdr setup`** — first run: checks Ollama, picks a model, writes the config
- **`cmdr import`** — brings model and MCP servers over from Claude, Codex, OpenCode and Cursor
- **`cmdr mascot` / `cmdr intro`** — one mascot, an animation per effort level, drawn as frames
- **`cmdr rain`** — the cinematic rain, all text
- **Effort levels** — `low`, `medium`, `high`, `xhigh`, `ultra` (`max` still works)
- **Post-quantum signatures** — ML-DSA-44/65/87 through the OpenSSL binary, verified round trip
- **Execution backends** — local, one hardened Docker container, or ssh, per command
- **Desktop approvals** — `cmdr serve --approvals remote` shows the diff and holds the call
- **Editors** — `cmdr acp` speaks the Agent Client Protocol on stdio
- **56 providers** — OpenAI, Codex, Anthropic, Gemini, Mistral, Groq, DeepSeek, OpenRouter, xAI and the rest, each with its key; Ollama is optional
- **More providers** — MiniMax and Z.ai, plus the portal-hosted tool gateway
- **Skill ledger** — `cmdr skills ledger` shows which skill, from where, used how often
- **Brand graphics** — one wordmark: the terminal banner, the SVG, the desktop mark and the favicon

## What's New in v3

- **`cmdr serve`** — HTTP API with REST and SSE streaming endpoints
- **Effort levels** — Replace `--think` with `--effort low|medium|high|max`
- **Vision input** — `--image` / `/image` for multimodal prompts
- **Conversation branching** — `/fork`, `/switch`, `/merge` branches
- **Checkpoints** — Save and restore conversation snapshots
- **RAG indexing** — `/index` a codebase, `/search` with embeddings
- **Code review** — `/review` with staged, range, and path options
- **Daemon mode** — `cmdr daemon start --watch src --on-change "npm test"`
- **Browser agent** — Playwright automation with `--browser`
- **Buddy system** — ASCII companion pet that levels up (disable with `--no-buddy`)
- **VS Code extension** — `@cmdr` chat participant, inline completions, code actions
- **SDK exports** — Use cmdr as a library: `import { Agent, createAdapter } from 'cmdr-agent'`

## Parity matrix

[parity/matrix.md](parity/matrix.md) tracks, row by row, how cmdr stands against
the agent surface it targets: what is cmdr's own code, what runs on the vendored
engine, what is partial, and what is not built. Regenerate with `npm run parity`;
a row claiming coverage of something cmdr does not register fails `npm test`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) — Reyyan Ahmed
