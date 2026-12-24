import { describe, expect, it } from 'vitest';
import {
  addTime,
  advance,
  back,
  completeEarly,
  currentVisit,
  editUpcoming,
  endEarly,
  pause,
  restart,
  resume,
  skip,
  startNext,
  startSession,
  visitRemainingMs,
} from '../../src/engine/session';
import { countdownSeconds, elapsedSeconds, formatClock, viewSession } from '../../src/engine/view';
import { sessionSchema, type PlanSnapshot, type Session } from '../../src/domain/schema';
import { activity, plan } from './support/fixtures';
import { FakeClock, HOUR, MIN, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

function start(p: PlanSnapshot, clock: FakeClock): Session {
  return must(startSession(p, opts, clock.ctx));
}

function outcomes(s: Session): (string | null)[] {
  return s.visits.map((v) => v.outcome);
}

function remaining(s: Session, clock: FakeClock): number {
  const v = currentVisit(s);
  return v ? visitRemainingMs(v, clock.now) : 0;
}

describe('start', () => {
  it('starts running on the first activity and snapshots the plan', () => {
    const clock = new FakeClock();
    const p = plan([60, 30]);
    const s = start(p, clock);
    expect(s.state).toBe('running');
    expect(s.currentIndex).toBe(0);
    expect(s.visits).toHaveLength(1);
    expect(remaining(s, clock)).toBe(60 * S);
    // Later changes to the source plan do not change the snapshot.
    p.activities[0] = activity(99, 5);
    expect(s.plan.activities[0]?.durationSeconds).toBe(60);
    expect(sessionSchema.safeParse(s).success).toBe(true);
  });

  it('rejects an invalid plan', () => {
    const clock = new FakeClock();
    expect(startSession(plan([]), opts, clock.ctx)).toEqual({ ok: false, error: 'invalid-plan' });
    expect(startSession(plan([0]), opts, clock.ctx)).toEqual({ ok: false, error: 'invalid-plan' });
  });

  it('does not change the input session (pure)', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    const before = structuredClone(s);
    must(pause(s, clock.tick(10 * S).ctx));
    expect(s).toEqual(before);
  });
});

describe('countdown, pause and resume', () => {
  it('counts elapsed real time, not ticks', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    clock.tick(25 * S + 400);
    expect(remaining(s, clock)).toBe(34 * S + 600);
    expect(countdownSeconds(remaining(s, clock))).toBe(35);
  });

  it('pause freezes the countdown and resume continues it', () => {
    const clock = new FakeClock();
    let s = start(plan([60]), clock);
    s = must(pause(s, clock.tick(20 * S).ctx));
    expect(s.state).toBe('paused');
    clock.tick(10 * MIN);
    expect(remaining(s, clock)).toBe(40 * S);
    s = must(resume(s, clock.ctx));
    clock.tick(15 * S);
    expect(remaining(s, clock)).toBe(25 * S);
  });

  it('paused time is not focus time', () => {
    const clock = new FakeClock();
    let s = start(plan([60]), clock);
    s = must(pause(s, clock.tick(20 * S).ctx));
    s = must(resume(s, clock.tick(5 * MIN).ctx));
    s = advance(s, clock.tick(40 * S).ctx);
    expect(s.state).toBe('completed');
    expect(s.visits[0]?.elapsedMs).toBe(60 * S);
    expect(s.endedAt).toBe(clock.now);
  });

  it('pause and resume are rejected in the wrong state', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    expect(resume(s, clock.ctx)).toEqual({ ok: false, error: 'invalid-state' });
    const paused = must(pause(s, clock.ctx));
    expect(pause(paused, clock.ctx)).toEqual({ ok: false, error: 'invalid-state' });
  });
});

describe('transitions at zero', () => {
  it('manual mode waits at zero for Start next', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'manual'), clock);
    s = advance(s, clock.tick(60 * S).ctx);
    expect(s.state).toBe('waiting');
    expect(s.waitReason).toBe('finished');
    expect(s.currentIndex).toBe(0);
    expect(s.visits[0]?.endedAt).toBe(clock.now);
    // Waiting does not consume the next activity's time.
    clock.tick(5 * MIN);
    s = must(startNext(s, clock.ctx));
    expect(s.currentIndex).toBe(1);
    expect(remaining(s, clock)).toBe(30 * S);
  });

  it('automatic mode advances exactly at zero', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    let s = start(plan([60, 30], 'automatic'), clock);
    s = advance(s, clock.tick(70 * S).ctx);
    expect(s.state).toBe('running');
    expect(s.currentIndex).toBe(1);
    expect(s.visits[1]?.startedAt).toBe(t0 + 60 * S);
    expect(remaining(s, clock)).toBe(20 * S);
  });

  it('the last activity reaching zero completes the session in both modes', () => {
    for (const mode of ['manual', 'automatic'] as const) {
      const clock = new FakeClock();
      let s = start(plan([1], mode), clock);
      s = advance(s, clock.tick(1 * S).ctx);
      expect(s.state).toBe('completed');
      expect(outcomes(s)).toEqual(['completed']);
    }
  });

  it('one millisecond before zero is still running', () => {
    const clock = new FakeClock();
    let s = start(plan([1, 1], 'manual'), clock);
    s = advance(s, clock.tick(999).ctx);
    expect(s.state).toBe('running');
    expect(countdownSeconds(remaining(s, clock))).toBe(1);
  });

  it('supports the 24-hour maximum', () => {
    const clock = new FakeClock();
    let s = start(plan([24 * 60 * 60, 60], 'automatic'), clock);
    s = advance(s, clock.tick(24 * HOUR - 1).ctx);
    expect(s.currentIndex).toBe(0);
    s = advance(s, clock.tick(1).ctx);
    expect(s.currentIndex).toBe(1);
    expect(formatClock(24 * 60 * 60)).toBe('24:00:00');
  });

  it('runs a 100-activity plan to completion in automatic mode', () => {
    const clock = new FakeClock();
    let s = start(plan(Array.from({ length: 100 }, () => 1), 'automatic'), clock);
    s = advance(s, clock.tick(100 * S).ctx);
    expect(s.state).toBe('completed');
    expect(s.visits).toHaveLength(100);
    expect(s.visits.every((v) => v.outcome === 'completed' && v.elapsedMs === S)).toBe(true);
  });
});

describe('completeEarly', () => {
  it('counts as completed with the actual time; automatic mode moves on', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(completeEarly(s, clock.tick(20 * S).ctx));
    expect(outcomes(s)).toEqual(['completed', null]);
    expect(s.visits[0]?.elapsedMs).toBe(20 * S);
    expect(s.currentIndex).toBe(1);
    expect(s.state).toBe('running');
  });

  it('manual mode waits as after a finish; last activity completes the session', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'manual'), clock);
    s = must(completeEarly(s, clock.tick(10 * S).ctx));
    expect(s.state).toBe('waiting');
    expect(s.waitReason).toBe('finished');
    s = must(startNext(s, clock.ctx));
    s = must(completeEarly(s, clock.tick(5 * S).ctx));
    expect(s.state).toBe('completed');
  });
});

describe('skip', () => {
  it('records the visit as skipped; automatic mode moves on at once', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(skip(s, clock.tick(10 * S).ctx));
    expect(outcomes(s)).toEqual(['skipped', null]);
    expect(s.visits[0]?.elapsedMs).toBe(10 * S);
    expect(s.currentIndex).toBe(1);
    expect(s.state).toBe('running');
  });

  it('manual mode waits for Start next after a skip', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'manual'), clock);
    s = must(skip(s, clock.tick(10 * S).ctx));
    expect(s.state).toBe('waiting');
    expect(s.waitReason).toBe('skipped');
  });

  it('skipping the last activity completes the session', () => {
    const clock = new FakeClock();
    let s = start(plan([60]), clock);
    s = must(skip(s, clock.tick(5 * S).ctx));
    expect(s.state).toBe('completed');
  });

  it('a paused activity can be skipped', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(pause(s, clock.tick(10 * S).ctx));
    s = must(skip(s, clock.tick(MIN).ctx));
    expect(s.visits[0]?.elapsedMs).toBe(10 * S);
    expect(s.currentIndex).toBe(1);
  });
});

describe('back, revisit, restart and add time', () => {
  it('Back from a running activity resumes the remaining time of an unfinished previous activity', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(skip(s, clock.tick(20 * S).ctx)); // 40 s left on activity 1
    s = must(back(s, clock.tick(5 * S).ctx));
    expect(s.currentIndex).toBe(0);
    expect(outcomes(s)).toEqual(['skipped', 'interrupted', null]);
    expect(remaining(s, clock)).toBe(40 * S);
  });

  it('Back with restart gives the full planned time', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(skip(s, clock.tick(20 * S).ctx));
    s = must(back(s, clock.ctx, 'restart'));
    expect(remaining(s, clock)).toBe(60 * S);
  });

  it('a revisited finished activity waits at 00:00 for Add time, Restart or Continue', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = advance(s, clock.tick(65 * S).ctx);
    s = must(back(s, clock.ctx));
    expect(s.state).toBe('waiting');
    expect(s.waitReason).toBe('revisit-finished');
    expect(s.currentIndex).toBe(0);
    const view = viewSession(s, clock.ctx);
    expect(view.phase).toBe('waiting');
    expect(view.remainingMs).toBe(0);
    // It waits: time passing changes nothing.
    expect(advance(s, clock.tick(HOUR).ctx).state).toBe('waiting');

    const added = must(addTime(s, 5 * 60, clock.ctx));
    expect(added.state).toBe('running');
    expect(remaining(added, clock)).toBe(5 * MIN);

    const restarted = must(restart(s, clock.ctx));
    expect(remaining(restarted, clock)).toBe(60 * S);
    // Restart creates a new visit; earlier history stays.
    expect(outcomes(restarted)).toEqual(['completed', 'interrupted', null]);

    const continued = must(startNext(s, clock.ctx));
    expect(continued.currentIndex).toBe(1);
    expect(remaining(continued, clock)).toBe(25 * S); // the interrupted activity 2 resumes
  });

  it('in manual mode Back from the transition view returns to the activity that just finished', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'manual'), clock);
    s = advance(s, clock.tick(60 * S).ctx);
    s = must(back(s, clock.ctx));
    expect(s.currentIndex).toBe(0);
    expect(s.waitReason).toBe('revisit-finished');
  });

  it('Back on the first activity is rejected', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    expect(back(s, clock.ctx)).toEqual({ ok: false, error: 'no-previous' });
  });

  it('Add time extends a running or paused visit', () => {
    const clock = new FakeClock();
    let s = start(plan([60]), clock);
    s = must(addTime(s, 60, clock.tick(50 * S).ctx));
    expect(remaining(s, clock)).toBe(70 * S);
    s = must(pause(s, clock.ctx));
    s = must(addTime(s, 1, clock.ctx));
    expect(remaining(s, clock)).toBe(71 * S);
  });

  it('Add time accepts 1 s to 24 h in whole seconds only', () => {
    const clock = new FakeClock();
    const s = start(plan([60]), clock);
    for (const bad of [0, -1, 1.5, 24 * 60 * 60 + 1, Number.NaN]) {
      expect(addTime(s, bad, clock.ctx)).toEqual({ ok: false, error: 'invalid-add-time' });
    }
    expect(addTime(s, 24 * 60 * 60, clock.ctx).ok).toBe(true);
  });

  it('Restart on a running activity keeps the interrupted visit', () => {
    const clock = new FakeClock();
    let s = start(plan([60]), clock);
    s = must(restart(s, clock.tick(30 * S).ctx));
    expect(outcomes(s)).toEqual(['interrupted', null]);
    expect(s.visits[0]?.elapsedMs).toBe(30 * S);
    expect(remaining(s, clock)).toBe(60 * S);
  });
});

describe('review fixes for PR #18', () => {
  it('moving forward into an already completed activity waits at 00:00 (revisit), it does not run again', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60, 60], 'automatic'), clock); // A, B, C
    s = advance(s, clock.tick(125 * S).ctx); // A and B completed, C running
    expect(s.currentIndex).toBe(2);
    s = must(back(s, clock.ctx)); // back to B: revisit
    s = must(back(s, clock.ctx)); // back to A: revisit
    expect(s.currentIndex).toBe(0);
    s = must(restart(s, clock.ctx));
    s = advance(s, clock.tick(60 * S).ctx); // A finishes again
    expect(s.currentIndex).toBe(1);
    expect(s.state).toBe('waiting');
    expect(s.waitReason).toBe('revisit-finished');
    s = must(startNext(s, clock.tick(5 * S).ctx)); // Continue to C, which resumes its remaining time
    expect(s.currentIndex).toBe(2);
    expect(remaining(s, clock)).toBe(55 * S);
  });

  it('Add time after a Skip gives the remaining time plus the added time', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60], 'manual'), clock);
    s = must(skip(s, clock.tick(10 * S).ctx));
    s = must(addTime(s, 30, clock.ctx));
    expect(s.state).toBe('running');
    expect(s.currentIndex).toBe(0);
    expect(remaining(s, clock)).toBe(80 * S);
  });

  it('Add time at 00:00 after a finished activity gives only the added time', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60], 'manual'), clock);
    s = advance(s, clock.tick(60 * S).ctx);
    s = must(addTime(s, 30, clock.ctx));
    expect(remaining(s, clock)).toBe(30 * S);
  });

  it('handoff actual time is the total over all visits of the activity', () => {
    const clock = new FakeClock();
    let s = start(plan([240, 60], 'automatic'), clock);
    s = must(restart(s, clock.tick(100 * S).ctx));
    const view = viewSession(s, clock.tick(232 * S).ctx);
    expect(view.phase).toBe('handoff');
    expect(formatClock(elapsedSeconds(view.handoff?.finished.actualMs ?? -1))).toBe('5:32');
  });
});

describe('backward clock (regression from the random-sequence test)', () => {
  it('an end time is never earlier than the start time', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    let s = start(plan([60, 30], 'manual'), clock);
    s = must(skip(s, clock.set(t0 - HOUR).ctx));
    expect(s.visits[0]?.endedAt).toBe(t0);
    expect(s.visits[0]?.elapsedMs).toBe(0);
    s = must(endEarly(s, clock.ctx));
    expect(s.endedAt).toBe(t0);
  });
});

describe('end early', () => {
  it('saves a partial session marked ended early', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    s = must(endEarly(s, clock.tick(70 * S).ctx));
    expect(s.state).toBe('ended-early');
    expect(outcomes(s)).toEqual(['completed', 'interrupted']);
    expect(s.visits[1]?.elapsedMs).toBe(10 * S);
    expect(s.endedAt).toBe(clock.now);
    expect(endEarly(s, clock.ctx)).toEqual({ ok: false, error: 'invalid-state' });
  });

  it('commands after the end are rejected', () => {
    const clock = new FakeClock();
    let s = start(plan([1]), clock);
    s = advance(s, clock.tick(S).ctx);
    for (const r of [pause(s, clock.ctx), skip(s, clock.ctx), back(s, clock.ctx), restart(s, clock.ctx)]) {
      expect(r).toEqual({ ok: false, error: 'invalid-state' });
    }
  });
});

describe('handoff (automatic mode, last 10 seconds)', () => {
  it('shows elapsed actual time: a 4:00 activity with 8 s left shows 3:52', () => {
    const clock = new FakeClock();
    const s = start(plan([240, 60], 'automatic'), clock);
    clock.tick(232 * S);
    const view = viewSession(s, clock.ctx);
    expect(view.phase).toBe('handoff');
    expect(countdownSeconds(view.remainingMs)).toBe(8);
    expect(formatClock(elapsedSeconds(view.handoff?.finished.actualMs ?? -1))).toBe('3:52');
    expect(view.handoff?.finished.status).toBe('in-progress');
    expect(view.handoff?.next?.id).toBe(s.plan.activities[1]?.id);
  });

  it('starts at exactly 10 seconds left, not at 10.001', () => {
    const clock = new FakeClock();
    const s = start(plan([60, 60], 'automatic'), clock);
    expect(viewSession(s, clock.set(clock.now + 49_999).ctx).phase).toBe('focus');
    expect(viewSession(s, clock.tick(1).ctx).phase).toBe('handoff');
  });

  it('a short activity (10 s or less) enters the handoff at once', () => {
    const clock = new FakeClock();
    expect(viewSession(start(plan([10, 60], 'automatic'), clock), clock.ctx).phase).toBe('handoff');
    expect(viewSession(start(plan([11, 60], 'automatic'), clock), clock.ctx).phase).toBe('focus');
  });

  it('pausing during the handoff keeps the handoff, frozen', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 60], 'automatic'), clock);
    s = must(pause(s, clock.tick(55 * S).ctx));
    const view = viewSession(s, clock.tick(MIN).ctx);
    expect(view.phase).toBe('handoff');
    expect(view.paused).toBe(true);
    expect(view.remainingMs).toBe(5 * S);
  });

  it('has no handoff on the last activity, or in manual mode before zero', () => {
    const clock = new FakeClock();
    expect(viewSession(start(plan([5], 'automatic'), clock), clock.ctx).phase).toBe('focus');
    expect(viewSession(start(plan([5, 5], 'manual'), clock), clock.ctx).phase).toBe('focus');
  });

  it('manual transition view shows the finished activity, its actual time and status, and the next one', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'manual'), clock);
    s = must(pause(s, clock.tick(20 * S).ctx));
    s = must(resume(s, clock.tick(MIN).ctx));
    const view = viewSession(s, clock.tick(40 * S).ctx);
    expect(view.phase).toBe('waiting');
    expect(view.handoff?.finished).toMatchObject({ plannedSeconds: 60, actualMs: 60 * S, status: 'completed' });
    expect(view.handoff?.next?.name).toBe('Activity 2');
    const skipped = viewSession(must(skip(start(plan([60, 30]), clock), clock.tick(7 * S).ctx)), clock.ctx);
    expect(skipped.handoff?.finished).toMatchObject({ actualMs: 7 * S, status: 'skipped' });
  });
});

describe('editing upcoming activities', () => {
  it('changes only the session snapshot after the current activity', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30, 20], 'automatic'), clock);
    const [a1, a2, a3] = s.plan.activities;
    if (!a1 || !a2 || !a3) throw new Error('fixture');
    s = must(editUpcoming(s, [{ ...a3, name: 'Renamed' }, a2, activity(50, 15)], clock.tick(10 * S).ctx));
    expect(s.plan.activities.map((a) => a.name)).toEqual(['Activity 1', 'Renamed', 'Activity 2', 'Activity 50']);
    expect(s.visits).toHaveLength(1);
    expect(remaining(s, clock)).toBe(50 * S);
  });

  it('rejects invalid edits and the removal of an activity that has visits', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30], 'automatic'), clock);
    expect(editUpcoming(s, [{ ...activity(5, 0) }], clock.ctx)).toEqual({ ok: false, error: 'invalid-edit' });
    expect(
      editUpcoming(s, Array.from({ length: 100 }, (_, i) => activity(100 + i, 1)), clock.ctx),
    ).toEqual({ ok: false, error: 'invalid-edit' });
    // Activity 2 gets a visit, then the user goes back to activity 1.
    s = must(skip(s, clock.tick(S).ctx));
    s = must(back(s, clock.tick(S).ctx));
    expect(editUpcoming(s, [], clock.ctx)).toEqual({ ok: false, error: 'invalid-edit' });
    expect(editUpcoming(s, [activity(70, 5), ...s.plan.activities.slice(1)], clock.ctx).ok).toBe(true);
  });

  it('an upcoming activity with a visit can be moved but not edited (step 3f review N1)', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30, 20], 'automatic'), clock);
    s = must(skip(s, clock.tick(S).ctx)); // activity 2 gets a visit
    s = must(back(s, clock.tick(S).ctx)); // back to activity 1
    const [, a2, a3] = s.plan.activities;
    if (!a2 || !a3) throw new Error('fixture');
    expect(editUpcoming(s, [{ ...a2, name: 'Changed' }, a3], clock.ctx)).toEqual({ ok: false, error: 'invalid-edit' });
    expect(editUpcoming(s, [{ ...a2, durationSeconds: 99 }, a3], clock.ctx)).toEqual({ ok: false, error: 'invalid-edit' });
    expect(editUpcoming(s, [a3, a2], clock.ctx).ok).toBe(true); // moving is allowed
    expect(editUpcoming(s, [a2, { ...a3, name: 'Fine' }], clock.ctx).ok).toBe(true); // never visited: editable
  });
});

describe('dashboard-ready session shape', () => {
  it('a session that skipped activities but reached the end is completed', () => {
    const clock = new FakeClock();
    let s = start(plan([60, 30, 30], 'automatic'), clock);
    s = must(skip(s, clock.tick(S).ctx));
    s = advance(s, clock.tick(60 * S).ctx);
    expect(s.state).toBe('completed');
    expect(outcomes(s)).toEqual(['skipped', 'completed', 'completed']);
    expect(sessionSchema.safeParse(s).success).toBe(true);
  });
});
