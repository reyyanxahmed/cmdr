
/**
 * Provider registry — the hosted providers cmdr can talk to with a key, and the
 * local servers it can reach without one.
 *
 * The catalogue is data: name, kind, the environment variables checked for a
 * key, the base URL, and a default model. Most providers speak the OpenAI
 * compatible API; Anthropic has its own wire format; Ollama keeps its native
 * adapter for model discovery. A provider whose URL needs an account id (Azure,
 * Cloudflare, Lepton) names the variable to set instead of inventing a URL.
 *
 * Ollama is one entry among many: it is not required to start cmdr.
 */

export type ProviderKind = 'direct' | 'local' | 'oauth'

export interface ProviderSpec {
  name: string
  kind: ProviderKind
  /** The wire format: OpenAI-compatible unless it says otherwise. */
  api?: 'openai' | 'anthropic'
  label: string
  /** Environment variables checked for a key, in order. */
  envKeys?: string[]
  /** Base URL, when the provider has a fixed one. */
  baseUrl?: string
  /** The model used when none is given. */
  defaultModel?: string
  /** Where the account-specific base URL comes from, when it has no fixed one. */
  endpointEnv?: string
  /** What this provider needs, when it cannot work alone. */
  note?: string
}

export const PROVIDERS: readonly ProviderSpec[] = [
  { name: 'openai', kind: 'direct', label: 'OpenAI', envKeys: ['CMDR_OPENAI_API_KEY', 'OPENAI_API_KEY'], baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-5' },
  { name: 'codex', kind: 'direct', label: 'OpenAI Codex', envKeys: ['CMDR_CODEX_API_KEY', 'OPENAI_API_KEY'], baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-5-codex', note: 'The Codex models, with an OpenAI API key.' },
  { name: 'anthropic', kind: 'direct', api: 'anthropic', label: 'Anthropic', envKeys: ['CMDR_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY'], baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-5' },
  { name: 'google', kind: 'direct', label: 'Google Gemini', envKeys: ['CMDR_GEMINI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'], baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.5-pro' },
  { name: 'openrouter', kind: 'direct', label: 'OpenRouter', envKeys: ['CMDR_OPENROUTER_API_KEY', 'OPENROUTER_API_KEY'], baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'anthropic/claude-sonnet-4', note: 'One key, many models.' },
  { name: 'xai', kind: 'direct', label: 'xAI (Grok)', envKeys: ['CMDR_XAI_API_KEY', 'XAI_API_KEY'], baseUrl: 'https://api.x.ai/v1', defaultModel: 'grok-4' },
  { name: 'groq', kind: 'direct', label: 'Groq', envKeys: ['CMDR_GROQ_API_KEY', 'GROQ_API_KEY'], baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' },
  { name: 'mistral', kind: 'direct', label: 'Mistral', envKeys: ['CMDR_MISTRAL_API_KEY', 'MISTRAL_API_KEY'], baseUrl: 'https://api.mistral.ai/v1', defaultModel: 'mistral-large-latest' },
  { name: 'deepseek', kind: 'direct', label: 'DeepSeek', envKeys: ['CMDR_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'], baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  { name: 'together', kind: 'direct', label: 'Together AI', envKeys: ['CMDR_TOGETHER_API_KEY', 'TOGETHER_API_KEY'], baseUrl: 'https://api.together.xyz/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  { name: 'fireworks', kind: 'direct', label: 'Fireworks AI', envKeys: ['CMDR_FIREWORKS_API_KEY', 'FIREWORKS_API_KEY'], baseUrl: 'https://api.fireworks.ai/inference/v1', defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct' },
  { name: 'perplexity', kind: 'direct', label: 'Perplexity', envKeys: ['CMDR_PERPLEXITY_API_KEY', 'PERPLEXITY_API_KEY'], baseUrl: 'https://api.perplexity.ai', defaultModel: 'sonar-pro' },
  { name: 'cohere', kind: 'direct', label: 'Cohere', envKeys: ['CMDR_COHERE_API_KEY', 'COHERE_API_KEY'], baseUrl: 'https://api.cohere.ai/compatibility/v1', defaultModel: 'command-r-plus' },
  { name: 'minimax', kind: 'direct', label: 'MiniMax', envKeys: ['CMDR_MINIMAX_API_KEY', 'MINIMAX_API_KEY'], baseUrl: 'https://api.minimax.io/v1', defaultModel: 'MiniMax-M2.5' },
  { name: 'zai', kind: 'direct', label: 'Z.ai (GLM)', envKeys: ['CMDR_ZAI_API_KEY', 'ZAI_API_KEY', 'ZHIPUAI_API_KEY'], baseUrl: 'https://api.z.ai/api/paas/v4', defaultModel: 'glm-4.6' },
  { name: 'moonshot', kind: 'direct', label: 'Moonshot (Kimi)', envKeys: ['CMDR_MOONSHOT_API_KEY', 'MOONSHOT_API_KEY'], baseUrl: 'https://api.moonshot.ai/v1', defaultModel: 'kimi-k2' },
  { name: 'qwen', kind: 'direct', label: 'Qwen (DashScope)', envKeys: ['CMDR_QWEN_API_KEY', 'QWEN_API_KEY', 'DASHSCOPE_API_KEY'], baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen3-max' },
  { name: 'deepinfra', kind: 'direct', label: 'DeepInfra', envKeys: ['CMDR_DEEPINFRA_API_KEY', 'DEEPINFRA_API_KEY'], baseUrl: 'https://api.deepinfra.com/v1/openai', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'hyperbolic', kind: 'direct', label: 'Hyperbolic', envKeys: ['CMDR_HYPERBOLIC_API_KEY', 'HYPERBOLIC_API_KEY'], baseUrl: 'https://api.hyperbolic.xyz/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'nebius', kind: 'direct', label: 'Nebius AI Studio', envKeys: ['CMDR_NEBIUS_API_KEY', 'NEBIUS_API_KEY'], baseUrl: 'https://api.studio.nebius.ai/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'novita', kind: 'direct', label: 'Novita AI', envKeys: ['CMDR_NOVITA_API_KEY', 'NOVITA_API_KEY'], baseUrl: 'https://api.novita.ai/v3/openai', defaultModel: 'meta-llama/llama-3.3-70b-instruct' },
  { name: 'siliconflow', kind: 'direct', label: 'SiliconFlow', envKeys: ['CMDR_SILICONFLOW_API_KEY', 'SILICONFLOW_API_KEY'], baseUrl: 'https://api.siliconflow.cn/v1', defaultModel: 'Qwen/Qwen3-235B-A22B-Instruct-2507' },
  { name: 'cerebras', kind: 'direct', label: 'Cerebras', envKeys: ['CMDR_CEREBRAS_API_KEY', 'CEREBRAS_API_KEY'], baseUrl: 'https://api.cerebras.ai/v1', defaultModel: 'llama3.1-8b' },
  { name: 'sambanova', kind: 'direct', label: 'SambaNova', envKeys: ['CMDR_SAMBANOVA_API_KEY', 'SAMBANOVA_API_KEY'], baseUrl: 'https://api.sambanova.ai/v1', defaultModel: 'Meta-Llama-3.3-70B-Instruct' },
  { name: 'huggingface', kind: 'direct', label: 'Hugging Face', envKeys: ['CMDR_HUGGINGFACE_API_KEY', 'HF_TOKEN', 'HUGGINGFACE_API_KEY'], baseUrl: 'https://router.huggingface.co/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'github', kind: 'direct', label: 'GitHub Models', envKeys: ['CMDR_GITHUB_MODELS_TOKEN', 'GITHUB_TOKEN'], baseUrl: 'https://models.github.ai/inference', defaultModel: 'openai/gpt-4.1' },
  { name: 'azure', kind: 'direct', label: 'Azure OpenAI', envKeys: ['CMDR_AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_API_KEY'], endpointEnv: 'AZURE_OPENAI_ENDPOINT', defaultModel: 'gpt-4o', note: 'Set AZURE_OPENAI_ENDPOINT (or CMDR_AZURE_BASE_URL); the deployment is the model.' },
  { name: 'cloudflare', kind: 'direct', label: 'Cloudflare Workers AI', envKeys: ['CMDR_CLOUDFLARE_API_KEY', 'CLOUDFLARE_API_TOKEN'], endpointEnv: 'CLOUDFLARE_ACCOUNT_ID', defaultModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', note: 'Set CLOUDFLARE_ACCOUNT_ID and the token; the URL is built from them.' },
  { name: 'baseten', kind: 'direct', label: 'Baseten', envKeys: ['CMDR_BASETEN_API_KEY', 'BASETEN_API_KEY'], baseUrl: 'https://inference.baseten.co/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'anyscale', kind: 'direct', label: 'Anyscale Endpoints', envKeys: ['CMDR_ANYSCALE_API_KEY', 'ANYSCALE_API_KEY'], baseUrl: 'https://api.endpoints.anyscale.com/v1', defaultModel: 'meta-llama/Llama-3-70b-chat-hf' },
  { name: 'lepton', kind: 'direct', label: 'Lepton AI', envKeys: ['CMDR_LEPTON_API_KEY', 'LEPTON_API_KEY'], endpointEnv: 'LEPTON_MODEL', defaultModel: 'llama3-3-70b', note: 'Set LEPTON_MODEL; the URL is built from the model.' },
  { name: 'chutes', kind: 'direct', label: 'Chutes', envKeys: ['CMDR_CHUTES_API_KEY', 'CHUTES_API_KEY'], baseUrl: 'https://llm.chutes.ai/v1', defaultModel: 'deepseek-ai/DeepSeek-V3' },
  { name: 'ai21', kind: 'direct', label: 'AI21 Labs', envKeys: ['CMDR_AI21_API_KEY', 'AI21_API_KEY'], baseUrl: 'https://api.ai21.com/studio/v1', defaultModel: 'jamba-1.5-large' },
  { name: 'upstage', kind: 'direct', label: 'Upstage', envKeys: ['CMDR_UPSTAGE_API_KEY', 'UPSTAGE_API_KEY'], baseUrl: 'https://api.upstage.ai/v1', defaultModel: 'solar-pro' },
  { name: 'qianfan', kind: 'direct', label: 'Baidu Qianfan', envKeys: ['CMDR_QIANFAN_API_KEY', 'QIANFAN_API_KEY'], baseUrl: 'https://qianfan.baidubce.com/v2', defaultModel: 'ernie-4.5-8k-preview' },
  { name: 'hunyuan', kind: 'direct', label: 'Tencent Hunyuan', envKeys: ['CMDR_HUNYUAN_API_KEY', 'HUNYUAN_API_KEY'], baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', defaultModel: 'hunyuan-turbos-latest' },
  { name: 'volcengine', kind: 'direct', label: 'Volcengine (Doubao)', envKeys: ['CMDR_VOLCENGINE_API_KEY', 'VOLCENGINE_API_KEY', 'ARK_API_KEY'], baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', defaultModel: 'doubao-seed-1.6' },
  { name: 'stepfun', kind: 'direct', label: 'StepFun', envKeys: ['CMDR_STEPFUN_API_KEY', 'STEPFUN_API_KEY'], baseUrl: 'https://api.stepfun.com/v1', defaultModel: 'step-3' },
  { name: 'yi', kind: 'direct', label: 'Yi (01.AI)', envKeys: ['CMDR_YI_API_KEY', 'YI_API_KEY'], baseUrl: 'https://api.lingyiwanwu.com/v1', defaultModel: 'yi-large' },
  { name: 'spark', kind: 'direct', label: 'iFlytek Spark', envKeys: ['CMDR_SPARK_API_KEY', 'SPARK_API_KEY'], baseUrl: 'https://spark-api-open.xf-yun.com/v1', defaultModel: 'generalv3.5' },
  { name: 'nvidia', kind: 'direct', label: 'NVIDIA NIM', envKeys: ['CMDR_NVIDIA_API_KEY', 'NVIDIA_API_KEY'], baseUrl: 'https://integrate.api.nvidia.com/v1', defaultModel: 'meta/llama-3.3-70b-instruct' },
  { name: 'ovh', kind: 'direct', label: 'OVH AI', envKeys: ['CMDR_OVH_API_KEY', 'OVH_AI_API_KEY'], baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', defaultModel: 'Meta-Llama-3_3-70B-Instruct' },
  { name: 'scaleway', kind: 'direct', label: 'Scaleway', envKeys: ['CMDR_SCALEWAY_API_KEY', 'SCW_SECRET_KEY'], baseUrl: 'https://api.scaleway.ai/v1', defaultModel: 'llama-3.3-70b-instruct' },
  { name: 'requesty', kind: 'direct', label: 'Requesty', envKeys: ['CMDR_REQUESTY_API_KEY', 'REQUESTY_API_KEY'], baseUrl: 'https://router.requesty.ai/v1', defaultModel: 'openai/gpt-5' },
  { name: 'portkey', kind: 'direct', label: 'Portkey', envKeys: ['CMDR_PORTKEY_API_KEY', 'PORTKEY_API_KEY'], baseUrl: 'https://api.portkey.ai/v1', defaultModel: 'gpt-5' },
  { name: 'unify', kind: 'direct', label: 'Unify', envKeys: ['CMDR_UNIFY_API_KEY', 'UNIFY_API_KEY'], baseUrl: 'https://api.unify.ai/v1', defaultModel: 'gpt-5' },
  { name: 'kluster', kind: 'direct', label: 'Kluster', envKeys: ['CMDR_KLUSTER_API_KEY', 'KLUSTER_API_KEY'], baseUrl: 'https://api.kluster.ai/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' },
  { name: 'targon', kind: 'direct', label: 'Targon', envKeys: ['CMDR_TARGON_API_KEY', 'TARGON_API_KEY'], baseUrl: 'https://api.targon.ai/v1', defaultModel: 'deepseek-ai/DeepSeek-V3' },
  { name: 'lambda', kind: 'direct', label: 'Lambda', envKeys: ['CMDR_LAMBDA_API_KEY', 'LAMBDA_API_KEY'], baseUrl: 'https://api.lambdalabs.com/v1', defaultModel: 'llama3.3-70b-instruct-fp8' },
  { name: 'opencode', kind: 'direct', label: 'OpenCode Zen', envKeys: ['CMDR_OPENCODE_API_KEY', 'OPENCODE_API_KEY'], baseUrl: 'https://opencode.ai/zen/v1', defaultModel: 'qwen3-coder' },
  { name: 'cline', kind: 'direct', label: 'Cline', envKeys: ['CMDR_CLINE_API_KEY', 'CLINE_API_KEY'], baseUrl: 'https://api.cline.bot/api/v1', defaultModel: 'anthropic/claude-sonnet-4-5' },
  { name: 'ollama', kind: 'local', label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', defaultModel: 'qwen3-coder:latest', note: 'Optional: no key, no cloud. Not required to start cmdr.' },
  { name: 'lmstudio', kind: 'local', label: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', defaultModel: 'local-model' },
  { name: 'vllm', kind: 'local', label: 'vLLM (local)', baseUrl: 'http://localhost:8000/v1', defaultModel: 'local-model' },
  { name: 'llamacpp', kind: 'local', label: 'llama.cpp (local)', baseUrl: 'http://localhost:8080/v1', defaultModel: 'local-model' },
  { name: 'portal', kind: 'oauth', label: 'cmdr portal (OAuth)', envKeys: ['CMDR_PORTAL_CLIENT_ID'], note: 'Sign-in needs cmdr’s own client registration; none is embedded.' },
]

export function getProvider(name: string): ProviderSpec | undefined {
  return PROVIDERS.find(provider => provider.name === name)
}

export function providerNames(): string[] {
  return PROVIDERS.map(provider => provider.name)
}

/** First environment variable that is set, if any. */
export function resolveEnvKey(spec: ProviderSpec): string | undefined {
  for (const key of spec.envKeys ?? []) {
    const value = process.env[key]?.trim()
    if (value) return value
  }
  return undefined
}

export type Availability =
  | { ready: true }
  | { ready: false; reason: string; action: string }

export function availability(spec: ProviderSpec): Availability {
  if (spec.kind === 'local') return { ready: true }

  if (spec.kind === 'direct') {
    return resolveEnvKey(spec)
      ? { ready: true }
      : {
          ready: false,
          reason: `no API key found (${(spec.envKeys ?? []).join(' or ')})`,
          action: `export ${spec.envKeys?.[0] ?? 'CMDR_API_KEY'}=...`,
        }
  }

  const clientId = spec.envKeys?.[0] ? process.env[spec.envKeys[0]]?.trim() : undefined
  return clientId
    ? { ready: true }
    : {
        ready: false,
        reason: 'no client registration (no client id is set)',
        action: 'register cmdr as its own client — see docs/providers.md',
      }
}

/** The first direct provider whose key is set, in catalogue order. */
export function firstKeyedProvider(): string | undefined {
  return PROVIDERS.find(provider => provider.kind === 'direct' && resolveEnvKey(provider))?.name
}

/** The default model for a provider, when none is given. */
export function defaultModelFor(name: string): string | undefined {
  return getProvider(name)?.defaultModel
}

/** The provider a model name suggests, or undefined when it is not obvious. */
export function detectProviderFromModel(model: string): string | undefined {
  // An Ollama tag (`qwen3-coder:latest`, `minimax-m2.5:cloud`) names a local
  // model, whatever the prefix says.
  if (model.includes(':')) return 'ollama'
  if (/^claude-/i.test(model)) return 'anthropic'
  if (/^gemini-/i.test(model)) return 'google'
  if (/^gpt-|^o1|^o3|^chatgpt/i.test(model)) return 'openai'
  if (/^mistral-|^codestral-/i.test(model)) return 'mistral'
  if (/^deepseek-/i.test(model)) return 'deepseek'
  if (/^grok-/i.test(model)) return 'xai'
  if (/^glm-/i.test(model)) return 'zai'
  if (/^kimi-/i.test(model)) return 'moonshot'
  if (/^minimax-/i.test(model)) return 'minimax'
  if (/^qwen/i.test(model) && !model.includes(':')) return 'qwen'
  return undefined
}
