# Usage

[← Back to README](../README.md)

---

## CLI Flags

| Flag | Description |
|------|-------------|
| `-m, --model <name>` | Set the model |
| `--provider <name>` | Any name from `cmdr providers` (56: `openai`, `anthropic`, `mistral`, `codex`, …); default: the first key present, else Ollama |
| `-u, --ollama-url <url>` | Ollama server URL |
| `-p, --prompt <text>` | Run a single prompt and exit |
| `-r, --resume <id>` | Resume a previous session |
| `-c, --continue` | Resume most recent session for this directory |
| `-t, --team <preset>` | Run with a multi-agent team (`review`, `fullstack`, `security`) |
| `-e, --effort <level>` | Set effort level: `low`, `medium`, `high`, `xhigh`, `ultra` (`max` is the old name for `ultra`) |
| `-i, --image <path>` | Attach an image to the prompt (base64-encoded) |
| `--fast` | Alias for `--effort low` |
| `--browser` | Enable Playwright browser tools |
| `--intro` | Play one loop of the mascot's animation, then the session |
| `--rain [scene]` | Play the rain, then exit; `--rain-color`, `--rain-speed`, `--rain-density`, `--rain-duration` |
| `--approvals <mode>` | For `serve`: `remote` holds tool calls for a desktop approval card |
| `--toolsets <names>` | Toolsets for this run, comma separated (`core`, `safe`, `web,terminal`, or a preset) |
| `--no-buddy` | Disable the buddy companion |
| `--cwd <path>` | Set working directory |
| `--verbose` | Print full tool output |
| `--dangerously-skip-permissions` | Auto-approve all tool calls |
| `--max-turns <n>` | Limit agent tool-call turns |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

## Subcommands

### `cmdr saiyan`

Super-Saiyan mode: run a goal until it is done, not until the turn cap.

```bash
cmdr saiyan "make CI green" --verify "npm test"
cmdr saiyan "port the CLI to commander" --max-turns 300 --budget 2000000
cmdr saiyan resume            # the latest unfinished run in this directory
cmdr saiyan resume ss-20261214-214700-ab12
cmdr saiyan status
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--verify <cmd>` | none | A completion claim is accepted only when this exits 0 |
| `--max-turns <n>` | 200 | Turns across the whole run |
| `--budget <tokens>` | none | Input + output tokens across the whole run |
| `--leg-turns <n>` | 25 | Turns between compaction checkpoints |
| `--output-format json` | text | Print the final ledger as JSON (`stream-json` streams events) |

The run ends `completed` (goal_complete accepted), `blocked` (the model says
what it needs), `exhausted` (a budget), `stalled` (no progress after nudges),
`failed` (repeated errors) or `stopped` (Ctrl+C). Exit code: 0 completed,
2 blocked/stalled/exhausted/stopped, 1 failed. The ledger is kept in
`.cmdr/saiyan/<id>.json`; add `.cmdr/` to `.gitignore` if you don't want it
committed.

Headless runs, like `-p`, execute tool calls without approval prompts. Run
them in a checkout or container you are happy for the agent to change.

### `cmdr setup`

First run: if a hosted provider key is in the environment, it writes that
provider and its default model to `~/.cmdr/settings.json`; otherwise it checks
Ollama at `CMDR_OLLAMA_URL` (default `http://localhost:11434`) and writes the
local provider. With neither, it writes nothing and names both ways forward. It
never pulls a model.

```bash
cmdr setup
cmdr setup --model qwen3-coder:latest
```

### `cmdr import`

Reads the settings other agents actually write, and maps what has an equivalent:

| Source | Read |
| --- | --- |
| Claude Code | `~/.claude/settings.json` — model, allow rules |
| Codex | `~/.codex/config.toml` — model, provider, `[mcp_servers.*]` |
| OpenCode | `~/.config/opencode/opencode.json` — model, `mcp` servers |
| Cursor | `.cursor/mcp.json` or `~/.cursor/mcp.json` — `mcpServers` |

```bash
cmdr import --dry-run        # print the plan, write nothing
cmdr import codex            # one source
cmdr import all              # every source it finds
```

A server named twice keeps the first and is reported. API keys are not copied: they stay in the environment.

### `cmdr skills ledger`

Which skill, from where, used how often — and whether it changed since it was last used.

```bash
cmdr skills ledger
```

### `cmdr acp`

Speaks the Agent Client Protocol on stdio, for editors that drive an agent (Zed, and any other ACP client). See [Editors](acp.md).

```bash
cmdr acp
```

### `cmdr mascot`

One mascot, `cadet`, with an animation per effort level. It is pure animation: three
lines of text that move, not a shaded picture. The frames are data, so the same
animation plays in the status bar and in `cmdr mascot`.

| Effort | State | Cadence | Animation |
| --- | --- | --- | --- |
| `low` | idle | 900 ms | asleep: the antenna blinks, a z drifts off |
| `medium` | working | 520 ms | typing, one keystroke at a time |
| `high` | focused | 320 ms | arms working, a spark on each pass |
| `xhigh` | overdrive | 200 ms | sparks at the antenna and the arm |
| `ultra` | radiant | 130 ms | the cadet burns bright, the halo turns |

```bash
cmdr mascot                  # the animation for the current effort
cmdr mascot --effort ultra    # a specific state
cmdr --effort xhigh          # the status bar animates at that cadence
```

In the status bar it is the one-line form, animated at the state's cadence; with no
terminal, `cmdr mascot` prints every state's frames instead of pretending to move them.
`max` is accepted as the old name for `ultra`, and an unknown level is named and
replaced with `medium`.

### `cmdr intro` and `cmdr rain`

The two animations, both drawn as text by the terminal itself:

```bash
cmdr intro                          # one loop of the mascot, then the session
cmdr rain --rain-color '#2dd4bf' --rain-duration 8
```

`--intro` and `--rain` are the same commands as flags. Both are skipped where there is no terminal: the intro prints the mascot summary, and the rain prints a message.

### `cmdr providers`

The catalogue: 56 providers, their default model, the variable each one reads
and whether it is ready. Ollama is one local entry, not a requirement.

```bash
cmdr providers
cmdr --provider mistral -m mistral-large-latest
```

### `cmdr tools`

List the toolsets and what each one selects.

```bash
cmdr tools
cmdr --toolsets core,git,web "fix the failing tests"
cmdr --toolsets safe "read this codebase and explain the auth flow"
```

A toolset is a named group over the tool registry. `core` is what a coding
session needs; `safe` is read-only (no writes, no shell, no network);
`cmdr`, `cmdr-cli`, `cmdr-telegram` and `cmdr-safe` are presets. An unknown
name is an error rather than a silent omission — a typo that quietly removed
tools would be worse than a failed run. Plugin, MCP and browser tools are always
kept: they are opt-in by installation, not by toolset.

### `cmdr config`

Read and write `~/.cmdr/config.toml`. Values are validated against the same
schema the loader uses, so a setting that would make the next start fall back to
defaults is refused instead of saved.

```bash
cmdr config list
cmdr config get defaultModel
cmdr config get defaultModel --raw      # what the file says, not the effective value
cmdr config set defaultModel qwen3-coder:latest
cmdr config set permissions.allowNetwork true
cmdr config unset maxTurns
```

### `cmdr pqc`

```bash
cmdr pqc status               # what this machine can actually do
cmdr pqc probe github.com     # negotiated TLS group and certificate
cmdr pqc cbom .               # crypto bill of materials, CycloneDX 1.6
```

See [Security](security.md) for what is and is not post-quantum, and why.

### `cmdr locale`

```bash
cmdr locale              # what is active, and where the choice came from
cmdr locale list         # shipped locales and how complete each one is
cmdr locale set es       # persists to ~/.cmdr/locale
CMDR_LANG=zh-CN cmdr     # or per run
```

English, Spanish, Chinese (zh-CN) and Urdu (ur-pk) ship complete. Urdu is
right-to-left; the UI reads the flag rather than guessing from the text.

### `cmdr doctor`

Check what is wired up, without changing anything:

```bash
cmdr doctor
```

It reports node, platform, provider, model, whether the inference endpoint
answers, whether the vendored engine is present, git, ripgrep, a user config
file, a project `CMDR.md`, the toolset catalogue and configured MCP servers.
Required checks (node, platform) fail the command with exit 1; the rest warn.

### `cmdr serve`

Start an HTTP API server.

```bash
cmdr serve --port 3120 --host 127.0.0.1 --model qwen3-coder:latest
```

| Flag | Default | Description |
|------|---------|-------------|
| `--port <n>` | `3120` | Server port |
| `--host <addr>` | `127.0.0.1` | Bind address |
| `-m, --model <name>` | — | Model to use |

**Endpoints:**

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/chat` | Send a message, get a JSON response |
| `POST` | `/v1/stream` | Send a message, get SSE stream |
| `GET` | `/health` | Health check (status, model, uptime) |
| `GET` | `/v1/models` | List available models |

### `cmdr daemon`

Background file watcher with command execution.

```bash
cmdr daemon start --watch src --on-change "npm test"
cmdr daemon status
cmdr daemon stop
```

## Slash Commands

| Command | Description |
|---------|-------------|
| `/help` | Show available commands |
| `/saiyan <goal> [--verify cmd]` | ⚡ Super-Saiyan: run the goal until it is done (`/ss`; `resume`, `status`) |
| `/model <name>` | Switch model |
| `/models` | List available Ollama models |
| `/status` | Show session info |
| `/context` | Show context window usage |
| `/compact` | Manually trigger compaction |
| `/cost` | Show token usage breakdown |
| `/undo` | Revert the last file change made by the agent |
| `/diff` | Show git diff |
| `/review [staged\|range\|path]` | AI-powered code review |
| `/effort <level>` | Set effort level (`low`, `medium`, `high`, `max`) |
| `/fast` | Alias for `/effort low` |
| `/image <path>` | Attach an image to the next prompt |
| `/checkpoint save\|list\|restore\|delete` | Manage conversation checkpoints |
| `/fork [name]` | Fork the conversation into a branch |
| `/branches` | List conversation branches |
| `/switch <branch>` | Switch to a branch |
| `/merge <branch>` | Merge a branch into current |
| `/index [path]` | Index a directory for RAG search |
| `/search <query>` | Semantic search over indexed documents |
| `/team [preset]` | Switch to a multi-agent team |
| `/agents` | Show active agents and status |
| `/tasks` | Show task queue status |
| `/config` | View configuration |
| `/plugin list` | List loaded plugins |
| `/mcp list` | List MCP server connections |
| `/session save` | Save current session |
| `/session resume <id>` | Resume a session |
| `/sessions` | List saved sessions |
| `/permissions [mode]` | View/set permission mode |
| `/init` | Create CMDR.md template |
| `/clear` | Clear conversation |
| `/new`, `/reset` | Start a fresh conversation (aliases of `/clear`) |
| `/compress` | Compress the context (alias of `/compact`) |
| `/usage` | Token and spend breakdown (alias of `/cost`) |
| `/retry` | Re-run the last turn |
| `/stop` | Stop the turn that is running |
| `/personality [name]` | Style preset: `concise`, `teacher`, `reviewer`, `pair`, or a file in `~/.cmdr/personalities` |
| `/insights [--days N]` | Sessions, turns, projects, models and tools over the last N days |
| `/quit` | Exit |

## Built-in Tools

| Tool | Description |
|------|-------------|
| `bash` | Execute shell commands with timeout and error handling |
| `process` | Background processes: `start`, `list`, `poll`, `wait`, `log`, `write`, `kill` |
| `patch` | Anchored file edit: the block must be unique, or nothing is written |
| `session_search` | Search earlier conversations, with excerpts and dates |
| `crypto` | Hashes, HMACs, signatures, TLS posture probes, ML-KEM encapsulation |
| `file_read` | Read file contents with offset/limit support |
| `file_write` | Create or overwrite files (auto-creates directories) |
| `file_edit` | Surgical string replacement in files |
| `grep` | Regex search (uses ripgrep when available) |
| `glob` | Find files by pattern |
| `git_diff` | Show working tree, staged, or range changes |
| `git_log` | Recent commit history |
| `git_commit` | Stage and commit files |
| `git_branch` | Create, switch, or list branches |
| `web_fetch` | Fetch a URL (SSRF-protected) |
| `ask_user` | Ask the user a question |
| `think` | Extended reasoning scratchpad (no side effects) |
| `rag_search` | Semantic search over indexed documents |
| `browser_open` | Open a URL in a browser (requires `--browser`) |
| `browser_screenshot` | Take a screenshot of the current page |
| `browser_click` | Click an element by CSS selector |
| `browser_fill` | Fill an input field |
| `browser_text` | Extract text from the page |

## Effort Levels

Control how much reasoning the model applies:

| Level | Thinking | Temperature | Description |
|-------|----------|-------------|-------------|
| `low` | Off | 0.3 | Fast responses, minimal reasoning |
| `medium` | Off | 0.7 | Balanced (default) |
| `high` | On | 0.7 | Extended thinking enabled |
| `max` | On | 1.0 | Maximum reasoning with higher token budget |

```bash
cmdr --effort max "design a caching layer"
cmdr --fast "rename x to count"
```

## Vision

Attach images to prompts for multimodal analysis:

```bash
# CLI flag
cmdr --image screenshot.png "what's wrong with this UI?"

# In REPL
/image path/to/diagram.png
> explain this architecture
```

Supported by Ollama (images field), OpenAI (image_url), and Anthropic (image content blocks).

---

## Command approval

Commands run without asking when every segment of the line is read-only
(`ls`, `cat`, `git status`, `rg`, …). Anything else asks. The allow, deny and
ask lists in `config.permissions` extend this: an entry is a pattern where `*`
matches any run of characters.

```toml
[permissions]
allow = ["npm test", "npm run *"]
deny  = ["docker system prune*"]
ask   = ["git push*"]
```

Segments are matched separately, so `npm test && rm -rf /` is denied rather than
allowed because its first segment is on the list. A deny rule beats an allow rule
unless the operator adds an explicit allow for that exact pattern — the lists are
applied in order and the last match wins.

If `SUDO_PASSWORD` is set, the value is registered with the output masker and
never printed in a tool result, transcript or log. Passwords under four
characters are used but not masked, because masking them would redact ordinary
words.

## Desktop and the web surface

`cmdr serve` serves a browser UI at `/` — the same surface the desktop app loads.
`desktop/electron-main.cjs` wraps it in a window, waits for `/health` before
showing anything, and quits with a message rather than a blank frame when the
server cannot start.

Nothing in the UI is fetched from the network: no scripts, no fonts, no images
beyond the page itself. It talks only to the local server.

```bash
cmdr serve --port 4141        # then open http://127.0.0.1:4141/
cd desktop && npm install && npm start   # the Electron shell
```

**Next:** [Multi-Agent Teams →](multi-agent.md)
