import { describe, expect, it } from 'vitest';
import { advance, endEarly, pause, resume, skip, startSession } from '../../src/engine/session';
import {
  completedActivityCount,
  dashboardTotals,
  focusByPeriod,
  isCompletedSession,
  localDateKey,
  localWeekKey,
  sessionBreakMs,
  sessionFocusMs,
  skippedActivityCount,
  workActivityCount,
} from '../../src/engine/stats';
import type { PlanSnapshot, Session } from '../../src/domain/schema';
import { plan } from './support/fixtures';
import { FakeClock, MIN, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };
const start = (p: PlanSnapshot, clock: FakeClock): Session => must(startSession(p, opts, clock.ctx));

describe('dashboard math', () => {
  it('focus time is actual unpaused work time; breaks and pauses are excluded', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30, 60], 'automatic', ['work', 'break', 'work']), clock);
    s = must(pause(s, clock.tick(20 * S).ctx));
    s = must(resume(s, clock.tick(10 * MIN).ctx));
    s = advance(s, clock.tick(40 * S + 30 * S + 15 * S).ctx); // work 1 done, break done, 15 s into work 2
    s = must(endEarly(s, clock.ctx));
    expect(sessionFocusMs(s)).toBe(75 * S);
    expect(sessionBreakMs(s)).toBe(30 * S);
  });

  it('completed activities exclude skipped ones and count each activity once', () => {
    const clock = new FakeClock();
    let s = start(plan([10, 10, 10], 'automatic'), clock);
    s = must(skip(s, clock.tick(2 * S).ctx));
    s = advance(s, clock.tick(20 * S).ctx);
    expect(isCompletedSession(s)).toBe(true); // reached the end although one activity was skipped
    expect(completedActivityCount(s)).toBe(2);
    expect(skippedActivityCount(s)).toBe(1);
  });

  it('completed activities count work activities only, never breaks (owner decision 2026-11-08)', () => {
    const clock = new FakeClock();
    let s = start(plan([10, 10, 10], 'automatic', ['work', 'break', 'work']), clock);
    s = advance(s, clock.tick(30 * S).ctx); // all three finish
    expect(completedActivityCount(s)).toBe(2);
    expect(workActivityCount(s)).toBe(2);
    expect(dashboardTotals([s]).completedActivities).toBe(2);
  });

  it('an ended-early session is not completed but keeps its focus time', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60]), clock);
    s = must(endEarly(s, clock.tick(25 * S).ctx));
    expect(isCompletedSession(s)).toBe(false);
    expect(sessionFocusMs(s)).toBe(25 * S);
    expect(completedActivityCount(s)).toBe(0);
  });

  it('live focus time of a running session uses the current time', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    expect(sessionFocusMs(s, clock.now + 12 * S)).toBe(12 * S);
    expect(sessionFocusMs(s, clock.now + 5 * MIN)).toBe(60 * S); // capped at the allotted time
  });

  it('totals across sessions', () => {
    const clock = new FakeClock();
    const done = advance(start(plan([30, 30], 'automatic'), clock), clock.tick(60 * S).ctx);
    const partial = must(endEarly(start(plan([60]), clock), clock.tick(10 * S).ctx));
    expect(dashboardTotals([done, partial])).toEqual({
      focusMs: 70 * S,
      completedSessions: 1,
      completedActivities: 2,
    });
    expect(dashboardTotals([])).toEqual({ focusMs: 0, completedSessions: 0, completedActivities: 0 });
    // An active session is left out of the totals.
    const running = advance(start(plan([60, 60], 'automatic'), clock), clock.tick(70 * S).ctx);
    expect(dashboardTotals([done, partial, running])).toEqual(dashboardTotals([done, partial]));
  });

  it('groups focus time by local day and week', () => {
    const day1 = new Date(2026, 10, 2, 23, 59, 0).getTime(); // Monday 2 Nov 2026, local time
    const day2 = new Date(2026, 10, 9, 9, 0, 0).getTime(); // next Monday
    const a = advance(start(plan([60]), new FakeClock(day1)), new FakeClock(day1 + 60 * S).ctx);
    const b = advance(start(plan([30]), new FakeClock(day2)), new FakeClock(day2 + 30 * S).ctx);
    expect(localDateKey(day1)).toBe('2026-11-02');
    expect(Object.fromEntries(focusByPeriod([a, b]))).toEqual({ '2026-11-02': 60 * S, '2026-11-09': 30 * S });
    expect(localWeekKey(new Date(2026, 10, 8, 20).getTime())).toBe('2026-11-02'); // Sunday belongs to the week of Monday 2
    expect(Object.fromEntries(focusByPeriod([a, b], localWeekKey))).toEqual({
      '2026-11-02': 60 * S,
      '2026-11-09': 30 * S,
    });
  });
});
