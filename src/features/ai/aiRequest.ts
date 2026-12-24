/**
 * Provider requests, shared by the browser and the server functions. No
 * imports: the Vercel functions load it directly as an ES module.
 *
 * Providers are a fixed list. Each has one fixed HTTPS endpoint, so neither a
 * user nor a stored key can point a request at another host (no SSRF), and the
 * Content-Security-Policy lists exactly these hosts.
 */
export const MAX_ACTIVITIES = 100; // Same as LIMITS.maxActivities.

export type ProviderId = 'groq' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'mistral';
export type ProviderFormat = 'openai' | 'anthropic';

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  format: ProviderFormat;
  endpoint: string;
  /** Low-cost default model. The user may type another id. */
  defaultModel: string;
  keysUrl: string;
  keysHost: string;
  /** Only Groq keeps the low temperature it always had; others may reject it. */
  temperature?: number;
}

const GROQ: ProviderInfo = {
  id: 'groq',
  name: 'Groq',
  format: 'openai',
  endpoint: 'https://api.groq.com/openai/v1/chat/completions',
  defaultModel: 'openai/gpt-oss-120b',
  keysUrl: 'https://console.groq.com/keys',
  keysHost: 'console.groq.com',
  temperature: 0.3,
};

export const PROVIDERS: readonly ProviderInfo[] = [
  GROQ,
  {
    id: 'openai',
    name: 'OpenAI',
    format: 'openai',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-6-luna',
    keysUrl: 'https://platform.openai.com/api-keys',
    keysHost: 'platform.openai.com',
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    format: 'anthropic',
    endpoint: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-haiku-5-5',
    keysUrl: 'https://platform.claude.com/settings/keys',
    keysHost: 'platform.claude.com',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    format: 'openai',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-helium',
    keysUrl: 'https://aistudio.google.com/apikey',
    keysHost: 'aistudio.google.com',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (any model)',
    format: 'openai',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'openai/gpt-oss-120b',
    keysUrl: 'https://openrouter.ai/keys',
    keysHost: 'openrouter.ai',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    format: 'openai',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    defaultModel: 'mistral-small-latest',
    keysUrl: 'https://console.mistral.ai/api-keys',
    keysHost: 'console.mistral.ai',
  },
];

export const DEFAULT_PROVIDER: ProviderId = 'groq';
export const DEFAULT_PROVIDER_INFO: ProviderInfo = GROQ;

export function providerInfo(id: string): ProviderInfo | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

/** Model ids are plain tokens. This keeps odd text out of the request body. */
export function isValidModel(model: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(model);
}

/** Best guess from a key prefix. Only a suggestion: the user always chooses. */
export function detectProvider(key: string): ProviderId | null {
  const k = key.trim();
  if (k.startsWith('gsk_')) return 'groq';
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('sk-or-')) return 'openrouter';
  if (k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}

const SYSTEM_PROMPT = `You turn a description of a work session into a timed plan.
Reply with JSON only: {"title": string, "activities": [{"name": string, "kind": "work"|"break", "minutes": number}]}.
Use short activity names in the user's language. Use whole minutes from 1 to 1440. At most ${MAX_ACTIVITIES} activities.`;

export interface ProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** The only place that sends a key. It goes to the chosen provider's own endpoint, nowhere else. */
export function buildProviderRequest(provider: ProviderId, model: string, key: string, description: string, fromBrowser: boolean): ProviderRequest {
  const info = providerInfo(provider);
  if (!info || !isValidModel(model)) throw new Error('bad-provider');
  if (info.format === 'anthropic') {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    };
    if (fromBrowser) headers['anthropic-dangerous-direct-browser-access'] = 'true';
    return {
      url: info.endpoint,
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: description }],
      }),
    };
  }
  const payload: Record<string, unknown> = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: description },
    ],
  };
  if (info.temperature !== undefined) payload.temperature = info.temperature;
  return {
    url: info.endpoint,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(payload),
  };
}

/** Reads the model's text from either reply format. */
export function extractContent(provider: ProviderId, data: unknown): string | null {
  const d = data as {
    choices?: { message?: { content?: unknown } }[];
    content?: { type?: string; text?: unknown }[];
  } | null;
  if (providerInfo(provider)?.format === 'anthropic') {
    const block = d?.content?.find((b) => b.type === 'text');
    return typeof block?.text === 'string' ? block.text : null;
  }
  const c = d?.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : null;
}

export type ProviderFailure = 'auth' | 'credit' | 'model' | 'rate' | 'network';

/** Maps a provider's HTTP status to a short, safe reason. */
export function classifyStatus(status: number): ProviderFailure {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'credit';
  if (status === 404) return 'model';
  if (status === 429) return 'rate';
  return 'network';
}

/** What the sealed key holds. A bare string (older Groq-only keys) means Groq with its default model. */
export interface KeyConfig {
  provider: ProviderId;
  model: string;
  key: string;
}

export function packConfig(c: KeyConfig): string {
  return JSON.stringify({ v: 2, p: c.provider, m: c.model, k: c.key });
}

export function unpackConfig(plain: string): KeyConfig | null {
  if (!plain.startsWith('{')) {
    const g = providerInfo('groq');
    return g ? { provider: 'groq', model: g.defaultModel, key: plain } : null;
  }
  try {
    const o = JSON.parse(plain) as { p?: unknown; m?: unknown; k?: unknown };
    if (typeof o.p !== 'string' || typeof o.m !== 'string' || typeof o.k !== 'string' || !providerInfo(o.p) || !isValidModel(o.m)) return null;
    return { provider: o.p as ProviderId, model: o.m, key: o.k };
  } catch {
    return null;
  }
}
