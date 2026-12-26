import { describe, expect, it } from 'vitest';
import { startSession } from '../../src/engine/session';
import {
  LIVE_EXPIRY_EXTRA_MS,
  deviceLabelFromAgent,
  expiryOf,
  isOfferable,
  joinSkew,
  parseLiveDoc,
  sessionClockOffset,
  type LiveDoc,
} from '../../src/sync/live/liveDoc';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let n = 0;
const newId = () => id(++n);
const plan = (mode: 'manual' | 'automatic') => ({
  title: 'Plan',
  transitionMode: mode,
  activities: [
    { id: id(100), name: 'A', kind: 'work' as const, durationSeconds: 600 },
    { id: id(101), name: 'B', kind: 'work' as const, durationSeconds: 300 },
  ],
});
function session(mode: 'manual' | 'automatic') {
  const r = startSession(plan(mode), { sequenceId: null, deviceId: 'd' }, { now: 1_000_000, newId });
  if (!r.ok) throw new Error(r.error);
  return r.session;
}
const toMs = (v: unknown) => (typeof v === 'number' ? v : 0);

describe('live document', () => {
  it('expires after the current step plus 12 hours (all remaining steps in Automatic)', () => {
    expect(expiryOf(session('manual'), 1_000_000, 0)).toBe(1_000_000 + 600_000 + LIVE_EXPIRY_EXTRA_MS);
    expect(expiryOf(session('automatic'), 1_000_000, 5_000)).toBe(1_000_000 + 5_000 + 900_000 + LIVE_EXPIRY_EXTRA_MS);
  });

  it('reads a valid document and rejects damaged ones', () => {
    const s = session('manual');
    const raw = { sessionId: s.id, payload: JSON.stringify(s), seq: 2, deviceId: 'd', deviceLabel: 'phone', domainAtSend: 5, ended: false, expiresAt: 10, updatedAt: 20 };
    const doc = parseLiveDoc(raw, toMs);
    expect(doc?.seq).toBe(2);
    expect(doc?.deviceLabel).toBe('phone');
    expect(parseLiveDoc({ ...raw, payload: '{' }, toMs)).toBeNull();
    expect(parseLiveDoc({ ...raw, sessionId: id(999) }, toMs)).toBeNull();
    expect(parseLiveDoc({ ...raw, ended: true }, toMs)).toBeNull(); // a running session cannot be marked ended
    expect(parseLiveDoc({ ...raw, seq: 0 }, toMs)).toBeNull();
    expect(parseLiveDoc({ ...raw, deviceLabel: 'fridge' }, toMs)).toBeNull();
  });

  it('computes the clock skew of a device that joins', () => {
    const s = session('manual');
    // The session clock runs 2 minutes behind the server; this device runs 5 minutes ahead of it.
    const doc: LiveDoc = { session: s, seq: 1, deviceId: 'd', deviceLabel: 'computer', domainAtSend: 1_000_000, ended: false, expiresAt: 0, updatedAt: 1_000_000 + 120_000 };
    expect(sessionClockOffset(doc)).toBe(120_000);
    // now_in_session_clock = Date.now() + skew; this device is 420 s ahead of the session clock.
    expect(joinSkew(-300_000, doc)).toBe(-420_000);
  });

  it('offers only a running, unexpired session', () => {
    const s = session('manual');
    const doc: LiveDoc = { session: s, seq: 1, deviceId: 'd', deviceLabel: 'computer', domainAtSend: 1, ended: false, expiresAt: 5_000, updatedAt: 1 };
    expect(isOfferable(doc, 4_000)).toBe(true);
    expect(isOfferable(doc, 6_000)).toBe(false);
    expect(isOfferable({ ...doc, ended: true }, 4_000)).toBe(false);
  });

  it('tells a computer, a phone and a tablet apart', () => {
    expect(deviceLabelFromAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', false)).toBe('computer');
    expect(deviceLabelFromAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', true)).toBe('phone');
    expect(deviceLabelFromAgent('Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile Safari', true)).toBe('phone');
    expect(deviceLabelFromAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', true)).toBe('tablet');
    expect(deviceLabelFromAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', true)).toBe('tablet');
    expect(deviceLabelFromAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', false)).toBe('computer');
  });
});
