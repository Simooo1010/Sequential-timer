import { describe, expect, it } from 'vitest';
import {
  addTime,
  advance,
  back,
  editUpcoming,
  endEarly,
  pause,
  restart,
  resume,
  skip,
  startNext,
  startSession,
  type EngineResult,
} from '../../src/engine/session';
import { applyRecovery } from '../../src/engine/recovery';
import { viewSession } from '../../src/engine/view';
import { sessionFocusMs } from '../../src/engine/stats';
import { isActive, sessionSchema, type Session } from '../../src/domain/schema';
import { activity, plan } from './support/fixtures';
import { FakeClock, S } from './support/clock';

/** Small deterministic pseudo-random generator (mulberry32), so failures repeat. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkInvariants(s: Session, now: number): void {
  const parsed = sessionSchema.safeParse(s);
  expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true);
  if (s.endedAt !== null) expect(s.endedAt).toBeGreaterThanOrEqual(s.startedAt);
  for (const v of s.visits) {
    expect(v.elapsedMs).toBeLessThanOrEqual(v.allottedMs);
    if (v.endedAt !== null) expect(v.endedAt).toBeGreaterThanOrEqual(v.startedAt);
  }
  expect(sessionFocusMs(s, now)).toBeGreaterThanOrEqual(0);
  if (!isActive(s.state)) expect(s.endedAt).not.toBeNull();
  // The view must never throw and never show negative time.
  const view = viewSession(s, { now, newId: () => '00000000-0000-4000-8000-ffffffffffff' });
  expect(view.remainingMs).toBeGreaterThanOrEqual(0);
}

describe('engine under random command sequences', () => {
  it('keeps every session valid and consistent (300 seeded runs)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed);
      const clock = new FakeClock();
      const durations = Array.from({ length: 1 + Math.floor(r() * 6) }, () => 1 + Math.floor(r() * 30));
      const mode = r() < 0.5 ? 'manual' : 'automatic';
      const kinds = durations.map(() => r() < 0.7 ? ('work' as const) : ('break' as const));
      const first = startSession(plan(durations, mode, kinds), { sequenceId: null, deviceId: 'd' }, clock.ctx);
      if (!first.ok) throw new Error('start failed');
      let s = first.session;
      let extra = 500;
      for (let step = 0; step < 40 && isActive(s.state); step++) {
        clock.tick(Math.floor(r() * 15 * S));
        const ctx = clock.ctx;
        const op = Math.floor(r() * 11);
        let result: EngineResult | null = null;
        switch (op) {
          case 0: result = pause(s, ctx); break;
          case 1: result = resume(s, ctx); break;
          case 2: result = skip(s, ctx); break;
          case 3: result = startNext(s, ctx); break;
          case 4: result = back(s, ctx, r() < 0.5 ? 'resume' : 'restart'); break;
          case 5: result = restart(s, ctx); break;
          case 6: result = addTime(s, 1 + Math.floor(r() * 20), ctx); break;
          case 7: result = r() < 0.1 ? endEarly(s, ctx) : null; break;
          case 8: {
            const upcoming = s.plan.activities.slice(s.currentIndex + 1).reverse();
            if (r() < 0.5) upcoming.push(activity(extra++, 1 + Math.floor(r() * 10)));
            result = editUpcoming(s, upcoming, ctx);
            break;
          }
          case 9: {
            const away = Math.floor(r() * 60 * S) * (r() < 0.2 ? -1 : 1);
            s = applyRecovery(s, clock.now, r() < 0.5 ? 'apply-estimate' : 'resume-from-saved', {
              ...ctx,
              now: clock.now + away,
            });
            clock.tick(away); // the device clock really moved (forward or backward)
            break;
          }
          default: s = advance(s, ctx);
        }
        if (result?.ok) s = result.session;
        checkInvariants(s, clock.now);
      }
    }
  });
});
