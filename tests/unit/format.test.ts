import { describe, expect, it } from 'vitest';
import { formatDateTime, formatElapsed, formatFocusTotal, formatPlanned, formatShortDate } from '../../src/features/format';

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
    expect(formatDateTime(ms, 'en')).toBe('8 Nov, 10:00');
    expect(formatDateTime(ms, 'it')).toBe('8 nov, 10:00');
  });
});
