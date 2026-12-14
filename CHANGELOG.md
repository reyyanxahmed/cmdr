# Changelog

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
