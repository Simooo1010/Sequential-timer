/**
 * AI planning ("Describe it, get a tape"). The user supplies their own key
 * for one of a fixed list of providers. Signed in: the server seals it and the account keeps the sealed form.
 * Otherwise it stays on this device only. Keys are never exported or logged.
 * A request is sent only after an explicit user action.
 */
import { LIMITS, type DraftActivity } from '../../domain/schema';

export { DEFAULT_PROVIDER, DEFAULT_PROVIDER_INFO, PROVIDERS, detectProvider, providerInfo, type ProviderId, type ProviderInfo } from './aiRequest';
import { buildProviderRequest, classifyStatus, extractContent, providerInfo, type KeyConfig, type ProviderId } from './aiRequest';

export type { KeyConfig };

const LEGACY_KEY_STORAGE = 'sequential.ai.groqKey';
const CONFIG_STORAGE = 'sequential.ai.config';
const HINT_STORAGE = 'sequential.ai.hint';

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Which provider and model the user chose. Not secret: shown in the dialog text. */
export interface Selection {
  provider: ProviderId;
  model: string;
}

function parseSelection(raw: string | null): Selection | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { p?: unknown; m?: unknown };
    return typeof o.p === 'string' && typeof o.m === 'string' && providerInfo(o.p) ? { provider: o.p as ProviderId, model: o.m } : null;
  } catch {
    return null;
  }
}

export function loadConfig(store: KeyStore = localStorage): KeyConfig | null {
  try {
    const raw = store.getItem(CONFIG_STORAGE);
    if (raw) {
      const o = JSON.parse(raw) as { k?: unknown };
      const sel = parseSelection(raw);
      if (sel && typeof o.k === 'string' && o.k) return { ...sel, key: o.k };
    }
    // Keys saved before other providers existed were Groq keys.
    const legacy = store.getItem(LEGACY_KEY_STORAGE);
    const g = providerInfo('groq');
    return legacy && g ? { provider: 'groq', model: g.defaultModel, key: legacy } : null;
  } catch {
    return null;
  }
}
export function saveConfig(cfg: KeyConfig, store: KeyStore = localStorage): void {
  store.setItem(CONFIG_STORAGE, JSON.stringify({ p: cfg.provider, m: cfg.model, k: cfg.key.trim() }));
  store.removeItem(LEGACY_KEY_STORAGE);
}
export function removeKey(store: KeyStore = localStorage): void {
  store.removeItem(CONFIG_STORAGE);
  store.removeItem(LEGACY_KEY_STORAGE);
  store.removeItem(HINT_STORAGE);
}
function saveHint(sel: Selection, store: KeyStore): void {
  try {
    store.setItem(HINT_STORAGE, JSON.stringify({ p: sel.provider, m: sel.model }));
  } catch {
    /* A missing hint only changes the wording in the dialog. */
  }
}
function loadHint(store: KeyStore): Selection | null {
  try {
    return parseSelection(store.getItem(HINT_STORAGE));
  } catch {
    return null;
  }
}

export type AiErrorCode = 'auth' | 'credit' | 'model' | 'rate' | 'network' | 'invalid' | 'server' | 'session';
export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
  }
}

export interface AiPlan {
  title: string;
  activities: DraftActivity[];
}

/** Validates the model's JSON. Never executes it; drops nothing silently. */
export function parsePlan(content: string, newId: () => string): AiPlan {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new AiError('invalid');
  }
  if (typeof raw !== 'object' || raw === null) throw new AiError('invalid');
  const obj = raw as { title?: unknown; activities?: unknown };
  if (!Array.isArray(obj.activities) || obj.activities.length === 0 || obj.activities.length > LIMITS.maxActivities) {
    throw new AiError('invalid');
  }
  const clean = (v: unknown) =>
    typeof v === 'string'
      ? v
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .trim()
          .slice(0, LIMITS.maxNameLength)
      : '';
  const activities = obj.activities.map((item: unknown): DraftActivity => {
    const a = (item ?? {}) as {
      name?: unknown;
      kind?: unknown;
      minutes?: unknown;
    };
    const name = clean(a.name);
    const minutes = typeof a.minutes === 'number' ? Math.round(a.minutes) : NaN;
    if (!name || !Number.isFinite(minutes)) throw new AiError('invalid');
    const seconds = Math.min(LIMITS.maxDurationSeconds, Math.max(60, minutes * 60));
    return {
      id: newId(),
      name,
      kind: a.kind === 'break' ? 'break' : 'work',
      durationSeconds: seconds,
    };
  });
  return { title: clean(obj.title), activities };
}

export async function generatePlan(description: string, cfg: KeyConfig, newId: () => string, fetchImpl: typeof fetch = fetch): Promise<AiPlan> {
  const req = buildProviderRequest(cfg.provider, cfg.model, cfg.key, description, true);
  let res: Response;
  try {
    res = await fetchImpl(req.url, {
      method: 'POST',
      headers: req.headers,
      body: req.body,
    });
  } catch {
    throw new AiError('network');
  }
  if (!res.ok) {
    let kind = classifyStatus(res.status);
    if (res.status === 400 && /model/i.test(await res.text().catch(() => ''))) kind = 'model';
    throw new AiError(kind);
  }
  const content = extractContent(cfg.provider, await res.json().catch(() => null));
  if (content === null) throw new AiError('invalid');
  return parsePlan(content, newId);
}

/**
 * Where the key lives. Signed in: sealed by the server and kept in the
 * account. Not signed in (or accounts off): on this device only.
 */
export interface AiBackend {
  kind: 'account' | 'device';
  hasKey(): Promise<boolean>;
  /** The provider and model last chosen on this device, if known. */
  selection(): Selection | null;
  saveKey(cfg: KeyConfig): Promise<void>;
  removeKey(): Promise<void>;
  generate(description: string, newId: () => string): Promise<AiPlan>;
}

export function deviceBackend(store: KeyStore = localStorage, fetchImpl: typeof fetch = fetch): AiBackend {
  return {
    kind: 'device',
    hasKey: () => Promise.resolve(Boolean(loadConfig(store))),
    selection: () => loadConfig(store),
    saveKey: (cfg) => {
      saveConfig(cfg, store);
      return Promise.resolve();
    },
    removeKey: () => {
      removeKey(store);
      return Promise.resolve();
    },
    generate: (description, newId) => {
      const cfg = loadConfig(store);
      if (!cfg) return Promise.reject(new AiError('auth'));
      return generatePlan(description, cfg, newId, fetchImpl);
    },
  };
}

export interface AccountKeyPort {
  idToken(): Promise<string>;
  readAiKey(): Promise<string | null>;
  writeAiKey(sealed: string | null): Promise<void>;
}

function serverError(status: number, code: unknown): AiError {
  if (code === 'provider-auth' || code === 'bad-key') return new AiError('auth');
  if (code === 'provider-credit') return new AiError('credit');
  if (code === 'provider-model' || code === 'bad-model') return new AiError('model');
  if (code === 'invalid') return new AiError('invalid');
  if (status === 429) return new AiError('rate');
  if (status === 503 && code === 'not-configured') return new AiError('server');
  if (status === 401 || status === 403) return new AiError('session');
  return new AiError('network');
}

async function callServer(path: string, token: string, body: unknown, fetchImpl: typeof fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError('network');
  }
  const data = (await res.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  if (!res.ok) throw serverError(res.status, data?.error);
  return data;
}

export function accountBackend(port: AccountKeyPort, fetchImpl: typeof fetch = fetch, hintStore: KeyStore = localStorage): AiBackend {
  let sealed: string | null | undefined;
  const current = async () => (sealed === undefined ? (sealed = await port.readAiKey()) : sealed);
  return {
    kind: 'account',
    hasKey: async () => Boolean(await current()),
    selection: () => loadHint(hintStore),
    async saveKey(cfg) {
      const data = (await callServer('/api/ai-key', await port.idToken(), { key: cfg.key.trim(), provider: cfg.provider, model: cfg.model }, fetchImpl)) as {
        sealed?: unknown;
      };
      if (typeof data.sealed !== 'string') throw new AiError('network');
      await port.writeAiKey(data.sealed);
      sealed = data.sealed;
      saveHint(cfg, hintStore);
    },
    async removeKey() {
      await port.writeAiKey(null);
      sealed = null;
      try {
        hintStore.removeItem(HINT_STORAGE);
      } catch {
        /* Nothing to clean up. */
      }
    },
    async generate(description, newId) {
      const s = await current();
      if (!s) throw new AiError('auth');
      const data = (await callServer('/api/ai-plan', await port.idToken(), { sealed: s, description }, fetchImpl)) as { content?: unknown };
      const content = data.content;
      if (typeof content !== 'string') throw new AiError('invalid');
      return parsePlan(content, newId);
    },
  };
}

/**
 * Signed in: use the account key. If the server is not set up for sealing
 * (no AI_KEY_SECRET), fall back to a key on this device so AI still works.
 */
export function signedInBackend(account: AiBackend, device: AiBackend): AiBackend {
  let kind: AiBackend['kind'] = 'account';
  const pick = async () => {
    if (kind === 'device') return device;
    if (await account.hasKey().catch(() => false)) return account;
    if (await device.hasKey()) kind = 'device';
    return kind === 'device' ? device : account;
  };
  return {
    get kind() {
      return kind;
    },
    hasKey: async () => (await pick()).hasKey(),
    selection: () => (kind === 'device' ? device.selection() : (account.selection() ?? device.selection())),
    async saveKey(cfg) {
      if (kind === 'account') {
        try {
          await account.saveKey(cfg);
          return;
        } catch (e) {
          if (!(e instanceof AiError && e.code === 'server')) throw e;
          kind = 'device';
        }
      }
      await device.saveKey(cfg);
    },
    async removeKey() {
      await device.removeKey();
      await account.removeKey().catch(() => undefined);
      kind = 'account';
    },
    generate: async (description, newId) => (await pick()).generate(description, newId),
  };
}
