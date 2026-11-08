import { describe, expect, it } from 'vitest';
import { advance, back, restart, startNext, startSession } from '../../src/engine/session';
import { assessRecovery } from '../../src/engine/recovery';
import { viewSession } from '../../src/engine/view';
import {
  countdownParts,
  formatCountdown,
  needsRecoveryPrompt,
  nextIsRevisit,
  parseAddMinutes,
  recoveryReference,
} from '../../src/features/session/sessionModel';
import { plan } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

describe('automatic handoff into an already completed activity (review nit N6)', () => {
  it('is labelled a revisit when the next activity was completed earlier', () => {
    const clock = new FakeClock();
    // A (30 s) -> B (30 s) -> C (30 s), automatic.
    let s = must(startSession(plan([30, 30, 30], 'automatic'), opts, clock.ctx));
    s = advance(s, clock.tick(45 * S).ctx); // A completed, B running 15 s
    s = must(back(s, clock.ctx)); // back to A: completed -> waits at 00:00 as a revisit
    s = must(startNext(s, clock.ctx)); // continue to B: unfinished -> resumes its remaining 15 s
    // B is running and its next activity is C (never run): no revisit.
    expect(nextIsRevisit(viewSession(s, clock.ctx))).toBe(false);
  });

  it('flags the next activity when it has a completed visit', () => {
    const clock = new FakeClock();
    // A -> B -> C. Finish A and B, go back twice to A, restart A: next is B (completed).
    let s = must(startSession(plan([30, 30, 30], 'automatic'), opts, clock.ctx));
    s = advance(s, clock.tick(65 * S).ctx); // A and B completed, C running 5 s
    s = must(back(s, clock.ctx)); // B revisit
    s = must(back(s, clock.ctx)); // A revisit at 00:00
    s = must(restart(s, clock.ctx)); // Restart A: it runs again with its full 30 s
    expect(s.currentIndex).toBe(0);
    const view = viewSession(s, clock.tick(25 * S).ctx); // 5 s left on A
    expect(view.phase).toBe('handoff');
    expect(view.next?.id).toBe(s.plan.activities[1]?.id);
    expect(nextIsRevisit(view)).toBe(true);
  });
});

describe('add time and countdown formats', () => {
  it('custom add time accepts whole minutes from 1 to 1440 only', () => {
    expect(parseAddMinutes('1')).toBe(60);
    expect(parseAddMinutes(' 90 ')).toBe(5400);
    expect(parseAddMinutes('1440')).toBe(86_400);
    for (const bad of ['0', '1441', '1.5', '-1', '', 'abc', '99999']) expect(parseAddMinutes(bad)).toBeNull();
  });

  it('countdown is mm:ss, or h:mm:ss from one hour', () => {
    expect(formatCountdown(222)).toBe('03:42');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(3725)).toBe('1:02:05');
    expect(countdownParts(222)).toEqual({ hours: 0, minutes: 3, seconds: 42 });
  });
});

describe('recovery prompt', () => {
  it('uses the saved last-seen time, else the last stored change', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([600], 'manual'), opts, clock.ctx));
    expect(recoveryReference(s, 123)).toBe(123);
    expect(recoveryReference(s, null)).toBe(s.updatedAt);
  });

  it('asks only after a real time away or a clock that went backward', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([600], 'manual'), opts, clock.ctx));
    const start = clock.now;
    expect(needsRecoveryPrompt(assessRecovery(s, start, clock.set(start + 8 * S).ctx))).toBe(false); // quick reload
    expect(needsRecoveryPrompt(assessRecovery(s, start, clock.set(start + 60 * S).ctx))).toBe(true); // away 1 min
    expect(needsRecoveryPrompt(assessRecovery(s, start + 30 * S, clock.set(start + 20 * S).ctx))).toBe(true); // clock behind
  });
});
