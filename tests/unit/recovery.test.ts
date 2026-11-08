import { describe, expect, it } from 'vitest';
import { applyRecovery, assessRecovery, checkClockDiscrepancy } from '../../src/engine/recovery';
import { advance, currentVisit, pause, startSession, visitRemainingMs } from '../../src/engine/session';
import type { PlanSnapshot, Session } from '../../src/domain/schema';
import { plan } from './support/fixtures';
import { FakeClock, HOUR, MIN, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };
const start = (p: PlanSnapshot, clock: FakeClock): Session => must(startSession(p, opts, clock.ctx));
const remaining = (s: Session, now: number) => {
  const v = currentVisit(s);
  return v ? visitRemainingMs(v, now) : 0;
};

describe('recovery after closure', () => {
  it('never applies the time away by itself: it returns an estimate and two choices', () => {
    const clock = new FakeClock();
    const s = start(plan([10 * 60, 10 * 60], 'automatic'), clock);
    const savedAt = clock.now + 2 * MIN; // last saved state
    clock.set(savedAt + 15 * MIN); // reopened 15 minutes later
    const a = assessRecovery(s, savedAt, clock.ctx);
    if (a.kind !== 'choice') throw new Error('expected a choice');
    expect(a.estimatedAwayMs).toBe(15 * MIN);
    expect(a.uncertain).toBe(true);
    expect(a.choices).toEqual(['apply-estimate', 'resume-from-saved']);
    expect(a.clockWentBackward).toBe(false);
    expect(a.discrepancyFlagged).toBe(false);
    // The assessment changes nothing; the input is unchanged.
    expect(s.recoveries).toEqual([]);
  });

  it('apply estimate in automatic mode moves through every elapsed activity in order', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 60, 60, 60], 'automatic'), clock);
    clock.set(t0 + 150 * S);
    const r = applyRecovery(s, t0 + 10 * S, 'apply-estimate', clock.ctx);
    expect(r.currentIndex).toBe(2);
    expect(r.visits.map((v) => v.startedAt - t0)).toEqual([0, 60 * S, 120 * S]);
    expect(r.visits.map((v) => (v.endedAt === null ? null : v.endedAt - t0))).toEqual([60 * S, 120 * S, null]);
    expect(remaining(r, clock.now)).toBe(30 * S);
    expect(r.recoveries).toEqual([
      { at: clock.now, savedAt: t0 + 10 * S, estimatedAwayMs: 140 * S, choice: 'apply-estimate' },
    ]);
  });

  it('apply estimate can complete the whole plan (summary on return)', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 30], 'automatic'), clock);
    clock.set(t0 + 8 * HOUR);
    const r = applyRecovery(s, t0, 'apply-estimate', clock.ctx);
    expect(r.state).toBe('completed');
    expect(r.endedAt).toBe(t0 + 90 * S); // ends at the real end of the plan, not at reopening
    expect(r.visits.map((v) => v.outcome)).toEqual(['completed', 'completed']);
  });

  it('apply estimate in manual mode stops at the first zero', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 60, 60], 'manual'), clock);
    const r = applyRecovery(s, t0, 'apply-estimate', clock.set(t0 + HOUR).ctx);
    expect(r.state).toBe('waiting');
    expect(r.waitReason).toBe('finished');
    expect(r.currentIndex).toBe(0);
    expect(r.visits).toHaveLength(1);
  });

  it('resume from last saved state does not count the time away', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([10 * 60, 60], 'automatic'), clock);
    const savedAt = t0 + 4 * MIN;
    const r = applyRecovery(s, savedAt, 'resume-from-saved', clock.set(savedAt + 3 * HOUR).ctx);
    expect(r.state).toBe('running');
    expect(r.currentIndex).toBe(0);
    expect(remaining(r, clock.now)).toBe(6 * MIN);
    expect(r.recoveries[0]?.choice).toBe('resume-from-saved');
    // The visit keeps its real start time; history is not rewritten.
    expect(r.visits[0]?.startedAt).toBe(t0);
  });

  it('a paused session stays paused and needs no choice', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60], 'automatic'), clock);
    s = must(pause(s, clock.tick(20 * S).ctx));
    const savedAt = clock.now;
    clock.tick(5 * HOUR);
    expect(assessRecovery(s, savedAt, clock.ctx)).toEqual({ kind: 'none', reason: 'not-running' });
    const r = applyRecovery(s, savedAt, 'apply-estimate', clock.ctx);
    expect(r.state).toBe('paused');
    expect(remaining(r, clock.now)).toBe(40 * S);
  });

  it('a waiting session keeps waiting', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60], 'manual'), clock);
    s = advance(s, clock.tick(60 * S).ctx);
    expect(assessRecovery(s, clock.now, clock.tick(HOUR).ctx).kind).toBe('none');
  });

  it('a crossing before the last save is trustworthy and needs no choice when the session no longer runs', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 60], 'manual'), clock);
    // Saved after the zero crossing (state on disk was not yet updated).
    expect(assessRecovery(s, t0 + 61 * S, clock.set(t0 + HOUR).ctx).kind).toBe('none');
  });
});

describe('clock changes', () => {
  it('a backward clock gives an estimate of 0 and is flagged', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 60], 'automatic'), clock);
    const savedAt = t0 + 30 * S;
    clock.set(savedAt - 2 * HOUR);
    const a = assessRecovery(s, savedAt, clock.ctx);
    if (a.kind !== 'choice') throw new Error('expected a choice');
    expect(a.clockWentBackward).toBe(true);
    expect(a.discrepancyFlagged).toBe(true);
    expect(a.estimatedAwayMs).toBe(0);
    // Regression (review of PR #18): with a clock behind the reference, both
    // choices keep the 30 s already counted and the countdown keeps moving.
    for (const choice of ['apply-estimate', 'resume-from-saved'] as const) {
      const r = a.preview[choice];
      expect(remaining(r, clock.now), choice).toBe(30 * S);
      expect(remaining(r, clock.now + 10 * S), choice).toBe(20 * S);
    }
  });

  it('a small backward jump (20 s) does not erase counted time with apply-estimate', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([60, 60], 'automatic'), clock);
    const savedAt = t0 + 30 * S;
    const r = applyRecovery(s, savedAt, 'apply-estimate', clock.set(savedAt - 20 * S).ctx);
    expect(remaining(r, clock.now)).toBe(30 * S);
    expect(remaining(r, clock.now + 30 * S)).toBe(0);
    expect(advance(r, clock.tick(30 * S).ctx).currentIndex).toBe(1);
  });

  it('a forward jump while running is flagged above 60 seconds only', () => {
    expect(checkClockDiscrepancy(1_000_000, 1_000_000 + 60_000).flagged).toBe(false);
    expect(checkClockDiscrepancy(1_000_000, 1_000_000 + 60_001)).toEqual({ discrepancyMs: 60_001, flagged: true });
    expect(checkClockDiscrepancy(1_000_000, 1_000_000 - 60_001).flagged).toBe(true);
    expect(checkClockDiscrepancy(1_000_000, 1_000_000).discrepancyMs).toBe(0);
  });

  it('a forward jump while running offers the same two choices with the trusted time as reference', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = start(plan([10 * 60], 'automatic'), clock);
    const trustedNow = t0 + 2 * MIN;
    const wallNow = trustedNow + 2 * HOUR;
    const jump = checkClockDiscrepancy(trustedNow, wallNow);
    const a = assessRecovery(s, trustedNow, { ...clock.ctx, now: wallNow }, jump.flagged);
    if (a.kind !== 'choice') throw new Error('expected a choice');
    expect(a.discrepancyFlagged).toBe(true);
    expect(a.preview['apply-estimate'].state).toBe('completed');
    expect(remaining(a.preview['resume-from-saved'], wallNow)).toBe(8 * MIN);
  });

  it('sleep: with a trusted clock the engine reconciles from elapsed time without a choice', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60, 60], 'automatic'), clock);
    s = advance(s, clock.tick(150 * S).ctx); // the device slept; trusted elapsed time says 150 s
    expect(s.currentIndex).toBe(2);
    expect(remaining(s, clock.now)).toBe(30 * S);
    expect(s.recoveries).toEqual([]);
  });

  it('restart of the app with a reopened session keeps every earlier visit', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    let s = start(plan([60, 60], 'automatic'), clock);
    s = advance(s, clock.tick(70 * S).ctx);
    const reloaded = structuredClone(s); // as read back from storage
    const r = applyRecovery(reloaded, t0 + 70 * S, 'apply-estimate', clock.set(t0 + 100 * S).ctx);
    expect(r.visits).toHaveLength(2);
    expect(r.visits[0]).toEqual(s.visits[0]);
    expect(remaining(r, clock.now)).toBe(20 * S);
  });
});
