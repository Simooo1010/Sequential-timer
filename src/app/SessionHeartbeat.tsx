import { useEffect } from 'react';
import { advance } from '../engine/session';
import { assessRecovery } from '../engine/recovery';
import { GUEST, commitResult } from '../storage';
import { LAST_SEEN_INTERVAL_MS, crossed, needsRecoveryPrompt, recoveryReference } from '../features/session/sessionModel';
import { recoveryGate, setRecoveryGate } from './recoveryGate';
import { useStorage } from './StorageContext';

const newId = () => crypto.randomUUID();

/**
 * App-wide work for the active session while the app is open on ANY screen:
 * - B1: save the "last seen" time every few seconds, so time on Home or
 *   History with the app open is never treated as "time away";
 * - B2: but first, at start-up, run the recovery check. If a recovery choice
 *   is needed, write nothing (the evidence of the time away stays) until the
 *   user has chosen on the session screen;
 * - N1: store automatic crossings at zero, so Home and History show the
 *   real state even when the session screen is closed.
 */
export function SessionHeartbeat() {
  const storage = useStorage();
  useEffect(() => {
    if (storage.status !== 'ready') return;
    // An object, so the async steps read the current value after cleanup.
    const run = { stopped: false };
    const repo = storage.store.sessions;

    // Start-up check, once per app start (before any write).
    if (recoveryGate() === 'unknown') {
      // Stop when this effect was cleaned up, or when the session screen already decided.
      const decided = () => run.stopped || recoveryGate() !== 'unknown';
      void (async () => {
        const active = await repo.getActive().catch(() => null);
        if (decided()) return;
        if (!active) {
          setRecoveryGate('clear');
          return;
        }
        const lastSeen = await storage.storage.lastSeen(GUEST, active.session.id).catch(() => null);
        if (decided()) return;
        const assessment = assessRecovery(active.session, recoveryReference(active.session, lastSeen), {
          now: Date.now(),
          newId,
        });
        setRecoveryGate(needsRecoveryPrompt(assessment) ? 'pending' : 'clear');
      })();
    }

    const beat = async () => {
      if (recoveryGate() !== 'clear') return;
      const active = await repo.getActive();
      if (run.stopped || !active || recoveryGate() !== 'clear') return;
      const now = Date.now();
      await storage.storage.saveLastSeen(GUEST, active.session.id, now);
      const next = advance(active.session, { now, newId });
      // A commit from another screen or tab wins; a stale write is rejected by storage.
      if (crossed(active.session, next)) await commitResult(repo, active, { ok: true, session: next });
    };
    const timer = window.setInterval(() => {
      beat().catch(() => undefined);
    }, LAST_SEEN_INTERVAL_MS);
    return () => {
      run.stopped = true;
      window.clearInterval(timer);
    };
  }, [storage]);
  return null;
}
