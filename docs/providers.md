# Providers

[← Back to README](../README.md)

cmdr talks to one provider at a time. There are **56** in the catalogue: hosted
providers with your own API key, and local servers that need none. Nothing is
contacted until you pick one. `cmdr providers` prints the live list, with the
variable each one reads and whether it is ready.

## Picking one

```bash
cmdr providers                       # the catalogue, with keys and readiness
cmdr --provider mistral               # a specific provider
cmdr --provider openai -m gpt-5       # a specific model
export MISTRAL_API_KEY=...             # a key is enough; cmdr finds it
cmdr setup                            # writes the provider and the model
```

The order is: `--provider`, then the provider a model name suggests, then
`defaultProvider` in the config, then the first key present in the environment,
then Ollama. Ollama is optional.

## Examples

| Provider | Key | Default model |
| --- | --- | --- |
| `openai` | `OPENAI_API_KEY` | `gpt-5` |
| `codex` | `OPENAI_API_KEY` | `gpt-5-codex` |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` |
| `google` | `GEMINI_API_KEY` | `gemini-2.5-pro` |
| `mistral` | `MISTRAL_API_KEY` | `mistral-large-latest` |
| `groq` | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| `deepseek` | `DEEPSEEK_API_KEY` | `deepseek-chat` |
| `openrouter` | `OPENROUTER_API_KEY` | `anthropic/claude-sonnet-4` |
| `xai` | `XAI_API_KEY` | `grok-4` |
| `ollama` | none (local) | `qwen3-coder:latest` |

Every provider also reads `CMDR_<NAME>_API_KEY` first, so a key can be scoped to
cmdr without changing the rest of your environment.

## Base URLs

The base URL is in the catalogue; `CMDR_<NAME>_BASE_URL` overrides it:

```bash
export MISTRAL_BASE_URL=https://my-proxy.example/v1
export CMDR_OPENAI_BASE_URL=https://gateway.example/v1
```

Three providers build their URL from an account variable, and say so when it is
missing instead of inventing one:

| Provider | Needs |
| --- | --- |
| `azure` | `AZURE_OPENAI_ENDPOINT` (or `CMDR_AZURE_BASE_URL`) |
| `cloudflare` | `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` |
| `lepton` | `LEPTON_MODEL` |

## Signing in

`src/llm/oauth.ts` implements the two flows the RFCs require of a CLI: PKCE with
a loopback redirect (RFC 7636, RFC 8252) and the device flow (RFC 8628). Tokens
land in `~/.cmdr/auth/<provider>.json` with mode 0600.

The `portal` provider is listed and refuses until `CMDR_PORTAL_CLIENT_ID` is set:
a half-finished sign-in is worse than a message saying what is missing. Register
cmdr as its own client; do not reuse another project's client ID.

## The hosted tool gateway

The portal also runs tools, when it is configured. `gateway_execute` sends one
tool call to `$CMDR_GATEWAY_URL/v1/tools/execute` with the portal access token;
`gateway status` says whether it is configured. With no URL it names the
variable; with no sign-in it names the sign-in. It never falls back to running
the tool locally under a different policy.

```bash
export CMDR_GATEWAY_URL=https://gateway.cmdr.dev
cmdr --provider portal        # sign in once; the token lands in ~/.cmdr/auth/portal.json
cmdr --toolsets gateway "render the docs"
```

Set `CMDR_GATEWAY_TOKEN` to use a token without the sign-in (CI, a short-lived run).
