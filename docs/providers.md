# Providers

cmdr talks to one provider at a time. The default needs nothing: [redacted] on
your own machine. Everything else is opt-in, and nothing is contacted until you
select it.

| Provider | Kind | Credential | Note |
| --- | --- | --- | --- |
| [redacted] | local | none | Default. No key, no cloud. |
| openai | direct | `CMDR_OPENAI_API_KEY` or `OPENAI_API_KEY` | |
| anthropic | direct | `CMDR_ANTHROPIC_API_KEY` or `ANTHROPIC_API_KEY` | |
| qwen | direct | `CMDR_QWEN_API_KEY`, `QWEN_API_KEY` or `DASHSCOPE_API_KEY` | DashScope, OpenAI-compatible |
| openrouter | direct | `CMDR_OPENROUTER_API_KEY` or `OPENROUTER_API_KEY` | One key, many models |
| xai | direct | `CMDR_XAI_API_KEY` or `XAI_API_KEY` | Also backs `x_search` |
| minimax | direct | `CMDR_MINIMAX_API_KEY` or `MINIMAX_API_KEY` | OpenAI-compatible, `https://api.minimax.io/v1` |
| zai | direct | `CMDR_ZAI_API_KEY`, `ZAI_API_KEY` or `ZHIPUAI_API_KEY` | OpenAI-compatible, `https://api.z.ai/api/paas/v4` |
| gemini | direct | `CMDR_GEMINI_API_KEY`, `GEMINI_API_KEY` or `GOOGLE_API_KEY` | Keys only; the OAuth path needs its own Google client |
| portal | oauth | `CMDR_PORTAL_CLIENT_ID` | Inert until cmdr has its own client registration |

`cmdr doctor` prints which providers are usable right now:

```
✓ providers  2/10 usable: [redacted], openai
```

## Signing in

`src/llm/oauth.ts` implements both flows the RFCs require of a CLI:

- **PKCE with a loopback redirect** (RFC 7636, RFC 8252): a verifier and its S256
  challenge, a listener on `127.0.0.1`, a state check on the callback, and a
  token exchange with no client secret.
- **Device flow** (RFC 8628): a user code, polling with the provider's interval,
  back-off on `slow_down`, and a hard stop at expiry.

Tokens land in `~/.cmdr/auth/<provider>.json` with mode 0600. A refresh token is
kept when the provider does not rotate it.

## Why an OAuth provider is inert

The portal provider is listed, and refuses, until `CMDR_PORTAL_CLIENT_ID` is set.
A half-finished sign-in — one that opens a browser and then fails on the redirect
— is worse than a message saying what is missing. Register cmdr as its own
client; do not reuse another project's client ID, which is both technically
broken (the redirect URI will not match) and against the terms of the client you
would be borrowing.

## The hosted tool gateway

The portal also runs tools, when it is configured. `gateway_execute` sends one tool call to
`$CMDR_GATEWAY_URL/v1/tools/execute` with the portal access token; `gateway status` says
whether it is configured. With no URL it names the variable; with no sign-in it names the
sign-in. It never falls back to running the tool locally under a different policy.

```bash
export CMDR_GATEWAY_URL=https://gateway.cmdr.dev
cmdr --provider portal        # sign in once; the token lands in ~/.cmdr/auth/portal.json
cmdr --toolsets gateway "render the docs"
```

Set `CMDR_GATEWAY_TOKEN` to use a token without the sign-in (CI, a short-lived run).

## Selecting one

```bash
export OPENROUTER_API_KEY=...
cmdr --provider openrouter -m anthropic/claude-sonnet-4

# or store it as the default
cmdr config set defaultProvider openrouter
```

A provider without its key fails at startup with the variable to set, not at the
first request.
