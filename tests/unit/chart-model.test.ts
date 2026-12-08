import { describe, expect, it } from 'vitest';
import { advance, endEarly, startSession } from '../../src/engine/session';
import { barRatios, chartBars, focusMinutes, hourTicks, tapeRows } from '../../src/features/dashboard/chartModel';
import type { PlanSnapshot, Session } from '../../src/domain/schema';
import { plan } from './support/fixtures';
import { FakeClock, MIN, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

/** A finished automatic session that starts at `at` with work/break durations in seconds. */
function finishedSession(at: number, durations: number[], kinds?: ('work' | 'break')[]): Session {
  const clock = new FakeClock(at);
  const p: PlanSnapshot = plan(durations, 'automatic', kinds);
  const s = must(startSession(p, opts, clock.ctx));
  const total = durations.reduce((a, b) => a + b, 0) * 1000;
  return advance(s, clock.tick(total).ctx);
}

// Wednesday 11 November 2026, 15:00 local time.
const now = new Date(2026, 10, 11, 15, 0).getTime();
const at = (y: number, m: number, d: number, h = 10) => new Date(y, m, d, h).getTime();

describe('dashboard chart model', () => {
  it('daily view: 7 local days, today last, focus only (breaks excluded)', () => {
    const sessions = [
      finishedSession(at(2026, 10, 11), [600, 300], ['work', 'break']), // today: 10 min focus
      finishedSession(at(2026, 10, 9), [1200]), // Monday: 20 min
      finishedSession(at(2026, 10, 4), [900]), // 7 days ago: outside the window
    ];
    const bars = chartBars(sessions, 'day', now);
    expect(bars.map((b) => b.key)).toEqual([
      '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11',
    ]);
    expect(bars.map((b) => focusMinutes(b.focusMs))).toEqual([0, 0, 0, 0, 20, 0, 10]);
    expect(bars.map((b) => b.current)).toEqual([false, false, false, false, false, false, true]);
  });

  it('weekly view: 6 weeks starting on Monday, this week last', () => {
    const sessions = [
      finishedSession(at(2026, 10, 9), [600]), // this week (Mon 9 Nov)
      finishedSession(at(2026, 10, 8), [1800]), // Sunday 8 Nov: previous week
    ];
    const bars = chartBars(sessions, 'week', now);
    expect(bars).toHaveLength(6);
    expect(bars.at(-1)?.key).toBe('2026-11-09');
    expect(bars.at(-2)?.key).toBe('2026-11-02');
    expect(bars[0]?.key).toBe('2026-10-05');
    expect(focusMinutes(bars.at(-1)?.focusMs ?? -1)).toBe(10);
    expect(focusMinutes(bars.at(-2)?.focusMs ?? -1)).toBe(30);
  });

  it('counts finished sessions only (ended early included, active excluded)', () => {
    const clock = new FakeClock(at(2026, 10, 11));
    const active = advance(must(startSession(plan([600, 600], 'automatic'), opts, clock.ctx)), clock.tick(5 * MIN).ctx);
    const ended = must(endEarly(active, clock.ctx));
    expect(chartBars([active], 'day', now).at(-1)?.focusMs).toBe(0);
    expect(chartBars([ended], 'day', now).at(-1)?.focusMs).toBe(5 * MIN);
  });

  it('bar ratios scale to the tallest bar; no data gives all zeros', () => {
    const bars = chartBars([finishedSession(at(2026, 10, 10), [600]), finishedSession(at(2026, 10, 11), [1200])], 'day', now);
    expect(barRatios(bars).slice(-2)).toEqual([0.5, 1]);
    expect(barRatios(chartBars([], 'day', now))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('minutes round down so a value is never overstated', () => {
    expect(focusMinutes(59_999)).toBe(0);
    expect(focusMinutes(60_000)).toBe(1);
  });
});

describe('week as tapes', () => {
  it('draws each finished focus visit as a piece, breaks excluded; pieces add up to the bar value', () => {
    const sessions = [
      finishedSession(at(2026, 10, 11, 9), [600, 300, 900], ['work', 'break', 'work']),
      finishedSession(at(2026, 10, 11, 14), [1200]),
      finishedSession(at(2026, 10, 9), [300]),
    ];
    const bars = chartBars(sessions, 'day', now);
    const rows = tapeRows(sessions, bars, 'day');
    expect(rows.map((r) => r.map((p) => p.ms / MIN))).toEqual([[], [], [], [], [5], [], [10, 15, 20]]);
    rows.forEach((r, i) => {
      expect(r.reduce((sum, p) => sum + p.ms, 0)).toBe(bars[i]?.focusMs);
    });
  });
  it('hour ticks cover the longest row with at most 9 labels', () => {
    expect(hourTicks(0)).toEqual([]);
    expect(hourTicks(90 * MIN)).toEqual([0, 1, 2]);
    expect(hourTicks(20 * 60 * MIN).length).toBeLessThanOrEqual(9);
    // The last tick is the row scale: it must reach the longest row, so no row passes 100%.
    for (const h of [1, 7, 8, 9, 13, 20, 41]) expect(hourTicks(h * 60 * MIN).at(-1)).toBeGreaterThanOrEqual(h);
  });
});
