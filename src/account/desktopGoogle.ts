import { invoke } from '@tauri-apps/api/core';

/** Where the Windows app asks the system browser to sign in (the web app's own page). */
export function newState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Read the answer of the browser sign-in: the query string that the web page sent to the
 * one-time loopback address. Returns the Google ID token, or throws an error with a Firebase-style code.
 */
export function parseBrowserAnswer(query: string, state: string): string {
  const params = new URLSearchParams(query);
  if (params.get('state') !== state) throw Object.assign(new Error('State does not match'), { code: 'app/bad-state' });
  const error = params.get('error');
  if (error) throw Object.assign(new Error(error), { code: error });
  const token = params.get('id_token');
  if (!token) throw Object.assign(new Error('No token'), { code: 'app/bad-state' });
  return token;
}

/** Open the system browser, let the person sign in with Google there, and return the Google ID token. */
export async function googleIdTokenFromBrowser(): Promise<string> {
  const state = newState();
  let query: string;
  try {
    query = await invoke<string>('browser_sign_in', { state });
  } catch (error) {
    const timedOut = error === 'timeout';
    throw Object.assign(new Error(String(error)), { code: timedOut ? 'auth/user-cancelled' : 'app/browser-failed' });
  }
  return parseBrowserAnswer(query, state);
}
