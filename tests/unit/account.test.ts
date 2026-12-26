import { describe, expect, it } from 'vitest';
import { FIREBASE_PROJECT_ID, firebaseMode } from '../../src/account/config';
import { authErrorKey, checkCredentials, prefersRedirect, shouldFallbackToRedirect } from '../../src/account/errors';
import { GUEST_COPY_OFFERED_KEY, markCopyOffered, wasCopyOffered } from '../../src/account/guestCopy';
import type { KeyValueStore } from '../../src/app/preferences';

const web = {
  VITE_FIREBASE_API_KEY: 'k',
  VITE_FIREBASE_AUTH_DOMAIN: 'sequential-timer-3e8b8.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: FIREBASE_PROJECT_ID,
  VITE_FIREBASE_APP_ID: 'a',
};

describe('firebaseMode', () => {
  it('is off without configuration', () => {
    expect(firebaseMode({})).toEqual({ kind: 'off' });
    expect(firebaseMode({ ...web, VITE_FIREBASE_APP_ID: ' ' })).toEqual({ kind: 'off' });
  });

  it('refuses any other Firebase project', () => {
    expect(firebaseMode({ ...web, VITE_FIREBASE_PROJECT_ID: 'someone-else' })).toEqual({ kind: 'off' });
  });

  it('uses the configured project', () => {
    expect(firebaseMode(web)).toMatchObject({ kind: 'project', options: { projectId: FIREBASE_PROJECT_ID, apiKey: 'k' } });
  });

  it('emulator mode wins and never uses real keys', () => {
    const mode = firebaseMode({ ...web, VITE_FIREBASE_EMULATOR: '1' });
    expect(mode).toMatchObject({ kind: 'emulator', host: '127.0.0.1', authPort: 9099, firestorePort: 8080 });
    expect(mode.kind === 'emulator' && mode.options.apiKey).toBe('emulator-api-key');
  });
});

describe('auth errors and credential checks', () => {
  it('maps known Firebase codes and falls back to generic', () => {
    expect(authErrorKey({ code: 'auth/invalid-credential' })).toBe('invalid-credential');
    expect(authErrorKey({ code: 'auth/email-already-in-use' })).toBe('email-in-use');
    expect(authErrorKey({ code: 'auth/network-request-failed' })).toBe('network');
    expect(authErrorKey({ code: 'auth/something-new' })).toBe('generic');
    expect(authErrorKey(new Error('x'))).toBe('generic');
    expect(authErrorKey(null)).toBe('generic');
  });

  it('checks email shape and password length', () => {
    expect(checkCredentials('a@b.co', '12345678')).toBeNull();
    expect(checkCredentials(' a@b.co ', '12345678')).toBeNull();
    expect(checkCredentials('a@b', '12345678')).toBe('invalid-email');
    expect(checkCredentials('a@b.co', '1234567')).toBe('weak-password');
    expect(checkCredentials('a@b.co', 'x'.repeat(129))).toBe('weak-password');
  });
});

describe('guest copy offer flag', () => {
  function memory(): KeyValueStore & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  }

  it('remembers each account separately', () => {
    const store = memory();
    expect(wasCopyOffered(store, 'u1')).toBe(false);
    markCopyOffered(store, 'u1');
    markCopyOffered(store, 'u1');
    expect(wasCopyOffered(store, 'u1')).toBe(true);
    expect(wasCopyOffered(store, 'u2')).toBe(false);
    expect(JSON.parse(store.data.get(GUEST_COPY_OFFERED_KEY) ?? '[]')).toEqual(['u1']);
  });

  it('survives damaged or blocked storage', () => {
    const store = memory();
    store.data.set(GUEST_COPY_OFFERED_KEY, '{bad');
    expect(wasCopyOffered(store, 'u1')).toBe(false);
    expect(wasCopyOffered(null, 'u1')).toBe(false);
    const failing: KeyValueStore = { getItem: () => null, setItem: () => { throw new Error('blocked'); } };
    expect(() => {
      markCopyOffered(failing, 'u1');
    }).not.toThrow();
  });
});

describe('Google sign-in errors', () => {
  it('maps the Google specific codes', () => {
    expect(authErrorKey({ code: 'auth/account-exists-with-different-credential' })).toBe('account-exists');
    expect(authErrorKey({ code: 'auth/credential-already-in-use' })).toBe('google-in-use');
    expect(authErrorKey({ code: 'auth/operation-not-allowed' })).toBe('google-unavailable');
    expect(authErrorKey({ code: 'auth/unauthorized-domain' })).toBe('google-unavailable');
    expect(authErrorKey({ code: 'auth/popup-closed-by-user' })).toBe('cancelled');
    expect(authErrorKey({ code: 'auth/cancelled-popup-request' })).toBe('cancelled');
  });

  it('falls back to a redirect only when the popup cannot work', () => {
    expect(shouldFallbackToRedirect({ code: 'auth/popup-blocked' })).toBe(true);
    expect(shouldFallbackToRedirect({ code: 'auth/operation-not-supported-in-this-environment' })).toBe(true);
    expect(shouldFallbackToRedirect({ code: 'auth/popup-closed-by-user' })).toBe(false);
    expect(shouldFallbackToRedirect(new Error('x'))).toBe(false);
  });

  it('uses the redirect flow only in an installed app window', () => {
    expect(prefersRedirect(true)).toBe(true);
    expect(prefersRedirect(false)).toBe(false);
  });

  it('maps a redirect that returns without a session to its own message', () => {
    expect(authErrorKey({ code: 'app/no-redirect-session' })).toBe('google-no-session');
  });
});
