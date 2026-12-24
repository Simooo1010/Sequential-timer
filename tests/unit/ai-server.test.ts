import { describe, expect, it } from 'vitest';
import { decryptKey, encryptKey, handlePlan, handleSealKey, verifyIdToken, type ServerEnv } from '../../src/server/aiServer';

const SECRET = 'x'.repeat(40);
const PROJECT = 'demo-project';

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const sign = async (claims: Record<string, unknown>) => {
    const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
    const p = b64url(JSON.stringify(claims));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
  };
  return { jwk, sign };
}

const now = 1_800_000_000_000;
const claims = (over: Record<string, unknown> = {}) => ({
  iss: `https://securetoken.google.com/${PROJECT}`,
  aud: PROJECT,
  sub: 'alice',
  iat: now / 1000 - 10,
  exp: now / 1000 + 3600,
  email_verified: true,
  ...over,
});

describe('key sealing', () => {
  it('round-trips and is bound to the uid', async () => {
    const sealed = await encryptKey('gsk_secret_value', 'alice', SECRET);
    expect(sealed).not.toContain('gsk_secret_value');
    expect(await decryptKey(sealed, 'alice', SECRET)).toBe('gsk_secret_value');
    await expect(decryptKey(sealed, 'bob', SECRET)).rejects.toMatchObject({ code: 'bad-key' });
    await expect(decryptKey(sealed, 'alice', 'y'.repeat(40))).rejects.toMatchObject({ code: 'bad-key' });
  });
  it('refuses a short server secret', async () => {
    await expect(encryptKey('k', 'alice', 'short')).rejects.toMatchObject({ code: 'not-configured' });
  });
});

describe('verifyIdToken', () => {
  it('accepts a valid token and rejects bad ones', async () => {
    const { jwk, sign } = await makeSigner();
    const opts = { projectId: PROJECT, now, keys: [jwk] };
    expect(await verifyIdToken(await sign(claims()), opts)).toBe('alice');
    await expect(verifyIdToken(await sign(claims({ exp: now / 1000 - 1 })), opts)).rejects.toMatchObject({ status: 401 });
    await expect(verifyIdToken(await sign(claims({ aud: 'other' })), opts)).rejects.toMatchObject({ status: 401 });
    await expect(verifyIdToken(await sign(claims({ email_verified: false })), opts)).rejects.toMatchObject({ status: 403 });
    const other = await makeSigner();
    await expect(verifyIdToken(await other.sign(claims()), opts)).rejects.toMatchObject({ status: 401 });
  });
});

describe('handlers', () => {
  const env: ServerEnv = { projectId: PROJECT, secret: SECRET };
  it('report missing configuration', async () => {
    const res = await handleSealKey(new Request('http://x/api/ai-key', { method: 'POST' }), { projectId: undefined, secret: undefined });
    expect(res.status).toBe(503);
  });
  it('require a token', async () => {
    const res = await handlePlan(new Request('http://x/api/ai-plan', { method: 'POST', body: '{}' }), env);
    expect(res.status).toBe(401);
  });
  it('seal a key, then forward a fixed request to the provider', async () => {
    const { jwk, sign } = await makeSigner();
    const token = await sign(claims({ iat: Date.now() / 1000 - 10, exp: Date.now() / 1000 + 3600 }));
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = ((url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url.includes('googleapis')) return Promise.resolve(Response.json({ keys: [jwk] }));
      return Promise.resolve(Response.json({ choices: [{ message: { content: '{}' } }] }));
    }) as typeof fetch;
    const headers = { Authorization: `Bearer ${token}` };
    const sealRes = await handleSealKey(new Request('http://x', { method: 'POST', headers, body: JSON.stringify({ key: 'gsk_abcdefghijk' }) }), env, fetchImpl);
    const { sealed } = (await sealRes.json()) as { sealed: string };
    expect(sealed.startsWith('v1.')).toBe(true);
    const planRes = await handlePlan(
      new Request('http://x', { method: 'POST', headers, body: JSON.stringify({ sealed, description: 'study 1h' }) }),
      env,
      fetchImpl,
    );
    expect(planRes.status).toBe(200);
    const provider = calls.find((c) => c.url.includes('groq'));
    expect((provider?.init?.headers as Record<string, string>).Authorization).toBe('Bearer gsk_abcdefghijk');
    expect(JSON.parse(provider?.init?.body as string)).toMatchObject({ model: 'openai/gpt-oss-120b' });
  });
});

describe('rate limit', () => {
  it('allows 20 requests a minute per user, then answers 429', async () => {
    const { checkRate, resetRateLimit, HttpError } = await import('../../src/server/aiServer');
    resetRateLimit();
    for (let i = 0; i < 20; i++) checkRate('u1', 1000);
    expect(() => { checkRate('u1', 2000); }).toThrow(HttpError);
    expect(() => { checkRate('u2', 2000); }).not.toThrow();
    expect(() => { checkRate('u1', 62_000); }).not.toThrow();
    resetRateLimit();
  });
});
