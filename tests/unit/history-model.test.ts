import { describe, expect, it } from 'vitest';
import { advance, endEarly, skip, startSession } from '../../src/engine/session';
import { activityRows, sequenceFromSession, sessionSummary } from '../../src/features/history/historyModel';
import { idFactory, plan } from './support/fixtures';
import { FakeClock, MIN, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

describe('history view model', () => {
  it('rows show planned and actual time and the status of each activity', () => {
    const clock = new FakeClock();
    let s = must(startSession(plan([60, 30, 60], 'automatic', ['work', 'break', 'work']), opts, clock.ctx));
    s = advance(s, clock.tick(60 * S).ctx); // work 1 completed
    s = must(skip(s, clock.tick(10 * S).ctx)); // break skipped after 10 s
    s = advance(s, clock.tick(20 * S).ctx); // 20 s into work 2
    s = must(endEarly(s, clock.ctx));
    const rows = activityRows(s);
    expect(rows.map((r) => r.status)).toEqual(['completed', 'skipped', 'not-finished']);
    expect(rows.map((r) => r.plannedMs)).toEqual([60 * S, 30 * S, 60 * S]);
    expect(rows.map((r) => r.actualMs)).toEqual([60 * S, 10 * S, 20 * S]);
    expect(sessionSummary(s)).toEqual({
      focusMs: 80 * S,
      breakMs: 10 * S,
      actualMs: 90 * S,
      plannedMs: 150 * S,
      completed: 1,
      total: 2, // work activities only; the break is not counted
      endedEarly: true,
    });
  });

  it('a session that reached its end is not ended early', () => {
    const clock = new FakeClock();
    const s = advance(must(startSession(plan([60, 60], 'automatic'), opts, clock.ctx)), clock.tick(5 * MIN).ctx);
    expect(sessionSummary(s).endedEarly).toBe(false);
    expect(sessionSummary(s).completed).toBe(2);
  });

  it('save as sequence copies the plan snapshot with new IDs, not actual times', () => {
    const clock = new FakeClock();
    const s = advance(must(startSession(plan([60, 30], 'automatic', ['work', 'break']), opts, clock.ctx)), clock.tick(5 * MIN).ctx);
    const seq = sequenceFromSession(s, '  Writing warm-up (copy) ', 123, idFactory(5000));
    expect(seq).not.toBeNull();
    expect(seq?.title).toBe('Writing warm-up (copy)');
    expect(seq?.transitionMode).toBe('automatic');
    expect(seq?.activities.map((a) => [a.name, a.kind, a.durationSeconds])).toEqual(
      s.plan.activities.map((a) => [a.name, a.kind, a.durationSeconds]),
    );
    const sessionIds = new Set(s.plan.activities.map((a) => a.id));
    expect(seq?.activities.some((a) => sessionIds.has(a.id))).toBe(false);
    expect(seq?.revision).toBe(0);
  });

  it('save as sequence rejects an empty or too long title', () => {
    const clock = new FakeClock();
    const s = advance(must(startSession(plan([60], 'automatic'), opts, clock.ctx)), clock.tick(2 * MIN).ctx);
    expect(sequenceFromSession(s, '   ', 1, idFactory())).toBeNull();
    expect(sequenceFromSession(s, 'x'.repeat(121), 1, idFactory())).toBeNull();
  });
});
