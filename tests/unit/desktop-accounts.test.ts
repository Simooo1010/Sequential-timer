import { describe, expect, it } from 'vitest';
import { appFirebaseMode, DESKTOP_FIREBASE_OPTIONS, FIREBASE_PROJECT_ID } from '../../src/account/config';
import { newState, parseBrowserAnswer } from '../../src/account/desktopGoogle';
import { desktopCallbackUrl, validDesktopRequest } from '../../src/screens/DesktopSignIn';
import { classifyUpdateError, noticeVisible, parseSnooze, SNOOZE_MS } from '../../src/platform/updateRules';

describe('desktop Firebase config', () => {
  it('uses the built-in public config in the Windows app when the build has none', () => {
    const mode = appFirebaseMode({}, 'tauri');
    expect(mode).toEqual({ kind: 'project', options: DESKTOP_FIREBASE_OPTIONS });
    expect(DESKTOP_FIREBASE_OPTIONS.projectId).toBe(FIREBASE_PROJECT_ID);
  });
  it('keeps accounts off on the web when the build has no config', () => {
    expect(appFirebaseMode({}, 'web').kind).toBe('off');
  });
  it('prefers the build config and the emulator over the built-in one', () => {
    expect(appFirebaseMode({ VITE_FIREBASE_EMULATOR: '1' }, 'tauri').kind).toBe('emulator');
  });
});

describe('browser sign-in answer', () => {
  it('returns the Google token when the state matches', () => {
    expect(parseBrowserAnswer('state=abc&id_token=tok', 'abc')).toBe('tok');
  });
  it('rejects another state, an error answer and a missing token', () => {
    expect(() => parseBrowserAnswer('state=zzz&id_token=tok', 'abc')).toThrow();
    expect(() => parseBrowserAnswer('state=abc&error=auth%2Fpopup-closed-by-user', 'abc')).toThrow();
    expect(() => parseBrowserAnswer('state=abc', 'abc')).toThrow();
  });
  it('makes a fresh state that the Windows side accepts', () => {
    const a = newState();
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(newState()).not.toBe(a);
  });
});

describe('web sign-in page for the Windows app', () => {
  const state = 'a'.repeat(32);
  it('accepts a normal port and state only', () => {
    expect(validDesktopRequest('51234', state)).toEqual({ port: 51234, state });
    expect(validDesktopRequest('80', state)).toBeNull();
    expect(validDesktopRequest('70000', state)).toBeNull();
    expect(validDesktopRequest('51234', 'short')).toBeNull();
    expect(validDesktopRequest('51234', 'x&y=1'.padEnd(30, 'a'))).toBeNull();
    expect(validDesktopRequest(null, state)).toBeNull();
  });
  it('sends the answer only to the loopback address', () => {
    const url = desktopCallbackUrl(51234, { state, id_token: 'a b&c' });
    expect(url.startsWith('http://127.0.0.1:51234/cb?')).toBe(true);
    expect(new URL(url).searchParams.get('id_token')).toBe('a b&c');
  });
});

describe('update notice rules', () => {
  it('hides the notice for one day after "Later", only for that version', () => {
    const now = 1_000_000;
    const snooze = { version: '0.2.0', until: now + SNOOZE_MS };
    expect(noticeVisible('0.2.0', snooze, now + 1)).toBe(false);
    expect(noticeVisible('0.2.0', snooze, now + SNOOZE_MS + 1)).toBe(true);
    expect(noticeVisible('0.3.0', snooze, now + 1)).toBe(true);
    expect(noticeVisible('0.2.0', null, now)).toBe(true);
  });
  it('reads the saved pause safely', () => {
    expect(parseSnooze(null)).toBeNull();
    expect(parseSnooze('not json')).toBeNull();
    expect(parseSnooze('{"version":1}')).toBeNull();
    expect(parseSnooze('{"version":"0.2.0","until":5}')).toEqual({ version: '0.2.0', until: 5 });
  });
});

describe('update error text', () => {
  it('does not blame the connection when the server answered without an update file', () => {
    expect(classifyUpdateError(new Error('Could not fetch a valid release JSON from the remote'))).toBe('unavailable');
    expect(classifyUpdateError('request failed with status code 404')).toBe('unavailable');
  });
  it('blames the connection for network failures', () => {
    expect(classifyUpdateError(new Error('error sending request for url (https://github.com/...)'))).toBe('connection');
    expect(classifyUpdateError('timed out')).toBe('connection');
  });
});
