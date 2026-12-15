# Getting started

[← Back to README](../README.md)

## Install

```bash
npm install -g cmdr-agent     # Node.js 20 or newer; `cmdr` and `cmdr-agent` both work
cmdr
```

The first run prepares cmdr's engine once, in about 15 seconds:

1. downloads the engine's pinned `uv` for your platform and checks it against the sha256 the engine
   pins (a `uv` already on your `PATH` is the fallback when the download is not possible);
2. installs a managed Python 3.14 and the engine's locked dependencies — exactly the versions the
   engine was tested with — into `~/.cmdr/runtime/engine-<version>`;
3. starts the engine. On a new profile that means the setup wizard.

Later runs start in well under a second. Nothing outside `~/.cmdr` is written.

| Variable | Effect |
|---|---|
| `CMDR_HOME` | the engine's home (default `~/.cmdr`) |
| `CMDR_ENGINE_RUNTIME` | where the runtime goes (default `~/.cmdr/runtime`) |
| `CMDR_UV` | use this `uv` binary instead of the pinned one |
| `CMDR_NODE` | the Node.js the terminal UI runs on (default: the one running cmdr) |

`cmdr runtime status` shows the runtime; `cmdr runtime reset` removes it so the next run rebuilds it.

## Set up a model

```bash
cmdr setup        # the wizard: provider and key, model, tools
cmdr model        # change the default model and provider later
cmdr doctor       # check everything
```

Keys already in your environment (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, …)
are picked up. A local or self-hosted OpenAI-compatible server works too:

```bash
cmdr config set model.provider custom
cmdr config set model.base_url http://localhost:8080/v1
cmdr config set model.default <model>
```

## Work

```bash
cmdr                       # interactive session; `cmdr --tui` for the full-screen terminal UI
cmdr chat -q "explain this repo" --oneshot
cmdr saiyan "make CI green" --verify "npm test"     # see super-saiyan.md
```

Inside a session, `/help` lists the commands. The engine's documentation covers everything else —
skills, plugins, MCP, subagents, cron, kanban, profiles, memory, approvals:
[`vendor/engine/apps/docs/content/en`](../vendor/engine/apps/docs/content/en).

## Coming from cmdr 4

cmdr 5 replaces cmdr 4's runtime. On its first run it moves cmdr 4's files (`sessions/`,
`settings.json`, `env`, …) from `~/.cmdr` to `~/.cmdr/legacy-v4/` — nothing is deleted — and the
setup wizard runs. API keys exported in your shell carry over as they are.

## Update and remove

```bash
cmdr update                    # npm install -g cmdr-agent@latest; the new version sets up its runtime once
npm uninstall -g cmdr-agent    # your data stays in ~/.cmdr until you delete it
```
