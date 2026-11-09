import { describe, expect, it } from 'vitest';
import { advance, endEarly, pause, startSession } from '../../src/engine/session';
import { viewSession } from '../../src/engine/view';
import { compactState } from '../../src/features/session/compactModel';
import { plan } from './support/fixtures';
import { FakeClock, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

describe('compact view model (step 4b)', () => {
  it('shows the running activity and its countdown, rounded up', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([90, 30], 'manual'), opts, clock.ctx));
    const c = compactState(viewSession(s, clock.tick(10.5 * S).ctx));
    expect(c).toEqual({ kind: 'running', name: s.plan.activities[0]?.name, activityKind: 'work', seconds: 80 });
  });

  it('shows paused with the frozen countdown', () => {
    const clock = new FakeClock();
    let s = must(startSession(plan([90, 30], 'manual'), opts, clock.ctx));
    s = must(pause(s, clock.tick(20 * S).ctx));
    const c = compactState(viewSession(s, clock.tick(60 * S).ctx));
    expect(c.kind).toBe('paused');
    expect(c.kind === 'paused' && c.seconds).toBe(70);
  });

  it('keeps counting down during the automatic handoff', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([30, 30], 'automatic'), opts, clock.ctx));
    const view = viewSession(s, clock.tick(25 * S).ctx);
    expect(view.phase).toBe('handoff');
    expect(compactState(view)).toMatchObject({ kind: 'running', seconds: 5 });
  });

  it('asks for the full app while manual mode waits at zero', () => {
    const clock = new FakeClock();
    let s = must(startSession(plan([30, 30], 'manual'), opts, clock.ctx));
    s = advance(s, clock.tick(31 * S).ctx);
    const c = compactState(viewSession(s, clock.ctx));
    expect(c).toMatchObject({ kind: 'waiting', activityKind: 'work' });
  });

  it('shows a break as a break', () => {
    const clock = new FakeClock();
    const p = plan([30, 30], 'manual');
    const breakFirst = { ...p, activities: p.activities.map((a, i) => (i === 0 ? { ...a, kind: 'break' as const } : a)) };
    const s = must(startSession(breakFirst, opts, clock.ctx));
    expect(compactState(viewSession(s, clock.ctx))).toMatchObject({ kind: 'running', activityKind: 'break' });
  });

  it('is finished after the session ends', () => {
    const clock = new FakeClock();
    let s = must(startSession(plan([30], 'manual'), opts, clock.ctx));
    s = must(endEarly(s, clock.tick(5 * S).ctx));
    expect(compactState(viewSession(s, clock.ctx))).toEqual({ kind: 'finished' });
  });
});
