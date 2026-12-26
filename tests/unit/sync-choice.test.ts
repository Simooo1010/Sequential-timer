import { describe, expect, it } from 'vitest';
import { CHOICE_KEY, LEGACY_KEY, hasStoredChoice, isSyncOn, readSyncChoice, writeSyncChoice } from '../../src/sync/syncChoice';

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('sync choice', () => {
  it('is on by default when nobody chose on this device', () => {
    const s = memory();
    expect(readSyncChoice(s, 'u1')).toBe('auto');
    expect(isSyncOn('auto')).toBe(true);
    expect(hasStoredChoice(s, 'u1')).toBe(false);
  });

  it('keeps accounts that had sync on, and keeps off anyone not in an existing list', () => {
    const s = memory({ [LEGACY_KEY]: JSON.stringify(['u1']) });
    expect(readSyncChoice(s, 'u1')).toBe('on');
    expect(readSyncChoice(s, 'u2')).toBe('off'); // may have switched it off: never upload against their will
  });

  it('an empty old list means someone switched sync off here', () => {
    expect(readSyncChoice(memory({ [LEGACY_KEY]: '[]' }), 'u1')).toBe('off');
  });

  it('an unreadable old value counts as a past choice', () => {
    expect(readSyncChoice(memory({ [LEGACY_KEY]: '{oops' }), 'u1')).toBe('off');
  });

  it('a stored choice wins and a switch-off stays off', () => {
    const s = memory();
    writeSyncChoice(s, 'u1', 'off');
    expect(readSyncChoice(s, 'u1')).toBe('off');
    expect(readSyncChoice(s, 'u2')).toBe('auto');
    writeSyncChoice(s, 'u1', 'on');
    expect(readSyncChoice(s, 'u1')).toBe('on');
  });

  it('ignores a damaged choice map, and stays off without storage', () => {
    expect(readSyncChoice(memory({ [CHOICE_KEY]: '[1]' }), 'u1')).toBe('auto');
    expect(readSyncChoice(null, 'u1')).toBe('off');
  });
});
