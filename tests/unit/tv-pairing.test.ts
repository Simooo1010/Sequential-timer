import { describe, expect, it } from 'vitest';
import { formatCode, newCode, newTvKeys, open, parseCode, seal } from '../../src/tvpair/pairing';
import { handleTvStatus, handleTvToken, MAX_AUTH_AGE_S } from '../../src/server/tvToken';
import { resetRateLimit } from '../../src/server/aiServer';

describe('TV pairing', () => {
  it('makes codes that survive typing', () => {
    const code = newCode();
    expect(parseCode(` ${formatCode(code).toLowerCase()} `)).toBe(code);
    expect(parseCode('ABCD-0000')).toBeNull();
    expect(parseCode('ABC')).toBeNull();
  });

  it('only the TV that made the key opens the box, and only for its code', async () => {
    const keys = await newTvKeys();
    const box = await seal('secret-token', keys.publicKey, 'ABCD2345');
    expect(box).not.toContain('secret-token');
    await expect(open(box, keys, 'ABCD2345')).resolves.toBe('secret-token');
    await expect(open(box, keys, 'ABCD2346')).rejects.toThrow();
    await expect(open(box, await newTvKeys(), 'ABCD2345')).rejects.toThrow();
  });
});

describe('/api/tv-token', () => {
  const now = 1_800_000_000_000;
  const idToken = (authTime: number) => `h.${btoa(JSON.stringify({ auth_time: authTime }))}.s`;
  const post = (token: string) => new Request('https://x/api/tv-token', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const verify = () => Promise.resolve('alice');

  async function signer() {
    const pair = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    const pem = `-----BEGIN PRIVATE KEY-----\\n${btoa(String.fromCharCode(...pkcs8))}\\n-----END PRIVATE KEY-----\\n`;
    return { pair, env: { projectId: 'p', signerEmail: 'tv@p.iam.gserviceaccount.com', signerKey: pem } };
  }

  it('is off without the key', async () => {
    const env = { projectId: 'p', signerEmail: undefined, signerKey: undefined };
    await expect(handleTvStatus(env).json()).resolves.toEqual({ ready: false });
    expect((await handleTvToken(post('a.b.c'), env)).status).toBe(503);
  });

  it('signs a custom token for the same uid after a recent sign-in only', async () => {
    resetRateLimit();
    const { pair, env } = await signer();
    const stale = await handleTvToken(post(idToken(now / 1000 - MAX_AUTH_AGE_S - 1)), env, verify, now);
    await expect(stale.json()).resolves.toEqual({ error: 'stale-login' });
    const res = await handleTvToken(post(idToken(now / 1000 - 30)), env, verify, now);
    const { token } = (await res.json()) as { token: string };
    const [h, p, s] = token.split('.') as [string, string, string];
    const bytes = (x: string) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, bytes(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
    expect(JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')))).toMatchObject({ uid: 'alice', iss: env.signerEmail, sub: env.signerEmail });
  });

  it('refuses a request without a valid Firebase token', async () => {
    const { env } = await signer();
    expect((await handleTvToken(post('nonsense'), env)).status).toBe(401);
  });
});
