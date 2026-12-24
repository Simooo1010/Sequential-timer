import { describe, expect, it } from 'vitest';
import { AiError, generatePlan, loadConfig, parsePlan, removeKey, saveConfig, type KeyConfig, type KeyStore } from '../../src/features/ai/aiPlanner';

const cfg: KeyConfig = {
  provider: 'groq',
  model: 'openai/gpt-oss-120b',
  key: 'k',
};
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('parsePlan', () => {
  it('converts minutes and kinds', () => {
    const plan = parsePlan(
      JSON.stringify({
        title: 'Study',
        activities: [
          { name: 'Read', kind: 'work', minutes: 25 },
          { name: 'Rest', kind: 'break', minutes: 5 },
        ],
      }),
      id,
    );
    expect(plan.title).toBe('Study');
    expect(plan.activities.map((a) => [a.name, a.kind, a.durationSeconds])).toEqual([
      ['Read', 'work', 1500],
      ['Rest', 'break', 300],
    ]);
  });
  it('rejects bad output', () => {
    expect(() => parsePlan('not json', id)).toThrow(AiError);
    expect(() => parsePlan('{"activities":[]}', id)).toThrow(AiError);
    expect(() => parsePlan('{"activities":[{"name":"","minutes":5}]}', id)).toThrow(AiError);
  });
  it('clamps durations and strips control characters', () => {
    const plan = parsePlan('{"activities":[{"name":"A\\nB","minutes":99999}]}', id);
    expect(plan.activities[0]).toMatchObject({
      name: 'A B',
      durationSeconds: 86400,
      kind: 'work',
    });
  });
});

describe('generatePlan', () => {
  const reply = (status: number, body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as typeof fetch;
  it('maps HTTP errors', async () => {
    await expect(generatePlan('x', cfg, id, reply(401, {}))).rejects.toMatchObject({ code: 'auth' });
    await expect(generatePlan('x', cfg, id, reply(429, {}))).rejects.toMatchObject({ code: 'rate' });
  });
  it('returns a plan', async () => {
    const content = JSON.stringify({
      title: 'T',
      activities: [{ name: 'Go', kind: 'work', minutes: 10 }],
    });
    const plan = await generatePlan('x', cfg, id, reply(200, { choices: [{ message: { content } }] }));
    expect(plan.activities).toHaveLength(1);
  });
  it('maps credit and unknown-model errors', async () => {
    await expect(generatePlan('x', cfg, id, reply(402, {}))).rejects.toMatchObject({ code: 'credit' });
    await expect(generatePlan('x', cfg, id, reply(404, {}))).rejects.toMatchObject({ code: 'model' });
    await expect(generatePlan('x', cfg, id, reply(400, { error: 'The model does not exist' }))).rejects.toMatchObject({ code: 'model' });
  });
});

describe('key store', () => {
  it('saves, loads and removes', () => {
    const m = new Map<string, string>();
    const s: KeyStore = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    };
    saveConfig({ provider: 'openai', model: 'gpt-6-luna', key: ' sk-1 ' }, s);
    expect(loadConfig(s)).toEqual({
      provider: 'openai',
      model: 'gpt-6-luna',
      key: 'sk-1',
    });
    removeKey(s);
    expect(loadConfig(s)).toBeNull();
  });
  it('reads a key saved before other providers existed as Groq', () => {
    const m = new Map<string, string>([['sequential.ai.groqKey', 'gsk_old']]);
    const s: KeyStore = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    };
    expect(loadConfig(s)).toEqual({
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      key: 'gsk_old',
    });
  });
});

describe('accountBackend', () => {
  it('seals through the server, stores only the sealed form and maps errors', async () => {
    const { accountBackend } = await import('../../src/features/ai/aiPlanner');
    let stored: string | null = null;
    const port = {
      idToken: () => Promise.resolve('tok'),
      readAiKey: () => Promise.resolve(stored),
      writeAiKey: (s: string | null) => {
        stored = s;
        return Promise.resolve();
      },
    };
    const fetchImpl = ((url: string) =>
      Promise.resolve(
        url === '/api/ai-key' ? Response.json({ sealed: 'v1.a.b' }) : Response.json({ error: 'not-configured' }, { status: 503 }),
      )) as typeof fetch;
    const hints = new Map<string, string>();
    const b = accountBackend(port, fetchImpl, {
      getItem: (k) => hints.get(k) ?? null,
      setItem: (k, v) => hints.set(k, v),
      removeItem: (k) => hints.delete(k),
    });
    expect(await b.hasKey()).toBe(false);
    await b.saveKey(cfg);
    expect(stored).toBe('v1.a.b');
    expect(b.selection()).toMatchObject({ provider: 'groq' });
    await expect(b.generate('x', id)).rejects.toMatchObject({ code: 'server' });
    await b.removeKey();
    expect(stored).toBeNull();
  });
});

describe('aiRequest', () => {
  it('keeps the activity limit in step with the schema', async () => {
    const { MAX_ACTIVITIES } = await import('../../src/features/ai/aiRequest');
    const { LIMITS } = await import('../../src/domain/schema');
    expect(MAX_ACTIVITIES).toBe(LIMITS.maxActivities);
  });
});

describe('signedInBackend', () => {
  it('falls back to the device key when the server is not configured', async () => {
    const { signedInBackend, deviceBackend, AiError: E } = await import('../../src/features/ai/aiPlanner');
    const m = new Map<string, string>();
    const store: KeyStore = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => m.set(k, v),
      removeItem: (k) => m.delete(k),
    };
    const account = {
      kind: 'account' as const,
      hasKey: () => Promise.resolve(false),
      selection: () => null,
      saveKey: () => Promise.reject(new E('server')),
      removeKey: () => Promise.resolve(),
      generate: () => Promise.reject(new E('server')),
    };
    const b = signedInBackend(account, deviceBackend(store));
    await b.saveKey(cfg);
    expect(b.kind).toBe('device');
    expect(await b.hasKey()).toBe(true);
  });
});
