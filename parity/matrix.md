# Parity matrix

Baseline commit `0d1146454c1f98757ec420f14ab480c29dc8367e` (tag v1.0.3, released 2026-12-12).

Regenerate with `npm run parity`. A row marked `native` or `alias` must name something cmdr actually registers; `npm test` fails otherwise.

| Status | Rows | Meaning |
| --- | --- | --- |
| native | 90 | cmdr implements it itself |
| alias | 10 | cmdr implements it under its own name |
| partial | 33 | some of it exists; the gap is named in the note |
| vendored | 22 | runs on the vendored engine, not cmdr's own code |
| todo | 0 | not built yet |

**100 of 155 rows are cmdr's own** (65%); 0 remain.

## Tools

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| terminal | alias | `bash` | Same job: shell execution with timeout and error capture. cmdr's is foreground-only until the process tool lands. |
| process | native | `process` | Background lifecycle: start, list, poll, wait, log, write, kill, with a rolling output tail and cleanup on exit. |
| read_file | alias | `file_read` | Offset/limit reads. UTF-16 transcoding parity is M4. |
| write_file | alias | `file_write` | Creates parent directories, as cmdr already does. |
| patch | native | `patch` | Anchored replacement: unique block required, indentation tolerated, nothing written when it refuses. |
| web_search | native | `web_search` | Implemented over a search endpoint. |
| web_extract | alias | `web_fetch` | Page fetch with SSRF guard, as cmdr's web_fetch already has. |
| x_search | vendored | — | Social search through a provider built-in tool; requires an xAI credential. Runs on the engine. |
| browser_exec | partial | `browser_open,browser_click,browser_fill,browser_text,browser_screenshot` | cmdr exposes the Playwright verbs separately; the baseline has one exec tool plus a CDP variant. |
| browser_cdp | native | `browser_cdp` | Raw CDP over the DevTools WebSocket (Node’s global WebSocket), with the dialog event queued; no Playwright needed. |
| browser_dialog | native | `browser_dialog` | One queue for Playwright and CDP dialogs, listed and answered by id; held rather than silently dismissed. |
| browser_vault | vendored | — | Credential vault for signed-in browsing. Engine-owned; cmdr will not ship a credential store itself. |
| vision_analyze | partial | — | Images can be attached with --image and reach vision models; there is no analysis tool. M7. |
| image_generate | native | `image_generate` | OpenAI-compatible images endpoint; refuses by name without CMDR_MEDIA_API_KEY or OPENAI_API_KEY. |
| text_to_speech | native | `text_to_speech` | OpenAI-compatible speech endpoint; same key rule and same refusal, no pretend local model. |
| todo | alias | `todo_write` | Single tool holding the list. |
| clarify | alias | `ask_user` | Question with options back to the operator. |
| execute_code | vendored | — | Long-lived interpreter sessions with an RPC surface for tool calls. Engine-owned; cmdr's notebook_run is not the same thing. |
| delegate_task | partial | `task_create` | Subagents run as tools over a shared queue; isolated parallel workstreams with their own provider and limits are next. |
| memory | partial | `memory_read,memory_write` | Storage exists; the baseline's curation and nudges do not. M5. |
| session_search | native | `session_search` | BM25-style ranking over a dependency-free index of saved sessions, with phrase bonus and excerpts. |
| cronjob | partial | `cron_create,cron_list,cron_delete` | Create, list and delete exist; update, pause, resume and run do not. M5. |
| kanban | vendored | — | Board tooling for long-running work. Engine-owned, not part of cmdr's terminal surface. |
| computer_use | vendored | — | Desktop control. Engine-owned behind an opt-in plugin. |

## Toolsets

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| toolset system and --toolsets | native | — | Named groups over the flat registry, --toolsets on the CLI, and presets per entry point. |
| web | native | — | web_search, web_extract. |
| search | native | — | Search-only preset. |
| terminal | native | — | terminal, process. |
| file | native | — | read_file, write_file, patch, grep, glob. |
| browser | native | — | Browser verbs, gated on Playwright. |
| vision | native | — | Image analysis. |
| image_gen | native | — | Generation, off by default. |
| skills | native | — | Skill listing, loading, creation. |
| tts | native | — | Speech output, off by default. |
| todo | native | — | Task list only. |
| memory | native | — | Memory read and write. |
| session_search | native | — | Recall over past sessions. |
| cronjob | native | — | Scheduler control. |
| code_execution | partial | — | Toolset exists and selects notebook_run and pdf_report; the baseline has an interpreter session, which is engine-owned. |
| delegation | native | — | Subagent spawning. |
| clarify | native | — | Operator questions. |
| safe | native | — | Read-only subset for untrusted runs. |
| debugging | native | — | Diagnostics-oriented subset. |
| platform presets (cmdr, cmdr-telegram) | native | — | cmdr, cmdr-cli, cmdr-telegram and cmdr-safe presets; the channel ones take effect once the gateway runs. |
| dynamic MCP toolsets (mcp-<server>) | native | — | One toolset per connected server, sanitized to mcp-<name>; a collision is refused and unknown names list the catalogue. |

## CLI

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| interactive chat | native | — | cmdr with no arguments starts the REPL or TUI. |
| one-shot prompt | native | — | -p / positional prompt. |
| model selection | native | — | -m, --provider, /model. |
| tools | native | — | cmdr tools lists the catalogue; selection is --toolsets on any run. |
| config set | native | — | Writes ~/.cmdr/config.toml with the same Zod schema the loader uses; an invalid value is refused, not saved. |
| config get | native | — | Effective value, or --raw for what the file says. Also list and unset. |
| doctor | native | — | Checks node, platform, provider, model, runtime reachability, engine presence, git, ripgrep, config, project file, toolsets and MCP. |
| setup | native | — | Checks Ollama, picks a coding model, writes ~/.cmdr/settings.json; writes nothing when Ollama is unreachable. |
| update | partial | — | src/cli/update-checker.ts notifies; it does not install. M8. |
| serve | native | — | cmdr serve: REST + SSE. |
| daemon | native | — | cmdr daemon start/status/stop. |
| gateway | vendored | — | Messaging gateway lifecycle. Runs on the engine, M5. |
| plugins install | partial | — | Plugins load from config; install-from-registry is M4. |
| import-agent | native | — | Reads Claude, Codex, OpenCode and Cursor configs, maps model and MCP servers, --dry-run writes nothing. |
| send | vendored | — | Push a message to a connected platform; engine-owned with the gateway. |

## Slash commands

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| /new | alias | `clear` | Alias handler over /clear. |
| /reset | alias | `clear` | Alias handler over /clear. |
| /model | native | `model` | By name or by index. |
| /personality | native | `personality` | Built-in styles plus user markdown under ~/.cmdr/personalities; appended to the base prompt, never replacing it. |
| /retry | native | `retry` | Re-runs the last non-slash prompt through the same submit path. |
| /undo | native | `undo` | Reverts the last file change via src/session/undo-manager.ts. |
| /compress | alias | `compact` | Alias handler over /compact. |
| /usage | alias | `cost` | Alias handler over /cost; /context still reports the window. |
| /insights | native | `insights` | Sessions, turns, projects, models and tools over the last N days, from saved sessions. No telemetry. |
| /skills | native | `skills` | Lists bundled and user skills. |
| /status | native | `status` | Session summary. |
| /sethome | vendored | — | Delivery target for messaging. Engine-owned with the gateway. |
| /stop | native | `stop` | Aborts the running turn and drains queued approvals, like Ctrl+C. |
| /platforms | vendored | — | Connected platform status. Engine-owned. |

## Terminal backends

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| local | native | — | The only backend cmdr runs today. |
| docker | native | — | One persistent container per session, started once and removed on stop; the bash tool can run in it. |
| ssh | native | — | Batch-mode ssh with strict host-key checking; refuses to fall back to a password prompt. |
| singularity | vendored | — | HPC container backend, plugin. Engine-owned. |
| sprites | vendored | — | Fly.io stateful sandbox, plugin. Engine-owned. |
| modal | vendored | — | Serverless sandbox. Engine-owned. |
| daytona | vendored | — | Persistent cloud workspace. Engine-owned. |
| vercel_sandbox | vendored | — | MicroVM with snapshot persistence. Engine-owned. |
| container resources and hardening | native | — | cpu/memory/pids knobs validated; read-only root, all caps dropped, no-new-privileges, no network by default. |

## Providers

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| ollama | native | — | Default provider; local inference. |
| openai-compatible | native | — | src/llm/openai.ts. |
| anthropic | native | — | src/llm/anthropic.ts. |
| qwen | partial | — | Named in the config enum and the /apikey list; the adapter path needs verifying in M6. |
| openrouter | native | — | OpenAI-compatible endpoint, listed with the variable to set; refuses clearly without a key. |
| portal OAuth (PKCE + device flow) | native | — | PKCE with a loopback redirect, device-code flow with backoff, refresh with rotation, tokens in a 0600 file. Still needs a registered client id. |
| xai | partial | — | Adapter path ready; x_search itself is still engine-owned. |
| minimax, z.ai | native | `minimax, zai` | Both in the registry and the config enum, with their own base URLs; the key variable is named when it is missing. |
| hosted tool gateway | native | — | Portal token from the sign-in store or CMDR_GATEWAY_TOKEN; refuses and names what is missing rather than running locally. |
| credential store with references | partial | — | src/config/api-key-store.ts persists keys; $VAR and file references are M6. |

## Memory, skills, recall

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| persistent memory writes | native | — | memory_read/memory_write over src/memory. |
| periodic memory nudges | partial | — | consolidation.ts exists; the baseline prompts itself to persist. M5. |
| user profile | native | — | A validated profile file under ~/.cmdr, injected with the memory; the profile tool reads and updates it. |
| FTS5 session search | partial | `session_search` | Recall works and is tested; the store is a JSON index rather than SQLite FTS5, so very large histories re-index on change. |
| autonomous skill creation | partial | — | /skill create writes one by hand; creating after a complex task is M5. |
| skill provenance and usage ledger | native | — | Source, hash, use count and last use in one JSON file; a changed hash is reported, and cmdr skills ledger prints it. |
| bundled skill set | native | — | Seven bundled skills under src/skills/bundled. |
| skills hub install | partial | — | /skill install takes a path; a remote hub is M5. Points at cmdr-owned sources only. |
| agentskills.io compatibility | partial | — | SKILL.md front matter is read by the loader; hub install and sync are not implemented. |
| context files (CMDR.md / AGENTS.md) | native | — | src/session/project-context.ts reads CMDR.md. |
| context compaction | native | — | src/session/compaction.ts, multi-stage. |
| conversation branching | native | — | /fork, /switch, /merge over src/session/branch-manager.ts. |
| checkpoints | native | — | /checkpoint save|list|restore|delete. |

## Integrations

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| MCP client (http, sse, stdio) | native | — | src/plugins/mcp-client.ts. |
| MCP OAuth | partial | — | The flow exists and is tested; wiring it to a server that advertises an authorization server is next. |
| MCP elicitation | native | — | Server-initiated questions are parsed, shown, validated and answered — declined by default, and never invented. |
| MCP resources | native | `mcp_list_resources,mcp_read_resource` | mcp_list_resources, mcp_read_resource. |
| plugins from npm | native | — | src/plugins/plugin-manager.ts. |
| plugin catalogue | vendored | — | A hosted catalogue. cmdr will point at its own index or none; the engine path is not rebrandable away. |

## Messaging and channels

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| telegram | partial | — | Supervisor and engine tool exist; the channels are engine code and the tree is not vendored here. |
| discord | partial | — | Same supervisor; channel code is engine-owned. |
| slack | partial | — | Same supervisor; channel code is engine-owned. |
| whatsapp | vendored | — | Same gateway. |
| signal | vendored | — | Same gateway. |
| email | vendored | — | Same gateway. |
| voice memo transcription in channels | vendored | — | Speech input on messages. Engine-owned. |
| cross-channel continuity | partial | — | Owned by the engine once running; cmdr keeps no cross-channel state itself. |

## Voice and media

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| realtime voice chat | partial | — | Engine-owned; the bridge can start it, the tree is absent here. |
| speech-to-text providers | partial | — | Engine-owned, needs a cloud key. |
| text-to-speech providers | partial | — | Engine-owned, needs a cloud key. |
| image generation | vendored | — | Engine-owned; off by default in cmdr. |
| video generation | vendored | — | Engine-owned; off by default. |
| vision models (local) | partial | — | --image reaches local vision models; the baseline also has an analysis tool, which is M7. |

## Desktop and TUI

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| desktop app (macOS, Windows, Linux) | partial | — | Electron shell, window, health gate and packaging config exist; unsigned, and not built on this machine. The same UI is served by cmdr serve. |
| desktop model sheet and settings | partial | — | The web surface lists models and links to the provider table; a settings sheet is the next step. |
| desktop approval cards and diff review | native | — | cmdr serve --approvals remote holds a tool call for a card; the card shows the diff, and the POST resolves it. |
| desktop auto-update | partial | — | The updater and the channel logic are written and tested; the feed URL, publish step and signing are still unset. |
| full TUI | partial | — | Frame, status bar, prompt, slash completion and interrupt work; inline images and a scrollback pager do not. |
| TUI gateway | vendored | — | Separate process behind the TUI. Engine-owned. |
| ACP adapter (editor integration) | native | — | Newline-delimited JSON-RPC on stdio: initialize, session/new, streamed prompt, cancel; cmdr acp runs it. |
| VS Code extension | native | — | src/vscode, with @cmdr chat, completions, code actions. |
| HTTP API (REST + SSE) | native | — | cmdr serve. |

## Distribution and i18n

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| npm package | native | — | cmdr-agent. |
| macOS .dmg / .zip | partial | — | electron-builder target configured; the artefact is unsigned and not built here. |
| Windows NSIS + MSIX | partial | — | NSIS and appx targets configured; store identity and signing are not. |
| Linux AppImage | partial | — | Target configured; not built here. |
| Docker image | native | — | Node 22 slim, git and ripgrep installed, non-root user, serves the API and the UI. |
| self-update | partial | — | Checks and reports; it does not install. No signed feed yet. |
| English | native | — | Source catalogue; 27 keys covering the CLI surfaces. |
| Spanish | native | — | Translated catalogue, complete against English, checked by a test. |
| Chinese (zh-CN) | native | — | Translated catalogue, complete against English, checked by a test. |
| Urdu (ur-pk) | native | — | Translated catalogue, complete against English, checked by a test. |

## Security and post-quantum

| Item | Status | cmdr | Note |
| --- | --- | --- | --- |
| hybrid PQC TLS preference | native | `crypto` | TLS 1.3 with X25519MLKEM768 first where the runtime offers it; the negotiated group is read off the socket and printed. |
| PQC capability report | native | — | cmdr pqc status: library, binary, ML-KEM sets, hybrid group, signable algorithms, and a one-line verdict. |
| TLS posture probe | native | `crypto` | Handshake against a host: protocol, cipher, key-exchange group, certificate and days remaining; flags a classical group. |
| ML-KEM encapsulation | native | `crypto` | ML-KEM-512/768/1024 keygen, encaps, decaps through the OpenSSL binary when the runtime has no API; keys in a 0600 scratch dir. |
| PQC signatures (ML-DSA) | native | — | ML-DSA-44/65/87 through the OpenSSL binary (FIPS 204); sign and verify round-trip verified on this machine. |
| crypto tool | native | `crypto` | hash, hmac, random, sign, verify, pqc, tls_probe, mlkem_keygen/encaps/decaps. Constant-time comparison for callers. |
| security toolset | native | — | cmdr-security: crypto plus read-only files, grep, glob and web tools — a review posture without write access. |
| CBOM export | native | — | CycloneDX 1.6 with cryptographic-asset components, a runtime PQC record, and findings at file:line. A grep with judgement, and it says so. |
| secret masking in output | native | — | SUDO_PASSWORD registered with an exact-value masker applied to tool results; under four characters is not masked, deliberately. |
| egress transport note | native | — | Every https fetch reports the protocol and group it actually used, so a PQC claim is checkable per request. |
