import { describe, expect, it } from 'vitest';
import { advance, back, editUpcoming, startSession } from '../../src/engine/session';
import {
  canAddUpcoming,
  insertUpcoming,
  moveUpcoming,
  removeUpcoming,
  replaceUpcoming,
  upcomingOf,
} from '../../src/features/session/upcomingModel';
import { activity, plan, testId } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };
const ids = (list: { id: string }[] | null) => list?.map((a) => a.id) ?? null;

function running(durations: number[]) {
  const clock = new FakeClock();
  const s = must(startSession(plan(durations), opts, clock.ctx));
  return { clock, s };
}

describe('upcoming activities during a session (3f)', () => {
  it('lists only the activities after the current one', () => {
    const { clock, s: s0 } = running([30, 30, 30, 30]);
    const s = advance(s0, clock.tick(31 * S).ctx); // manual: A finished, waits at zero on A
    expect(upcomingOf(s).map((u) => u.index)).toEqual([1, 2, 3]);
    expect(upcomingOf(s).every((u) => !u.done)).toBe(true);
  });

  it('moves an upcoming activity inside the upcoming list only', () => {
    const { s } = running([30, 30, 30]);
    expect(ids(moveUpcoming(s, testId(3), -1))).toEqual([testId(3), testId(2)]);
    expect(moveUpcoming(s, testId(2), -1)).toBeNull(); // cannot move before the current activity
    expect(moveUpcoming(s, testId(3), 1)).toBeNull();
    expect(moveUpcoming(s, testId(1), 1)).toBeNull(); // the current activity is not upcoming
  });

  it('edit, remove and insert change the session snapshot, not completed visits', () => {
    const { clock, s: s0 } = running([30, 30, 30]);
    const edited = replaceUpcoming(s0, { ...activity(2, 90), name: 'Renamed' });
    expect(edited).not.toBeNull();
    let s = must(editUpcoming(s0, edited ?? [], clock.tick(5 * S).ctx));
    expect(s.plan.activities[1]).toMatchObject({ name: 'Renamed', durationSeconds: 90 });
    expect(s.plan.activities[0]).toEqual(s0.plan.activities[0]);

    const removed = removeUpcoming(s, testId(2));
    expect(removed?.at).toBe(0);
    s = must(editUpcoming(s, removed?.list ?? [], clock.ctx));
    expect(ids(s.plan.activities)).toEqual([testId(1), testId(3)]);

    // Undo puts it back at the same place.
    const restored = insertUpcoming(s, removed?.removed ?? activity(0, 1), removed?.at);
    s = must(editUpcoming(s, restored ?? [], clock.ctx));
    expect(ids(s.plan.activities)).toEqual([testId(1), testId(2), testId(3)]);
    expect(insertUpcoming(s, activity(2, 5))).toBeNull(); // duplicate ID
  });

  it('a done upcoming activity (after Back) can move but not be edited or removed', () => {
    // A and B completed, then Back twice: A is current, B and C are upcoming, B is done.
    const c2 = new FakeClock();
    let t = must(startSession(plan([30, 30, 30], 'automatic'), opts, c2.ctx));
    t = advance(t, c2.tick(65 * S).ctx); // A and B completed, C running
    t = must(back(t, c2.ctx)); // B
    t = must(back(t, c2.ctx)); // A
    expect(t.currentIndex).toBe(0);
    expect(upcomingOf(t).map((u) => u.done)).toEqual([true, true]);
    expect(replaceUpcoming(t, { ...activity(2, 99) })).toBeNull();
    expect(removeUpcoming(t, testId(2))).toBeNull();
    expect(ids(moveUpcoming(t, testId(3), -1))).toEqual([testId(3), testId(2)]);
    expect(editUpcoming(t, moveUpcoming(t, testId(3), -1) ?? [], c2.ctx).ok).toBe(true);
  });

  it('an operation on an activity that is no longer upcoming returns null', () => {
    const { clock, s: s0 } = running([30, 30, 30]);
    // The click was on B while A ran; B became current (automatic crossing) before the store.
    const s = must(startSession(plan([30, 30, 30], 'automatic'), opts, clock.ctx));
    const later = advance(s, clock.tick(31 * S).ctx);
    expect(later.currentIndex).toBe(1);
    expect(replaceUpcoming(later, { ...activity(2, 10) })).toBeNull();
    expect(removeUpcoming(later, testId(2))).toBeNull();
    expect(moveUpcoming(later, testId(2), 1)).toBeNull();
    expect(replaceUpcoming(s0, { ...activity(1, 10) })).toBeNull(); // the current activity
  });

  it('cannot add past 100 activities', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan(Array.from({ length: 100 }, () => 10)), opts, clock.ctx));
    expect(canAddUpcoming(s)).toBe(false);
    expect(insertUpcoming(s, activity(500, 10))).toBeNull();
  });
});
