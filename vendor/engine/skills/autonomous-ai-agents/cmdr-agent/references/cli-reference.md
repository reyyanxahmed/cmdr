# Cmdr CLI Reference

Live sources when anything looks stale: `cmdr --help`, `cmdr <command> --help`,
https://hermesagent.com/docs/reference/cli-commands

### Global Flags

```
cmdr [flags] [command]        (no subcommand = interactive chat)

  --version, -V             Show version
  -z, --oneshot PROMPT      One-shot: print ONLY the final response (for scripts/pipes)
  -m MODEL  --provider P    Model/provider override for this invocation
  -t, --toolsets LIST       Comma-separated toolsets for this invocation
  --resume, -r SESSION      Resume session by ID or title
  --continue, -c [NAME]     Resume by name, or most recent session
  --worktree, -w            Isolated git worktree mode (parallel agents)
  --skills, -s SKILL        Preload skills (comma-separate or repeat)
  --profile, -p NAME        Use a named profile
  --yolo                    Skip dangerous command approval
  --tui / --cli             Force the Ink TUI / classic REPL
  --ignore-rules            Skip AGENTS.md/SOUL.md/memory/skill injection
  --safe-mode               Disable ALL customizations (troubleshooting)
  --pass-session-id         Include session ID in system prompt
```

### Chat

```
cmdr chat [flags]
  -q, --query TEXT          Single query, non-interactive
  --image PATH              Attach a local image to a single query
  -Q, --quiet               Suppress banner, spinner, tool previews
  --checkpoints             Enable filesystem checkpoints (/rollback)
  --max-turns N             Cap tool-calling iterations
  --source TAG              Session source tag (default: cli)
```
(plus the global flags above)

### Configuration

```
cmdr setup [section]      Wizard (model|tts|terminal|gateway|tools|agent)
cmdr model                Interactive model/provider picker
cmdr fallback [add|remove|list]  Fallback provider chain
cmdr config [show|edit|get|set|unset|path|env-path|check|migrate]
cmdr login / logout       OAuth sign-in / clear stored auth
cmdr doctor [--fix]       Check dependencies and config
cmdr status [--full]      Component summary (--full: every section)
```

### Tools & Skills

```
cmdr tools [list|enable NAME|disable NAME]   Per-platform toolsets (curses UI with no args)

cmdr skills list|browse|search QUERY|inspect ID
cmdr skills install ID    Hub identifier OR a direct https://…/SKILL.md URL
cmdr skills config        Enable/disable skills per platform
cmdr skills check|update|uninstall|publish PATH
cmdr skills tap add REPO  Add a GitHub repo as a skill source
cmdr bundles              Skill bundles (one /<name> alias loads several skills)
```

### MCP Servers

```
cmdr mcp add NAME (--url or --command) | remove | list | test NAME
cmdr mcp add NAME --url URL --auth oauth   Remote server with OAuth sign-in
cmdr mcp configure NAME             Toggle tool selection
cmdr mcp-serve                      Run Cmdr as an MCP server (mcp-serve plugin)
```
Details (transport, tool discovery): `references/native-mcp.md`.

### Gateway (Messaging Platforms)

```
cmdr gateway run|install|start|stop|restart|status|setup
```

20+ platforms: Telegram, Discord, Slack, WhatsApp (Baileys + Business Cloud API), iMessage (Photon — `cmdr photon setup`), Signal, Email, SMS, Matrix, Mattermost, Teams, LINE, SimpleX, ntfy, Google Chat, Home Assistant, DingTalk, Feishu, WeCom, Weixin, API Server, Webhooks. Open WebUI connects via the API Server adapter. Most adapters ship under `plugins/platforms/`.
Docs: https://hermesagent.com/docs/user-guide/messaging/

### Sessions

```
cmdr sessions list|browse|rename ID TITLE|delete ID|export OUT|prune|stats
```

### Cron / Webhooks

```
cmdr cron list|create SCHED|edit ID|pause|resume|run ID|remove|status
    Schedules: '30m', 'every 2h', '0 9 * * *', ISO timestamp
cmdr webhook subscribe NAME|list|remove NAME|test NAME
```
Webhook payloads/routes: `references/webhooks.md`.

### Profiles

```
cmdr profile list|create NAME (--clone|--clone-all|--clone-from)|use|show|delete
cmdr profile rename A B | alias NAME | export NAME | import FILE
cmdr profile migrate-identity A B   Retry a completed rename's session/routing identity migration
```

### Credentials & Pools

```
cmdr auth                 Interactive credential manager
cmdr auth add [PROVIDER]  Add OAuth or API-key credential (nous, openai-codex, qwen-oauth, …)
cmdr auth list|remove P IDX|reset PROVIDER|status
```
Multiple credentials per provider form a pool that rotates automatically and skips exhausted keys.

### Other

```
cmdr desktop / gui        Native desktop app
cmdr dashboard            Web admin panel + embedded chat (--stop / --status)
cmdr proxy                OpenAI-compatible local proxy backed by an OAuth provider
cmdr portal               Quick setup / sign in via Nous Portal
cmdr kanban <verb>        Multi-agent work-queue board
cmdr project              Named multi-folder workspaces (see references/projects-and-folders.md)
cmdr skin list|use|set    Switch/tweak skins (see references/themes.md)
cmdr pets <verb>          Pet mascots (see references/petdex.md)
cmdr memory setup|status|off|reset   Memory provider
cmdr secrets bitwarden|onepassword   External secret stores
cmdr moa                  Mixture-of-Agents slots
cmdr hooks / security / backup / import / checkpoints / console
cmdr logs [-f] [errors]   View agent/error logs
cmdr send                 One-off message through a gateway platform
cmdr pairing / plugins / insights / journey / computer-use
cmdr acp                  ACP server (IDE integration)
cmdr completion bash|zsh|fish
cmdr update / uninstall
```

Plugin- and provider-supplied subcommands (e.g. `cmdr photon setup`) only appear once their plugin is installed/active. Importing from OpenClaw, Claude Code, Codex CLI or Cursor (`cmdr import-agent <agent>`, plus the older `cmdr claw migrate|cleanup`) comes from the `agent-importers` plugin; a fresh `cmdr setup` that finds one of those agents offers to install it.

### Where to Find Things

| Looking for... | Location |
|---|---|
| Config options | `cmdr config edit` · [Configuration docs](https://hermesagent.com/docs/user-guide/configuration) |
| Tools / toolsets | `cmdr tools list` · [Tools reference](https://hermesagent.com/docs/reference/tools-reference) |
| Skills catalog | `cmdr skills browse` · [Skills catalog](https://hermesagent.com/docs/reference/skills-catalog) |
| Provider setup | `cmdr model` · [Providers guide](https://hermesagent.com/docs/integrations/providers) |
| Env variables | `cmdr config env-path` · [Env vars reference](https://hermesagent.com/docs/reference/environment-variables) |
| Gateway logs | `~/.cmdr/logs/gateway.log` (or `cmdr logs`) |
| Sessions | `cmdr sessions browse` (reads state.db) |
