import { describe, expect, it } from 'vitest';
import { advance, endEarly, skip, startSession } from '../../src/engine/session';
import { sessionSchema } from '../../src/domain/schema';
import { dashboardTotals } from '../../src/engine/stats';
import { decide, hashRecord } from '../../src/sync/plan';
import {
  activityRows,
  applySessionEdit,
  editInputFromSession,
  restoreOriginalSession,
  sequenceFromSession,
  sessionSummary,
} from '../../src/features/history/historyModel';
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

  describe('editing a finished session', () => {
    type Rows = { rows: { activityId: string; actualSeconds: number; status: 'completed' | 'skipped' | 'not-finished' }[] };
    const pick = (i: Rows, n: number) => {
      const r = i.rows[n];
      if (!r) throw new Error('missing row');
      return r;
    };
    const row0 = (i: Rows) => pick(i, 0);
    const row1 = (i: Rows) => pick(i, 1);
    const finished = () => {
      const clock = new FakeClock();
      return advance(must(startSession(plan([60, 30], 'automatic', ['work', 'break']), opts, clock.ctx)), clock.tick(5 * MIN).ctx);
    };

    it('changes step time and status, keeps totals consistent, and keeps the original', () => {
      const s = finished();
      const input = editInputFromSession(s);
      input.rows[0] = { ...row0(input), actualSeconds: 45, status: 'skipped' };
      input.endedAt = input.startedAt + 10 * MIN;
      const r = applySessionEdit(s, input, 1_000_000, idFactory(900));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(sessionSchema.safeParse(r.session).success).toBe(true);
      expect(activityRows(r.session).map((x) => [x.actualMs, x.status])).toEqual([
        [45 * S, 'skipped'],
        [30 * S, 'completed'],
      ]);
      expect(dashboardTotals([r.session]).focusMs).toBe(45 * S);
      expect(r.session.edit?.original.endedAt).toBe(s.endedAt);
      expect(s.plan.activities).toEqual(r.session.plan.activities);
      // Editing again keeps the very first original.
      const again = editInputFromSession(r.session);
      again.title = 'Renamed';
      const r2 = applySessionEdit(r.session, again, 2_000_000, idFactory(950));
      expect(r2.ok && r2.session.edit?.original).toEqual(r.session.edit?.original);
      const back = restoreOriginalSession(r.session, 3_000_000);
      expect(back?.edit).toBeUndefined();
      expect(back?.visits).toEqual(s.visits);
      expect(back?.endedAt).toBe(s.endedAt);
    });

    it('rejects impossible values with a message key near the field', () => {
      const s = finished();
      const input = editInputFromSession(s);
      const early = applySessionEdit(s, { ...input, endedAt: input.startedAt }, 1, idFactory());
      expect(early.ok ? null : early.errors.time).toBe('endBeforeStart');
      const long = applySessionEdit(s, { ...input, endedAt: input.startedAt + 10 * S }, 1, idFactory());
      expect(long.ok ? null : long.errors.steps).toBe('stepsTooLong');
      const neg = applySessionEdit(s, { ...input, rows: [{ ...row0(input), actualSeconds: -1 }, row1(input)] }, 1, idFactory());
      expect(neg.ok ? null : neg.errors[`row:${row0(input).activityId}`]).toBe('badDuration');
      const zero = applySessionEdit(s, { ...input, rows: [{ ...row0(input), actualSeconds: 0 }, row1(input)] }, 1, idFactory());
      expect(zero.ok ? null : zero.errors[`row:${row0(input).activityId}`]).toBe('completedNeedsTime');
    });

    it('moving the start shifts the visits; a name or note edit leaves visits alone', () => {
      const s = finished();
      const input = editInputFromSession(s);
      const moved = applySessionEdit(s, { ...input, startedAt: s.startedAt + 3600_000, endedAt: input.endedAt + 3600_000 }, 5, idFactory());
      expect(moved.ok && moved.session.visits.map((v) => v.startedAt)).toEqual(s.visits.map((v) => v.startedAt + 3600_000));
      const noted = applySessionEdit(s, { ...input, note: ' hello ' }, 5, idFactory());
      expect(noted.ok && noted.session.visits).toEqual(s.visits);
      expect(noted.ok && noted.session.note).toBe('hello');
      const same = applySessionEdit(s, input, 5, idFactory());
      expect(same.ok && same.session).toBe(s);
    });

    it('sync: an edit uploads, a stale copy conflicts, a deletion is a tombstone', () => {
      const s = finished();
      const meta = { rev: 3, hash: hashRecord(s), deleted: false };
      const input = editInputFromSession(s);
      const r = applySessionEdit(s, { ...input, title: 'Fixed' }, 9, idFactory());
      if (!r.ok) throw new Error('edit failed');
      expect(decide('sessions', r.session, meta, undefined)).toMatchObject({ type: 'upload', expectedRev: 3 });
      // The cloud moved on (edited elsewhere): both versions are kept, nothing is overwritten.
      const remote = { id: s.id, revision: 4, deleted: false, payload: JSON.stringify({ ...s, plan: { ...s.plan, title: 'Other' } }), updatedAt: 1 };
      expect(decide('sessions', r.session, meta, remote)?.type).toBe('conflict');
      // An unchanged old copy on another device simply takes the edited version or the deletion.
      expect(decide('sessions', s, meta, { ...remote, payload: JSON.stringify(r.session) })?.type).toBe('apply');
      expect(decide('sessions', undefined, meta, undefined)).toMatchObject({ type: 'upload', record: null });
      expect(decide('sessions', s, meta, { id: s.id, revision: 4, deleted: true, payload: '', updatedAt: 2 })).toMatchObject({ type: 'apply', record: null });
    });
  });
});
