---
sidebar_position: 9
title: "Import from Other Agents"
description: "One-command import of an OpenClaw (~/.openclaw), Claude Code (~/.claude), OpenAI Codex CLI (~/.codex), Cursor (~/.cursor), Grok Bot or OpenBot setup into Cmdr — instructions, rules, allowlists, MCP servers, skills, memories and Grok Bot / OpenBot routines."
---

# Import from Other Agents

`cmdr import-agent` imports your existing **OpenClaw**, **Claude Code**, **OpenAI Codex CLI**, **Cursor**, **Grok Bot** or **OpenBot** setup into Cmdr with one command. You always see a per-item plan before anything is written, and `--dry-run` never touches disk.

The command comes from the official **`agent-importers` plugin** from the [plugin catalog](./features/plugins.md), maintained by Nous Research in [NousResearch/hermes-official-plugins](https://github.com/NousResearch/hermes-official-plugins/tree/main/agent-importers).

## The easy way: `cmdr setup`

On a fresh install, `cmdr setup` checks for `~/.openclaw` (or legacy `~/.clawdbot` / `~/.moltbot`), `~/.claude`, `~/.codex`, `~/.cursor` and the Grok Bot desktop app (or a `grok-bot-export*` file in `~/Downloads`) and OpenBot before anything else. When it finds one it asks **"Import your setup from Claude Code?"** (naming what it found); with several found you then pick which from a checklist, all checked. Say yes and setup installs the `agent-importers` plugin from the catalog, unless you already have it, and runs the import below for each pick, preview and confirmation included. For OpenClaw it passes `--migrate-secrets`, as Cmdr' old built-in OpenClaw step did, so your API keys and bot tokens come over and the provider and messaging sections that follow are already filled in. If the import brought a model along with its key, the first choice of "How do you want to power Cmdr?" keeps it (the default). Say no, or have none of these folders, and nothing is installed. Already set up? Run `cmdr migrate` for the same offer, `cmdr migrate <agent>` (`openclaw`, `claude-code`, `codex`, `cursor`, `grok-bot`, `openbot`) to import from one agent, installing the plugin when it is missing, or use the commands below.

## By hand

Install the plugin once per agent:

```bash
cmdr plugins install agent-importers
```

```bash
cmdr import-agent                    # auto-detect ~/.openclaw, ~/.claude, ~/.codex or ~/.cursor
cmdr import-agent openclaw           # import from ~/.openclaw (see the OpenClaw guide)
cmdr import-agent claude-code        # import from ~/.claude
cmdr import-agent codex              # import from ~/.codex
cmdr import-agent cursor             # import from ~/.cursor
cmdr import-agent claude-code --dry-run          # preview only
cmdr import-agent codex --source /path/to/.codex # custom location
cmdr import-agent claude-code --overwrite --yes  # replace conflicts, skip prompts
```

## What gets imported

### OpenClaw (`~/.openclaw`)

OpenClaw has its own guide, **[Migrate from OpenClaw](../guides/migrate-from-openclaw.md)**, with the full mapping (persona, memory, skills, model providers, messaging platforms, agent behaviour, MCP servers and more), the `--preset`, `--migrate-secrets`, `--workspace-target` and `--skill-conflict` flags, the pre-migration backup and `cmdr claw cleanup`. The older spelling `cmdr claw migrate` still works and runs the same import.

### Claude Code (`~/.claude`)

| Claude Code | Cmdr |
|---|---|
| `CLAUDE.md` (global instructions) | Memory entries in `~/.cmdr/memories/MEMORY.md` |
| `settings.json` → `permissions.allow` (`Bash(...)` rules) | `command_allowlist` in `config.yaml` |
| `settings.json` → `permissions.deny` (`Bash(...)` rules) | `approvals.deny` in `config.yaml` |
| `mcpServers` (from `~/.claude.json` and `settings.json`) | `mcp_servers` in `config.yaml` |
| `skills/<name>/` (dirs with `SKILL.md`) | `~/.cmdr/skills/claude-code-imports/<name>/` |
| `commands/*.md` (slash commands) | Skipped with a note — convert them into skills |

Claude's `Bash(npm run test:*)` prefix rules become `npm run test*` globs. Non-`Bash` permission rules (`Read(...)`, `WebFetch`, ...) gate Claude-specific tools and are reported as unmapped rather than imported.

### Codex CLI (`~/.codex`)

| Codex CLI | Cmdr |
|---|---|
| `AGENTS.md` (global instructions) | Memory entries in `~/.cmdr/memories/MEMORY.md` |
| `config.toml` → `[mcp_servers.*]` | `mcp_servers` in `config.yaml` |
| `memories/*.md` | Memory entries in `~/.cmdr/memories/MEMORY.md` |
| `skills/<name>/` (dirs with `SKILL.md`) | `~/.cmdr/skills/codex-imports/<name>/` |

### Cursor (`~/.cursor`)

| Cursor | Cmdr |
|---|---|
| `AGENTS.md` (global instructions) | Memory entries in `~/.cmdr/memories/MEMORY.md` |
| `rules/*.md`, `rules/*.mdc` (User Rules) | Memory entries in `~/.cmdr/memories/MEMORY.md` |
| `mcp.json` → `mcpServers` | `mcp_servers` in `config.yaml` |
| `skills/**/<name>/` (dirs with `SKILL.md`, category folders allowed) | `~/.cmdr/skills/cursor-imports/<name>/` |

`.mdc` frontmatter (`description`, `globs`, `alwaysApply`) is routing metadata for Cursor's rule engine and is stripped; only the rule body is imported. A skill is the folder holding `SKILL.md`, so `skills/shipping/land-it/` imports as `cursor-imports/land-it/`; two skills with the same name in different folders are reported as a conflict.

### Grok Bot

Grok Bot keeps your Bots, routines and skills in its cloud account and has no export button, so each Bot exports itself. Run `cmdr migrate grok-bot` (or `cmdr import-agent grok-bot`): with no export yet it prints a message to paste into a Bot's chat. The Bot writes `grok-bot-export.json` (or replies with one JSON block) without changing anything; download it and run `cmdr import-agent grok-bot --source <file>`. Files saved as `~/Downloads/grok-bot-export*` are found without `--source`. Repeat per Bot, into the cmdr that should own its work (`cmdr -p <profile> ...`).

| Grok Bot | Cmdr |
|---|---|
| Routine on a schedule | [Cron job](./features/cron.md) `<Bot>: <routine>` with the same schedule, time zone and skills, created **paused** |
| Routine on an event (Slack, GitHub, email, webhook, ...) | Its instruction and trigger saved to `grok-bot-import/<bot>-event-routines.md` to rebuild |
| Skills | `skills/grok-bot-imports/<name>/` |
| What the Bot remembers / facts about you | `memories/MEMORY.md` / `memories/USER.md` |
| The Bot's role | `SOUL.md` while it still holds Cmdr' default, else memory entries |
| Apps with a remote MCP URL | `mcp_servers` in `config.yaml` |

Routines arrive paused so they don't run twice while the Grok copy is still on: turn it off in Grok Bot, then `cmdr cron resume <id>` (the import prints each id), or pass `--activate-routines`. Point a job's output somewhere with `cmdr cron edit <id> --deliver telegram`. An export carrying credential-looking keys is refused, and token-shaped text is redacted.

### OpenBot

`cmdr migrate openbot` (or `cmdr import-agent openbot`) reads the OpenBot desktop app's local database (`openbot.db` in `~/Library/Application Support/OpenBot`, `~/.config/OpenBot` or `%APPDATA%\OpenBot`; read-only, so OpenBot can stay open) and each agent's workspace under `~/OpenBot/Agents`. Routines become paused cron jobs with the same schedule and time zone, the agent's description becomes `SOUL.md` (or memory entries), its memories go to `memories/MEMORY.md`, its workspace skills to `skills/openbot-imports/`, and MCP servers to `config.yaml` with secret-looking env vars stripped. `--bot <name>` picks agents; `cmdr -p <profile> ...` gives an OpenBot agent its own cmdr. Chats and provider accounts stay in OpenBot.

## What is never imported

**API keys and credentials.** (OpenClaw is the one exception: its allowlisted API keys and bot tokens come over only when you pass `--migrate-secrets`.) Credential files (`~/.claude/.credentials.json`, `~/.codex/auth.json`, `~/.cursor/cli-config.json`) are never read, and MCP server environment variables or headers with secret-looking names (`*_TOKEN`, `*_API_KEY`, `Authorization`, ...) are stripped and listed in the report so you can re-add them deliberately. Run `cmdr setup` to configure providers, or add secrets to `~/.cmdr/.env`.

## Behavior notes

- **Preview first, always.** The command prints the full plan before applying; in non-interactive sessions it stops at the preview unless you pass `--yes`.
- **Merges, not replaces.** Memory entries are deduplicated against your existing `MEMORY.md`; allowlist/denylist patterns merge with what's already in `config.yaml`.
- **Conflicts are skipped by default.** An MCP server or skill that already exists in Cmdr is reported as a conflict; pass `--overwrite` to replace it.
- **Malformed files don't abort the run.** A broken `settings.json` or `config.toml` becomes a per-item error in the report while everything else still imports.

## Keeping imports in sync

Every successful Claude Code, Codex CLI or Cursor import registers its source (and the digest of everything it read) in `~/.cmdr/import-sync.json`. When the other agent's setup changes later — new skills, edited `CLAUDE.md`/`AGENTS.md`, added MCP servers — pull the changes in with:

```bash
cmdr import-agent --sync            # re-import every changed source
cmdr import-agent --sync --dry-run  # preview what a sync would do
```

Sync is prompt-free and cheap: sources whose files are unchanged are skipped by digest comparison, so it is safe to run on a schedule (e.g. a daily [cron job](features/cron.md)). Rules:

- **Memory and config merges stay deduplicating** — a sync never duplicates entries or patterns you already have.
- **Skills previously imported by `import-agent` are refreshed in place** when the source copy changes.
- **Skills you created or modified under the import category yourself are never clobbered** — they keep normal conflict semantics (use `--overwrite` on a manual run to force).
- **Credential files never trigger a sync** — token refreshes in `~/.claude/.credentials.json` or `~/.codex/auth.json` are ignored by the digest, and secrets are still stripped from anything imported.

This mirrors ChatGPT Work's *Settings > Import* automatic updates, adapted to an explicit, inspectable command instead of a background service.

The manifest is per agent. An agent created with `cmdr profile create <name> --clone --sync-imports` carries it over, so `cmdr -p <name> import-agent --sync` keeps pulling from the same external trees (see [Agents](./profiles.md#keep-a-clones-imported-agent-setups-synced---sync-imports)).

## Upgrading from a version with `import-agent` built in

`cmdr import-agent` and `cmdr claw` used to ship inside Cmdr core. The commands, their flags and the `import-sync.json` manifest are unchanged in the plugin:

- **Agents with a registered sync source** (an `import-sync.json`, which scheduled `--sync` runs read) get the plugin installed automatically by `cmdr update`, or on the first start after updating (this honours `security.allow_lazy_installs`). If you later remove it (`cmdr plugins remove agent-importers`), it stays removed.
- **Everyone else** installs it when they next need it: a fresh `cmdr setup` that finds one of these agents offers it, and running `cmdr import-agent` or `cmdr claw` without the plugin prints the install command.
