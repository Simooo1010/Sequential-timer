import { describe, expect, it, vi } from 'vitest';
import { applyRecovery, assessRecovery } from '../../src/engine/recovery';
import { currentVisit, startSession, visitRemainingMs } from '../../src/engine/session';
import { isStorageFullError, needsRecoveryPrompt, recoveryReference, sessionErrorKey } from '../../src/features/session/sessionModel';
import { SessionOwnership, type ChannelLike, type OwnershipMessage } from '../../src/app/sessionOwnership';
import { plan } from './support/fixtures';
import { FakeClock, MIN, S, must } from './support/clock';

const opts = { sequenceId: null, deviceId: 'test-device' };

describe('snapshot to recovery (time computed from the last-seen snapshot)', () => {
  it('a reload a few seconds after the last snapshot needs no choice', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([10 * 60], 'automatic'), opts, clock.ctx));
    const lastSeen = clock.now + 30 * S;
    clock.set(lastSeen + 3 * S);
    const a = assessRecovery(s, recoveryReference(s, lastSeen), clock.ctx);
    expect(needsRecoveryPrompt(a)).toBe(false);
  });

  it('closed for 4 minutes: apply-estimate counts the time, resume-from-saved does not', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = must(startSession(plan([10 * 60], 'automatic'), opts, clock.ctx));
    const lastSeen = t0 + 60 * S;
    clock.set(lastSeen + 4 * MIN);
    const a = assessRecovery(s, recoveryReference(s, lastSeen), clock.ctx);
    expect(needsRecoveryPrompt(a)).toBe(true);
    const remaining = (x: typeof s) => {
      const v = currentVisit(x);
      if (!v) throw new Error('no visit');
      return visitRemainingMs(v, clock.now);
    };
    const counted = applyRecovery(s, lastSeen, 'apply-estimate', clock.ctx);
    const kept = applyRecovery(s, lastSeen, 'resume-from-saved', clock.ctx);
    expect(remaining(counted)).toBe(10 * MIN - 5 * MIN);
    expect(remaining(kept)).toBe(10 * MIN - 1 * MIN);
  });

  it('the activity ran out while closed: apply-estimate moves on to the next one', () => {
    const clock = new FakeClock();
    const t0 = clock.now;
    const s = must(startSession(plan([60, 60], 'automatic'), opts, clock.ctx));
    const lastSeen = t0 + 10 * S;
    clock.set(t0 + 90 * S);
    const r = applyRecovery(s, lastSeen, 'apply-estimate', clock.ctx);
    expect(r.currentIndex).toBe(1);
    expect(r.recoveries).toHaveLength(1);
  });

  it('without a snapshot the saved session time is the reference', () => {
    const clock = new FakeClock();
    const s = must(startSession(plan([60], 'automatic'), opts, clock.ctx));
    expect(recoveryReference(s, null)).toBe(s.updatedAt);
  });
});

describe('storage errors', () => {
  it('recognises a full storage and picks the message', () => {
    expect(isStorageFullError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isStorageFullError(new Error('x'))).toBe(false);
    expect(isStorageFullError(null)).toBe(false);
    expect(sessionErrorKey('full')).toBe('ui.session.storageFull');
    expect(sessionErrorKey('stale')).toBe('ui.session.staleSession');
    expect(sessionErrorKey('command')).toBe('ui.session.commandFailed');
  });
});

/** Two or more in-memory channels that deliver every message to the others. */
function bus() {
  const channels: FakeChannel[] = [];
  class FakeChannel implements ChannelLike {
    onmessage: ((e: { data: OwnershipMessage }) => void) | null = null;
    constructor() {
      channels.push(this);
    }
    postMessage(m: OwnershipMessage) {
      for (const c of channels) if (c !== this) c.onmessage?.({ data: m });
    }
    close() {
      channels.splice(channels.indexOf(this), 1);
    }
  }
  return () => new FakeChannel();
}

describe('tab ownership', () => {
  it('the first tab owns the session, a second tab is read-only until it takes control', () => {
    const make = bus();
    const a = new SessionOwnership('a', make());
    const b = new SessionOwnership('b', make());
    expect(a.isOwner()).toBe(true);
    expect(b.isOwner()).toBe(false);
    b.takeControl();
    expect(b.isOwner()).toBe(true);
    expect(a.isOwner()).toBe(false);
  });

  it('a change in one tab is announced to the others', () => {
    const make = bus();
    const a = new SessionOwnership('a', make());
    const b = new SessionOwnership('b', make());
    const seen = vi.fn();
    b.onRemoteChange(seen);
    a.announceChange();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('when the owner closes, exactly one other tab takes over', () => {
    vi.useFakeTimers();
    const make = bus();
    const a = new SessionOwnership('a', make());
    const b = new SessionOwnership('b', make(), () => 0.1);
    const c = new SessionOwnership('c', make(), () => 0.9);
    expect([a.isOwner(), b.isOwner(), c.isOwner()]).toEqual([true, false, false]);
    a.release();
    a.close();
    vi.advanceTimersByTime(300);
    expect(b.isOwner()).toBe(true);
    expect(c.isOwner()).toBe(false);
    vi.useRealTimers();
  });

  it('without BroadcastChannel a tab is always an owner', () => {
    expect(new SessionOwnership('x', null).isOwner()).toBe(true);
  });
});
