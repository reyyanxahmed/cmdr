# Editors (ACP)

[← Back to README](../README.md)

cmdr can be driven by an editor instead of the terminal. It speaks the Agent
Client Protocol: newline-delimited JSON-RPC on stdin/stdout, one message per
line. `cmdr acp` starts it, and the editor starts that command.

## What it answers

| Method | Answer |
| --- | --- |
| `initialize` | `protocolVersion: 1`, prompt capabilities (text; no image or audio), `loadSession: false` |
| `session/new` | a `sessionId`; one session is one conversation with its own agent |
| `session/prompt` | streams `session/update` chunks, then `{ stopReason: 'end_turn' }` |
| `session/cancel` | stops the running prompt; the result is `{ stopReason: 'cancelled' }` |

An unknown method gets a JSON-RPC error (`-32601`), not silence. A prompt for an
unknown session gets `-32602`.

## What it does not claim

- No images or audio in a prompt. The terminal has `--image`; this does not
  claim a capability it has not implemented.
- No session loading: `loadSession` is `false`, and the editor starts a new one.
- No MCP capabilities over ACP: the MCP servers cmdr connects to are its own.

## Example

```bash
cmdr acp
```

```text
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,...}}
{"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":"/repo"}}
{"jsonrpc":"2.0","id":2,"result":{"sessionId":"cmdr-session-1"}}
{"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"cmdr-session-1","prompt":[{"type":"text","text":"review this diff"}]}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"cmdr-session-1","update":{...}}}
{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}
```

The agent behind the session is the same one the terminal runs: same tools, same
permission manager, same system prompt built from the project and the memory.

---

**Next:** [Desktop →](desktop.md)
