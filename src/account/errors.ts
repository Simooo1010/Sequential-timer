/** Map Firebase Auth error codes to message keys (`ui.account.error.*`). Unknown codes give `generic`. */
export type AuthErrorKey =
  | 'invalid-credential'
  | 'email-in-use'
  | 'weak-password'
  | 'invalid-email'
  | 'too-many-requests'
  | 'network'
  | 'requires-recent-login'
  | 'account-exists'
  | 'google-in-use'
  | 'google-unavailable'
  | 'google-no-session'
  | 'cancelled'
  | 'generic';

const CODES: Record<string, AuthErrorKey> = {
  'auth/invalid-credential': 'invalid-credential',
  'auth/invalid-login-credentials': 'invalid-credential',
  'auth/wrong-password': 'invalid-credential',
  'auth/user-not-found': 'invalid-credential',
  'auth/email-already-in-use': 'email-in-use',
  'auth/weak-password': 'weak-password',
  'auth/password-does-not-meet-requirements': 'weak-password',
  'auth/invalid-email': 'invalid-email',
  'auth/missing-email': 'invalid-email',
  'auth/too-many-requests': 'too-many-requests',
  'auth/network-request-failed': 'network',
  'auth/requires-recent-login': 'requires-recent-login',
  'auth/account-exists-with-different-credential': 'account-exists',
  'auth/credential-already-in-use': 'google-in-use',
  'auth/email-already-in-use-by-other-provider': 'google-in-use',
  'auth/operation-not-allowed': 'google-unavailable',
  'auth/unauthorized-domain': 'google-unavailable',
  'auth/popup-closed-by-user': 'cancelled',
  'auth/cancelled-popup-request': 'cancelled',
  'auth/user-cancelled': 'cancelled',
  'app/no-redirect-session': 'google-no-session',
};

/** Popup problems where a full-page redirect can still work. */
const REDIRECT_FALLBACK = new Set(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']);

export function shouldFallbackToRedirect(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' && REDIRECT_FALLBACK.has(code);
}

/**
 * Use a full-page redirect only in an installed app window, where popups cannot open.
 * In a normal browser tab use a popup: Safari and other browsers that split storage between
 * sites lose the result of a redirect, so the person comes back signed out.
 */
export function prefersRedirect(standalone: boolean): boolean {
  return standalone;
}

export function authErrorKey(error: unknown): AuthErrorKey {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? (CODES[code] ?? 'generic') : 'generic';
}

/** Client-side checks before a request. Firebase applies its own password policy as well. */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export function checkCredentials(email: string, password: string): AuthErrorKey | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'invalid-email';
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) return 'weak-password';
  return null;
}
