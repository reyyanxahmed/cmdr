<div align="center">

<a href="assets/cmdr-banner.svg"><img src="assets/cmdr-banner.svg" alt="cmdr" width="520"></a>

**The persistent special agent for your terminal.**<br>
Give it a goal. It works until the goal is done — and proves it.

<sub>⚡ Super-Saiyan mode · any provider or a local model · skills, plugins, MCP, subagents, cron</sub>

[![CI](https://github.com/reyyanxahmed/cmdr/actions/workflows/ci.yml/badge.svg)](https://github.com/reyyanxahmed/cmdr/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/cmdr-agent)](https://www.npmjs.com/package/cmdr-agent)
[![npm downloads](https://img.shields.io/npm/dw/cmdr-agent)](https://www.npmjs.com/package/cmdr-agent)
[![GitHub stars](https://img.shields.io/github/stars/reyyanxahmed/cmdr?style=social)](https://github.com/reyyanxahmed/cmdr)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Getting started](docs/getting-started.md) · [Super-Saiyan](docs/super-saiyan.md) · [Engine docs](vendor/engine/apps/docs/content/en) · [How the engine is vendored](vendor/README.md)

</div>

---

## What is cmdr?

Most agents answer a prompt and stop. **cmdr is built to persist.** Hand it an objective and it keeps
operating — planning, editing, running, checking its own work — until the objective is met, a budget
runs out, or it can tell you exactly what blocks it.

```bash
npm install -g cmdr-agent
cmdr                                   # first run sets up its engine, then the setup wizard
cmdr saiyan "make the test suite pass" --verify "npm test"
```

cmdr 5 runs on a full agent engine: an interactive CLI and terminal UI, a setup wizard, any hosted
provider or a local model, file/terminal/browser/web tools, skills and plugins, MCP servers,
subagents, persistent memory and sessions, cron jobs, a kanban board for multi-agent work,
checkpoints and git worktrees, approval policies, `cmdr doctor`, and editor support over ACP.
`cmdr --help` lists all of it; the [engine docs](vendor/engine/apps/docs/content/en) describe it.

## ⚡ Super-Saiyan mode

A goal the agent keeps working on, turn after turn, until it is **done and verified**:

```text
/saiyan migrate the API client to fetch --verify "npm test" --freeze tests/api.test.ts
```

- **Proof, not a claim.** Each `--verify` command is a gate: after every turn the gates run first,
  and the goal cannot complete while one fails — its output becomes the next turn's prompt.
- **No grading its own homework.** `--freeze` hashes the files a gate checks; editing them fails the
  gate. Once the gates pass, a separate judge model checks the goal itself.
- **It keeps going.** Gates get 25 retries, so the turn budget (250 by default, `--turns N`) ends a run,
  not three failures. A paused goal resumes with `/goal resume` — or `cmdr saiyan --resume <session>`.
- **Headless.** `cmdr saiyan "<goal>" --verify "<cmd>"` runs in CI, cron or ssh and exits 0 when the
  goal is done, 2 when it is not.

`/saiyan` is cmdr's face of the engine's goal loop: `/goal status`, `/goal pause`, `/goal clear` and the
rest work on it too. More in [docs/super-saiyan.md](docs/super-saiyan.md).

## Install

```bash
npm install -g cmdr-agent     # Node.js 20 or newer
cmdr
```

The first run sets up the engine's runtime once (about 15 seconds): the engine's pinned `uv`,
verified by checksum, installs a managed Python and the engine's locked dependencies into
`~/.cmdr/runtime`. Nothing else on your system is touched. Updates: `cmdr update`
(`npm install -g cmdr-agent@latest`).

| Command | |
|---|---|
| `cmdr` | interactive session (`cmdr --tui` for the full-screen terminal UI) |
| `cmdr setup` | the setup wizard: provider, model, tools |
| `cmdr saiyan "<goal>" --verify "<cmd>"` | Super-Saiyan, headless |
| `cmdr doctor` | check the configuration and dependencies |
| `cmdr migrate` | bring settings over from another agent |
| `cmdr runtime status \| reset` | the engine runtime cmdr manages |

## How cmdr is built

cmdr runs on an MIT-licensed upstream agent engine, vendored at a pinned release in
[`vendor/engine`](vendor/README.md), renamed to cmdr, and carrying cmdr's own changes as reviewable
patches — Super-Saiyan, cmdr's look, compatibility for upstream plugins, and no telemetry to anyone.
One script regenerates the vendored tree from the pin; CI proves the committed tree matches it. The
`cmdr` command itself is a small launcher (`src/launcher`). Licence and provenance:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes to the engine go in `vendor/patches/`, never directly
into `vendor/engine` — [vendor/README.md](vendor/README.md) explains how.

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
