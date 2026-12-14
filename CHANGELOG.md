# Changelog

## 4.1.0 — 14 December 2026

cmdr's direction: a **persistent** agent. Not one that answers a prompt, but one
that takes an objective and keeps operating until it is met.

- **⚡ Super-Saiyan mode** — `/saiyan <goal>` (also `/ss`, `/super-saiyan`) and
  `cmdr saiyan <goal>` run a goal past the turn cap. The run ends when the model
  calls `goal_complete` with evidence and, with `--verify <cmd>`, when that
  command exits 0; a claim that fails verification is rejected and the output
  fed back. Defaults: 200 turns in legs of 25; `--max-turns`, `--budget`
  (tokens) and `--leg-turns` change them.
- **Goal tools** — `goal_progress` and `goal_complete` exist only during a run.
  Progress notes are re-injected after each compaction, so the goal and what
  has been done survive a long run.
- **Persistent ledger** — `.cmdr/saiyan/<id>.json`, written after every leg.
  `/saiyan resume [id]` and `cmdr saiyan resume [id]` continue an interrupted
  run; `status` lists them.
- **Honest stops** — `completed`, `blocked`, `exhausted` (turns, tokens, time),
  `stalled` (legs without a tool call, or repeating themselves, after a nudge
  to change approach), `failed` (repeated errors), `stopped` (Ctrl+C). Headless
  exit codes: 0 completed, 2 blocked/stalled/exhausted/stopped, 1 failed.

### Starts without Ollama

- **Fixed: a hosted key could still end at "Cannot reach Ollama".** The REPL
  re-resolved the provider and fell back to a built-in `ollama` default for
  every provider whose default model does not name it — 41 of 51, Groq,
  OpenRouter and Together among them. Provider and model are now resolved once
  (`--provider`, `CMDR_PROVIDER`, an explicit model, the saved choice, the
  first key, then Ollama) and passed through; no built-in default pins one.
- **The saved choice is used.** `cmdr setup` wrote `~/.cmdr/settings.json`,
  which startup never read; it does now, along with `defaultProvider` and
  `defaultModel` from `config.toml` / `.cmdr.toml`.
- **First-run onboarding.** With no key and no Ollama, an interactive start
  asks for a provider and its key instead of exiting, saves the key to
  `~/.cmdr/env` (mode 600, loaded at every start; the shell environment wins)
  and starts the session. Non-interactive runs still exit 1 with what to set.
- `cmdr doctor` reports the provider cmdr will actually use, and why.

### The setup wizard

- **First run, and `cmdr setup` in a terminal.** Welcome with a live scan of
  the machine; a theme picker that recolours the wizard as you browse; a
  provider list with what is ready first and search across all 56; the key
  pasted masked and verified against the provider's model list; the model
  picked from what that key can actually use; and the autonomy level
  (ask first / full auto / ask for everything). About a minute.
- Saved once: the key to `~/.cmdr/env` (0600), provider, model, theme and
  permission mode to `~/.cmdr/settings.json`. `/theme` now saves too.
- Skipped in CI, with `-p` or `cmdr saiyan`, and with `CMDR_SKIP_ONBOARDING=1`.
- **Fixed: choosing "always allow" for a tool wiped the saved provider and
  model.** The permission manager rewrote `settings.json` with its own keys
  only; every writer now merges, atomically.

## 4.0.2 — 14 December 2026

- **56 providers** — the catalogue from the hosted providers cmdr can reach
  (OpenAI, Codex, Anthropic, Gemini, Mistral, Groq, DeepSeek, Together,
  Fireworks, Perplexity, Cohere, MiniMax, Z.ai, Moonshot, Qwen, DeepInfra,
  Nebius, Cerebras, Hugging Face, GitHub Models, Azure, Cloudflare, Baseten,
  Chutes, AI21, Upstage, Qianfan, Hunyuan, Volcengine, StepFun, Yi, Spark,
  NVIDIA, OVH, Scaleway, Requesty, Portkey, Unify, Kluster, Targon, Lambda,
  OpenCode Zen, Cline and more), plus the local servers.
- **Ollama is optional** — it is one local provider, not a requirement. A key
  for any hosted provider is enough to start; `cmdr setup` writes the provider
  and its default model, and `cmdr providers` lists the catalogue with the
  variable each one reads.
- **Key handling** — every provider reads `CMDR_<NAME>_API_KEY` or its own
  variable; the base URL can be overridden with `CMDR_<NAME>_BASE_URL`, and
  Azure, Cloudflare and Lepton name the endpoint variables they need.

## 4.0.1 — 14 December 2026

- **zod 4** — the tool schemas move to zod 4.6.7, which clears the audit
  advisory on `zod < 4.6.6`; `zodToJsonSchema` is now zod's own converter
  (input side), so the definitions keep their optional fields and descriptions.
- **`cmdr-agent`** — the package name is a command too: `npm i -g cmdr-agent`
  gives both `cmdr` and `cmdr-agent`.

## 4.0.0 — 14 December 2026

cmdr's v4 line: the same local-first coding agent, with the surface the other
agents have, built as cmdr's own.

### The mascot

- `cmdr mascot` — one mascot, `cadet`, with an animation for each effort level:
  `low` (idle), `medium` (working), `high` (focused), `xhigh` (overdrive) and
  `ultra` (radiant). Pure animation: frames of text, not a shaded picture.
- The status bar carries the one-line form, animated at the state's cadence.
- `cmdr intro` plays one loop, then the session.

### Effort

- `--effort` and `/effort` accept `low`, `medium`, `high`, `xhigh` and `ultra`;
  `max` is still accepted as the old name for `ultra`. An unknown level is named
  and replaced with `medium`, rather than ignored.

### Parity

- Raw CDP (`browser_cdp`) and dialog handling (`browser_dialog`).
- `image_generate` and `text_to_speech`, off without a provider key.
- One toolset per connected MCP server (`mcp-<server>`).
- `cmdr setup` and `cmdr import` (Claude, Codex, OpenCode, Cursor).
- Local, Docker and ssh execution backends, with the container hardened by
  default, and the resource knobs validated.
- MiniMax and Z.ai providers, plus the portal-hosted tool gateway.
- A user profile and a skill ledger.
- Remote approval cards with a diff (`cmdr serve --approvals remote`).
- `cmdr acp`, the Agent Client Protocol adapter.
- ML-DSA-44/65/87 through the OpenSSL binary.
- Desktop auto-update, packaged builds only (feed and signing still the
  release operator's).

### Graphics

- One wordmark: the terminal banner, `assets/cmdr-banner.svg`, the desktop mark
  and the favicon, all composed from the banner's Menlo outlines by
  `npm run assets`.
- The shaded banner art is no longer the intro; the mascot is.

### Compatibility

- Node 20+, Ollama. `--effort max` keeps working; every existing tool,
  toolset, command and config file is unchanged unless the note above says so.
