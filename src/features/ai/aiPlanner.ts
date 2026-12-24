/**
 * AI planning ("Describe it, get a tape"). The user supplies their own Groq
 * key. Signed in: the server seals it and the account keeps the sealed form.
 * Otherwise it stays on this device only. Keys are never exported or logged.
 * A request is sent only after an explicit user action.
 */
import { LIMITS, type DraftActivity } from '../../domain/schema';

export { AI_ENDPOINT, AI_MODEL, AI_PROVIDER, buildRequestBody } from './aiRequest';
import { AI_ENDPOINT, buildRequestBody } from './aiRequest';
const KEY_STORAGE = 'sequential.ai.groqKey';

export interface KeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadKey(store: KeyStore = localStorage): string | null {
  try {
    return store.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}
export function saveKey(key: string, store: KeyStore = localStorage): void {
  store.setItem(KEY_STORAGE, key.trim());
}
export function removeKey(store: KeyStore = localStorage): void {
  store.removeItem(KEY_STORAGE);
}

export type AiErrorCode = 'auth' | 'rate' | 'network' | 'invalid' | 'server' | 'session';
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

export async function generatePlan(description: string, key: string, newId: () => string, fetchImpl: typeof fetch = fetch): Promise<AiPlan> {
  let res: Response;
  try {
    res = await fetchImpl(AI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: buildRequestBody(description),
    });
  } catch {
    throw new AiError('network');
  }
  if (res.status === 401 || res.status === 403) throw new AiError('auth');
  if (res.status === 429) throw new AiError('rate');
  if (!res.ok) throw new AiError('network');
  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
  } | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new AiError('invalid');
  return parsePlan(content, newId);
}

/**
 * Where the key lives. Signed in: sealed by the server and kept in the
 * account. Not signed in (or accounts off): on this device only.
 */
export interface AiBackend {
  kind: 'account' | 'device';
  hasKey(): Promise<boolean>;
  saveKey(key: string): Promise<void>;
  removeKey(): Promise<void>;
  generate(description: string, newId: () => string): Promise<AiPlan>;
}

export function deviceBackend(store: KeyStore = localStorage, fetchImpl: typeof fetch = fetch): AiBackend {
  return {
    kind: 'device',
    hasKey: () => Promise.resolve(Boolean(loadKey(store))),
    saveKey: (key) => {
      saveKey(key, store);
      return Promise.resolve();
    },
    removeKey: () => {
      removeKey(store);
      return Promise.resolve();
    },
    generate: (description, newId) => {
      const key = loadKey(store);
      if (!key) return Promise.reject(new AiError('auth'));
      return generatePlan(description, key, newId, fetchImpl);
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
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError('network');
  }
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) throw serverError(res.status, data?.error);
  return data;
}

export function accountBackend(port: AccountKeyPort, fetchImpl: typeof fetch = fetch): AiBackend {
  let sealed: string | null | undefined;
  const current = async () => (sealed === undefined ? (sealed = await port.readAiKey()) : sealed);
  return {
    kind: 'account',
    hasKey: async () => Boolean(await current()),
    async saveKey(key) {
      const data = (await callServer('/api/ai-key', await port.idToken(), { key: key.trim() }, fetchImpl)) as { sealed?: unknown };
      if (typeof data.sealed !== 'string') throw new AiError('network');
      await port.writeAiKey(data.sealed);
      sealed = data.sealed;
    },
    async removeKey() {
      await port.writeAiKey(null);
      sealed = null;
    },
    async generate(description, newId) {
      const s = await current();
      if (!s) throw new AiError('auth');
      const data = (await callServer('/api/ai-plan', await port.idToken(), { sealed: s, description }, fetchImpl)) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content;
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
    async saveKey(key) {
      if (kind === 'account') {
        try {
          await account.saveKey(key);
          return;
        } catch (e) {
          if (!(e instanceof AiError && e.code === 'server')) throw e;
          kind = 'device';
        }
      }
      await device.saveKey(key);
    },
    async removeKey() {
      await device.removeKey();
      await account.removeKey().catch(() => undefined);
      kind = 'account';
    },
    generate: async (description, newId) => (await pick()).generate(description, newId),
  };
}
