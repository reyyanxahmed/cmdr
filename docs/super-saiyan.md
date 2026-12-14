# ⚡ Super-Saiyan

[← Back to README](../README.md)

A goal the agent keeps working on, turn after turn, until it is done and verified — not until it
decides to stop talking.

```text
/saiyan <goal> [--verify <command>]... [--freeze <path>[,<path>]]... [--turns N]
```

```text
/saiyan port the parser to the new AST --verify "npm test" --verify "npm run lint" --freeze tests/parser.test.ts
```

## How a run goes

After every turn, the engine's goal loop:

1. **runs the gates** — each `--verify` command, in the session's workspace. A gate that fails ends
   the check right there: its output (the tail of it) becomes the next turn's prompt, so the agent
   works on the actual error.
2. **checks frozen files** — `--freeze` hashes the paths when the goal is set. If one has changed, the
   gate fails without running: the agent cannot pass a test by rewriting the test.
3. **asks a judge** — once the gates pass, a separate judge model reads the goal and the agent's last
   reply and decides: done, continue, or blocked on something only you can provide.

The run ends when the judge says done (with every gate green), when the turn budget is spent
(250 turns by default; `--turns N`), or when you pause it. Each gate gets 25 retries — enough that
the budget, not a few red runs, decides when to stop.

`/saiyan` is an alias of the engine's `/goal`, and goal text with these flags is a Super-Saiyan goal
either way. The rest of `/goal` applies:

| | |
|---|---|
| `/goal status` | turns used, the last verdict, the gates |
| `/goal pause` / `/goal resume` | stop and continue (resume gives a fresh budget) |
| `/goal gate add <cmd>` / `/goal gate list` | more gates |
| `/goal add <criterion>` | an extra completion criterion for the judge |
| `/goal clear` | drop the goal |

Gates run shell commands without asking each time, so adding one needs the same approval as
`/goal gate add`.

## Headless

```bash
cmdr saiyan "make CI green" --verify "npm test"
cmdr saiyan "ship the release notes" --turns 40 -- -m <model> --provider <provider>
cmdr saiyan --resume <session>      # continue a paused run
```

The first turn is the goal itself; then the same loop runs until the goal is done or stops. Tool
calls that need approval follow the engine's one-shot policy (`approvals.single_query_mode`,
`deny` by default) — nobody is there to answer. Exit code: **0** done, **2** not done (paused, budget
spent, blocked), **1** a turn failed. A stopped run prints the command that resumes it.

Arguments after `--` go to the engine's `chat` command (model, provider, toolsets, …).
