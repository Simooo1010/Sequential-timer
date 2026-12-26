import { describe, expect, it } from 'vitest';
import { formatClock, formatDateTime, formatElapsed, formatFocusTotal, formatPlanned, formatShortDate } from '../../src/features/format';

describe('display formats', () => {
  it('focus totals in minutes, then hours with two-digit minutes, rounded down', () => {
    expect(formatFocusTotal(0)).toBe('0 min');
    expect(formatFocusTotal(59_999)).toBe('0 min');
    expect(formatFocusTotal(45 * 60_000)).toBe('45 min');
    expect(formatFocusTotal(125 * 60_000)).toBe('2 h 05 min');
    expect(formatFocusTotal(-5)).toBe('0 min');
  });

  it('planned durations in lists', () => {
    expect(formatPlanned(45)).toBe('45 s');
    expect(formatPlanned(240)).toBe('4 min');
    expect(formatPlanned(90)).toBe('1 min 30 s');
    expect(formatPlanned(3600)).toBe('1 h');
    expect(formatPlanned(86_400)).toBe('24 h');
    expect(formatPlanned(3_725)).toBe('1 h 2 min 5 s');
  });

  it('elapsed time as m:ss, over one hour as h:mm:ss', () => {
    expect(formatElapsed(232_000)).toBe('3:52');
    expect(formatElapsed(999)).toBe('0:00');
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
  });

  it('local short dates in English and Italian', () => {
    const ms = new Date(2026, 10, 8, 10, 0).getTime();
    expect(formatShortDate(ms, 'en')).toBe('8 Nov');
    expect(formatShortDate(ms, 'it')).toBe('8 nov');
    expect(formatDateTime(ms, 'en', 'en-GB')).toBe('8 Nov, 10:00');
    expect(formatDateTime(ms, 'it', 'it-IT')).toBe('8 nov, 10:00');
  });
});

describe('clock times follow the device', () => {
  const at = new Date(2026, 0, 1, 15, 34).getTime();
  const morning = new Date(2026, 0, 1, 9, 5).getTime();
  it('24 hour devices', () => {
    expect(formatClock(at, 'en', 'en-GB')).toBe('15:34');
    expect(formatClock(morning, 'it', 'it-IT')).toBe('09:05');
  });
  it('12 hour devices, no leading zero', () => {
    expect(formatClock(at, 'en', 'en-US')).toMatch(/^3:34\s?PM$/);
    expect(formatClock(morning, 'en', 'en-US')).toMatch(/^9:05\s?AM$/);
  });
  it('date and time uses the same style', () => {
    expect(formatDateTime(at, 'en', 'en-US')).toMatch(/, 3:34\s?PM$/);
  });
});
