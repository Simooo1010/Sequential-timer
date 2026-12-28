/**
 * /api/tv-token: turns a fresh Firebase ID token into a custom token for the same account, so the
 * phone can sign the TV in. The signing key is a service account with no roles, held in Vercel
 * environment variables, never in the repository.
 */
import { checkRate, HttpError, verifyIdToken } from './aiServer.js';

const AUDIENCE = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
/** The person must have signed in (or confirmed the password or Google) this recently. */
export const MAX_AUTH_AGE_S = 10 * 60;

export interface TvEnv {
  projectId: string | undefined;
  signerEmail: string | undefined;
  signerKey: string | undefined;
}

export function readTvEnv(env: Record<string, string | undefined>): TvEnv {
  return {
    projectId: env.FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID,
    signerEmail: env.FIREBASE_SIGNER_EMAIL,
    signerKey: env.FIREBASE_SIGNER_KEY,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const enc = new TextEncoder();
function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodePart(token: string): { auth_time?: unknown } {
  const part = (token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(part)) as { auth_time?: unknown };
}

/** `pem` is the PKCS#8 private key; literal "\n" from a pasted JSON value is accepted. */
export async function signCustomToken(uid: string, email: string, pem: string, now: number = Date.now()): Promise<string> {
  const body = pem.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s|"/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(body), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const iat = Math.floor(now / 1000);
  const part = (o: object) => b64url(enc.encode(JSON.stringify(o)));
  const head = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: email, sub: email, aud: AUDIENCE, iat, exp: iat + 600, uid })}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head));
  return `${head}.${b64url(new Uint8Array(signature))}`;
}

const configured = (env: TvEnv): env is { projectId: string; signerEmail: string; signerKey: string } =>
  Boolean(env.projectId && env.signerEmail && env.signerKey);

/** GET: the TV asks whether sign-in by phone is set up. */
export function handleTvStatus(env: TvEnv): Response {
  return json(200, { ready: configured(env) });
}

/** POST with `Authorization: Bearer <ID token>` -> { token }. */
export async function handleTvToken(
  request: Request,
  env: TvEnv,
  verify: typeof verifyIdToken = verifyIdToken,
  now: number = Date.now(),
): Promise<Response> {
  try {
    if (!configured(env)) throw new HttpError(503, 'not-configured');
    const auth = request.headers.get('authorization') ?? '';
    if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'auth');
    const idToken = auth.slice(7);
    const uid = await verify(idToken, { projectId: env.projectId, now });
    checkRate(uid, now);
    const authTime = decodePart(idToken).auth_time;
    if (typeof authTime !== 'number' || now / 1000 - authTime > MAX_AUTH_AGE_S) throw new HttpError(403, 'stale-login');
    return json(200, { token: await signCustomToken(uid, env.signerEmail, env.signerKey, now) });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code });
    return json(500, { error: 'server' });
  }
}
