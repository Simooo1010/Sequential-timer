/**
 * TV sign-in confirmed on the phone. The TV shows a one-time code (as text and QR) and keeps a
 * private key in memory. The phone signs in, gets a sign-in token from /api/tv-token and writes it,
 * encrypted for that key, into the pairing document. Only the TV can open it.
 */

/** No 0/O or 1/I. 32 symbols, 8 characters: about 10^12 codes. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 8;
/** Same limit as in firestore.rules. */
export const PAIRING_TTL_MS = 5 * 60 * 1000;

export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => ALPHABET.charAt(b % ALPHABET.length)).join('');
}

/** Accepts what a person types (lower case, spaces, dashes). Null when it cannot be a code. */
export function parseCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && new RegExp(`^[${ALPHABET}]+$`).test(code) ? code : null;
}

export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function toB64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

function sharedKey(own: CryptoKey, other: CryptoKey, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return crypto.subtle.deriveKey({ name: 'ECDH', public: other }, own, { name: 'AES-GCM', length: 256 }, false, [use]);
}

const importPublic = (text: string) => crypto.subtle.importKey('raw', fromB64url(text), ECDH, false, []);
const exportPublic = async (key: CryptoKey) => toB64url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));

export interface TvKeys {
  publicKey: string;
  privateKey: CryptoKey;
}

export async function newTvKeys(): Promise<TvKeys> {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveKey']);
  return { publicKey: await exportPublic(pair.publicKey), privateKey: pair.privateKey };
}

/** Encrypt the sign-in token for the TV. The code is bound to the ciphertext. */
export async function seal(token: string, tvPublicKey: string, code: string): Promise<string> {
  const pair = await crypto.subtle.generateKey(ECDH, false, ['deriveKey']);
  const key = await sharedKey(pair.privateKey, await importPublic(tvPublicKey), 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(token);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(code) }, key, data);
  return `v1.${await exportPublic(pair.publicKey)}.${toB64url(iv)}.${toB64url(new Uint8Array(sealed))}`;
}

export async function open(box: string, keys: TvKeys, code: string): Promise<string> {
  const [version, phoneKey, iv, data] = box.split('.');
  if (version !== 'v1' || !phoneKey || !iv || !data) throw new Error('bad-box');
  const key = await sharedKey(keys.privateKey, await importPublic(phoneKey), 'decrypt');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64url(iv), additionalData: new TextEncoder().encode(code) },
    key,
    fromB64url(data),
  );
  return new TextDecoder().decode(plain);
}
