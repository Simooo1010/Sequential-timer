/**
 * Server side of AI planning (Vercel Functions in /api). No extra dependencies:
 * Web Crypto only.
 *
 * - Firebase ID tokens are verified (RS256, issuer, audience, expiry, verified
 *   email) against Google's public keys.
 * - The user's provider key is encrypted with AES-256-GCM under the server
 *   secret AI_KEY_SECRET, bound to the user's uid (additional data). The
 *   browser stores only the ciphertext in the user's own Firestore document.
 *   A ciphertext copied to another account cannot be decrypted.
 * - Plain keys never go to logs or responses.
 */

import {
  buildProviderRequest,
  classifyStatus,
  extractContent,
  isValidModel,
  packConfig,
  providerInfo,
  unpackConfig,
  type ProviderId,
} from '../features/ai/aiRequest.js';

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64url(b: Uint8Array): string {
  let bin = '';
  for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface Jwk extends JsonWebKey {
  kid?: string;
}
let jwksCache: { keys: Jwk[]; until: number } | null = null;

async function getJwks(fetchImpl: typeof fetch, now: number): Promise<Jwk[]> {
  if (jwksCache && jwksCache.until > now) return jwksCache.keys;
  const res = await fetchImpl(JWKS_URL);
  if (!res.ok) throw new HttpError(503, 'auth-unavailable');
  const body = (await res.json()) as { keys: Jwk[] };
  jwksCache = { keys: body.keys, until: now + 60 * 60 * 1000 };
  return body.keys;
}

export interface TokenOptions {
  projectId: string;
  fetchImpl?: typeof fetch;
  now?: number;
  /** For tests only. */
  keys?: Jwk[];
}

/** Returns the uid of a valid Firebase ID token with a verified email. */
export async function verifyIdToken(token: string, opts: TokenOptions): Promise<string> {
  const now = opts.now ?? Date.now();
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'auth');
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(dec.decode(b64urlToBytes(h))) as typeof header;
    payload = JSON.parse(dec.decode(b64urlToBytes(p))) as typeof payload;
  } catch {
    throw new HttpError(401, 'auth');
  }
  if (header.alg !== 'RS256' || !header.kid) throw new HttpError(401, 'auth');
  const keys = opts.keys ?? (await getJwks(opts.fetchImpl ?? fetch, now));
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'auth');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e } as JsonWebKey, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [
    'verify',
  ]);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), enc.encode(`${h}.${p}`));
  const sec = Math.floor(now / 1000);
  if (
    !ok ||
    payload.iss !== `https://securetoken.google.com/${opts.projectId}` ||
    payload.aud !== opts.projectId ||
    typeof payload.exp !== 'number' ||
    payload.exp <= sec ||
    typeof payload.iat !== 'number' ||
    payload.iat > sec + 60 ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0
  ) {
    throw new HttpError(401, 'auth');
  }
  if (payload.email_verified !== true) throw new HttpError(403, 'unverified');
  return payload.sub;
}

async function aesKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new HttpError(503, 'not-configured');
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Format: v1.<iv>.<ciphertext>, base64url. */
export async function encryptKey(plain: string, uid: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(uid) }, await aesKey(secret), enc.encode(plain));
  return `v1.${bytesToB64url(iv)}.${bytesToB64url(new Uint8Array(ct))}`;
}

export async function decryptKey(sealed: string, uid: string, secret: string): Promise<string> {
  const [v, iv, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !ct) throw new HttpError(400, 'bad-key');
  try {
    const pt = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: b64urlToBytes(iv),
        additionalData: enc.encode(uid),
      },
      await aesKey(secret),
      b64urlToBytes(ct),
    );
    return dec.decode(pt);
  } catch {
    throw new HttpError(400, 'bad-key');
  }
}

export interface ServerEnv {
  projectId: string | undefined;
  secret: string | undefined;
}

export function readEnv(env: Record<string, string | undefined>): ServerEnv {
  return {
    projectId: env.FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID,
    secret: env.AI_KEY_SECRET,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Best-effort limit per user and per server instance: 20 requests a minute.
 * It stops a loop or script from hammering the functions. It is not a global
 * limit, because instances do not share memory.
 */
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const hits = new Map<string, number[]>();

export function checkRate(uid: string, now: number = Date.now()): void {
  const recent = (hits.get(uid) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) throw new HttpError(429, 'rate');
  recent.push(now);
  hits.set(uid, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
  }
}

export function resetRateLimit(): void {
  hits.clear();
}

async function authed(request: Request, env: ServerEnv, fetchImpl: typeof fetch): Promise<{ uid: string; secret: string; body: Record<string, unknown> }> {
  if (!env.projectId || !env.secret) throw new HttpError(503, 'not-configured');
  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'auth');
  const uid = await verifyIdToken(auth.slice(7), {
    projectId: env.projectId,
    fetchImpl,
  });
  checkRate(uid);
  const text = await request.text();
  if (text.length > 10_000) throw new HttpError(413, 'too-large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad-request');
  }
  if (typeof body !== 'object' || body === null) throw new HttpError(400, 'bad-request');
  return { uid, secret: env.secret, body: body as Record<string, unknown> };
}

function fail(e: unknown): Response {
  if (e instanceof HttpError) return json(e.status, { error: e.code });
  return json(500, { error: 'server' });
}

/** POST /api/ai-key  { key, provider?, model? } -> { sealed }. No provider means Groq, as before. */
export async function handleSealKey(request: Request, env: ServerEnv, fetchImpl: typeof fetch = fetch): Promise<Response> {
  try {
    const { uid, secret, body } = await authed(request, env, fetchImpl);
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (key.length < 10 || key.length > 300 || /\s/.test(key)) throw new HttpError(400, 'bad-key');
    const info = providerInfo(typeof body.provider === 'string' ? body.provider : 'groq');
    if (!info) throw new HttpError(400, 'bad-provider');
    const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : info.defaultModel;
    if (!isValidModel(model)) throw new HttpError(400, 'bad-model');
    return json(200, {
      sealed: await encryptKey(packConfig({ provider: info.id, model, key }), uid, secret),
      provider: info.id,
      model,
    });
  } catch (e) {
    return fail(e);
  }
}

/**
 * POST /api/ai-plan  { sealed, description } -> { content, provider, model }.
 * The server picks the endpoint from a fixed list by the provider inside the
 * sealed key. The key goes only to that provider. Nothing here is logged.
 */
export async function handlePlan(request: Request, env: ServerEnv, fetchImpl: typeof fetch = fetch): Promise<Response> {
  try {
    const { uid, secret, body } = await authed(request, env, fetchImpl);
    if (typeof body.sealed !== 'string' || typeof body.description !== 'string' || body.description.trim().length === 0 || body.description.length > 2000)
      throw new HttpError(400, 'bad-request');
    const cfg = unpackConfig(await decryptKey(body.sealed, uid, secret));
    if (!cfg) throw new HttpError(400, 'bad-key');
    const provider: ProviderId = cfg.provider;
    const req = buildProviderRequest(provider, cfg.model, cfg.key, body.description.trim(), false);
    let res: Response;
    try {
      res = await fetchImpl(req.url, {
        method: 'POST',
        headers: req.headers,
        body: req.body,
      });
    } catch {
      throw new HttpError(502, 'network');
    }
    if (!res.ok) {
      let kind = classifyStatus(res.status);
      if (res.status === 400 && /model/i.test(await res.text().catch(() => ''))) kind = 'model';
      if (kind === 'auth') throw new HttpError(401, 'provider-auth');
      if (kind === 'credit') throw new HttpError(402, 'provider-credit');
      if (kind === 'model') throw new HttpError(422, 'provider-model');
      if (kind === 'rate') throw new HttpError(429, 'rate');
      throw new HttpError(502, 'network');
    }
    const content = extractContent(provider, await res.json().catch(() => null));
    if (content === null) throw new HttpError(502, 'invalid');
    return json(200, { content, provider, model: cfg.model });
  } catch (e) {
    return fail(e);
  }
}
