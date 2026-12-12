import { describe, expect, it } from 'vitest';
import {
  PREFERENCES_KEY,
  defaultPreferences,
  readPreferences,
  writePreferences,
  type KeyValueStore,
} from '../../src/app/preferences';
import { resolveLanguage } from '../../src/app/PreferencesContext';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const throwingStore: KeyValueStore = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('device preferences', () => {
  it('defaults to device language with sound and notifications on', () => {
    expect(readPreferences(memoryStore())).toEqual(defaultPreferences);
    expect(readPreferences(null)).toEqual(defaultPreferences);
  });

  it('round-trips a saved value', () => {
    const store = memoryStore();
    expect(writePreferences(store, { language: 'it', sound: false, notifications: true, focusInfo: defaultPreferences.focusInfo })).toBe(true);
    expect(readPreferences(store)).toEqual({ language: 'it', sound: false, notifications: true, focusInfo: defaultPreferences.focusInfo });
  });

  it('falls back to defaults for damaged or invalid stored values', () => {
    expect(readPreferences(memoryStore({ [PREFERENCES_KEY]: '{not json' }))).toEqual(defaultPreferences);
    expect(readPreferences(memoryStore({ [PREFERENCES_KEY]: JSON.stringify({ language: 'fr', sound: true, notifications: true }) }))).toEqual(
      defaultPreferences,
    );
  });

  it('reports a failed save and never throws when storage is blocked', () => {
    expect(readPreferences(throwingStore)).toEqual(defaultPreferences);
    expect(writePreferences(throwingStore, defaultPreferences)).toBe(false);
    expect(writePreferences(null, defaultPreferences)).toBe(false);
  });

  it('uses the manual language override, else the device language', () => {
    expect(resolveLanguage({ ...defaultPreferences, language: 'device' }, 'it')).toBe('it');
    expect(resolveLanguage({ ...defaultPreferences, language: 'en' }, 'it')).toBe('en');
    expect(resolveLanguage({ ...defaultPreferences, language: 'it' }, 'en')).toBe('it');
  });
});
