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
it opens the setup wizard. `cmdr doctor` shows the choice and where it came from.

### The setup wizard

The first interactive `cmdr` opens it once; `cmdr setup` reopens it.

1. **Welcome** — a scan of this machine: runtime, API keys already set, Ollama.
2. **Look** — seven themes, with the whole wizard recolouring as you browse.
3. **Provider** — what is ready first (a key found, Ollama running), then the
   popular providers; type to search all 56.
4. **Key** — pasted, never shown. Checked once against that provider's model
   list (and nothing else). A key already in your environment is used where it
   is, not copied.
5. **Model** — the provider's real models, recommended first; type to filter.
6. **Autonomy** — *Ask first* (default), *Full auto* (never asks; for
   unattended Super-Saiyan runs in a repo you can reset), or *Ask for
   everything*.

The key goes to `~/.cmdr/env` (mode 600); the rest to `~/.cmdr/settings.json`.
Esc goes back a step (on the first screen it skips for now); Ctrl+C leaves
without saving. It never runs in CI, with `-p`, or with `CMDR_SKIP_ONBOARDING=1`;
scripts can still use `cmdr setup --model <m>` non-interactively.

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
