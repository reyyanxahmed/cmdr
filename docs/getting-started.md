# Getting Started

[← Back to README](../README.md)

---

## Prerequisites

- **Node.js** ≥ 20
- **A model** — an API key for any of the 56 hosted providers (`cmdr providers`),
  or a local server: [Ollama](https://ollama.ai), LM Studio, vLLM or llama.cpp.
  Neither is needed before installing: the first run asks.

## Install

```bash
npm install -g cmdr-agent
```

## First Run

```bash
cmdr
```

cmdr picks its provider in this order: `--provider`, `CMDR_PROVIDER`, the
provider an explicit `--model` names, the choice saved by `cmdr setup` or the
first run, the first provider with a key in your environment, then a local
Ollama. If none of those is ready — no key, no Ollama running — it does not exit:
it lists the providers, asks for a key (input hidden), saves it to `~/.cmdr/env`
(mode 600) and the choice to `~/.cmdr/settings.json`, and starts. The next
start reads both back. `cmdr doctor` shows the choice and where it came from.

With Ollama running, cmdr offers your installed models to pick from.

### One-shot mode

Pass a prompt directly to run a single task and exit:

```bash
cmdr "fix the failing tests"
```

### Continue a session

```bash
cmdr -c                       # Resume most recent session
cmdr --resume <session-id>    # Resume a specific session
```

## First run

```bash
cmdr setup
```

It writes `~/.cmdr/settings.json`. If a hosted provider key is in the
environment, it takes that provider and its default model; otherwise it checks
Ollama and takes a local model. With neither it writes nothing and names both
ways forward.

## Verify Installation

```bash
cmdr --version
cmdr --help
```

---

**Next:** [Usage →](usage.md)
