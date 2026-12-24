import { describe, expect, it } from 'vitest';
import { focusTimes, formatClock, formatLeft } from '../../src/features/session/focusInfo';
import { defaultFocusInfo, readPreferences, PREFERENCES_KEY } from '../../src/app/preferences';

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);

describe('focusTimes', () => {
  it('ends are now plus time left', () => {
    const t = focusTimes(T0, 25 * 60_000, 90 * 60_000);
    expect(t.activityEndAt).toBe(T0 + 25 * 60_000);
    expect(t.sessionEndAt).toBe(T0 + 90 * 60_000);
  });
  it('moves later during a pause: the clock runs, the time left does not', () => {
    const before = focusTimes(T0, 20 * 60_000, 60 * 60_000);
    const paused = focusTimes(T0 + 5 * 60_000, 20 * 60_000, 60 * 60_000);
    expect(paused.activityEndAt - before.activityEndAt).toBe(5 * 60_000);
    expect(paused.sessionEndAt - before.sessionEndAt).toBe(5 * 60_000);
  });
  it('moves later by the added time', () => {
    const before = focusTimes(T0, 10 * 60_000, 40 * 60_000);
    const added = focusTimes(T0, 15 * 60_000, 45 * 60_000);
    expect(added.activityEndAt - before.activityEndAt).toBe(5 * 60_000);
    expect(added.sessionEndAt - before.sessionEndAt).toBe(5 * 60_000);
  });
  it('never goes before now', () => {
    expect(focusTimes(T0, -5, -5)).toEqual({ activityEndAt: T0, sessionEndAt: T0 });
  });
});

describe('formatting', () => {
  it('follows the locale hour style', () => {
    const at = new Date(2026, 0, 1, 16, 20).getTime();
    expect(formatClock(at, 'en', 'en-GB')).toBe('16:20');
    expect(formatClock(at, 'en', 'en-US')).toMatch(/^0?4:20\s?PM$/i);
  });
  it('formats time left', () => {
    expect(formatLeft(45 * 60_000)).toBe('45 min');
    expect(formatLeft(65 * 60_000)).toBe('1 h 05 min');
  });
});

describe('preferences', () => {
  it('old stored preferences get the default Focus details', () => {
    const store = { getItem: () => JSON.stringify({ language: 'it', sound: false, notifications: true }), setItem: () => undefined };
    const p = readPreferences(store);
    expect(PREFERENCES_KEY).toBeTruthy();
    expect(p.language).toBe('it');
    expect(p.focusInfo).toEqual(defaultFocusInfo);
  });
});
