import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Activity } from '../domain/schema';
import { advance } from '../engine/session';
import { assessRecovery } from '../engine/recovery';
import { GUEST, commitResult } from '../storage';
import { LAST_SEEN_INTERVAL_MS, crossed, crossingAt, needsRecoveryPrompt, recoveryReference } from '../features/session/sessionModel';
import { CrossingAlerts, alertActivityEnd, crossingKey } from '../features/session/alerts';
import { usePreferences } from './PreferencesContext';
import { onSessionScreenClosed, sessionScreenOpen } from './sessionScreenOpen';
import { recoveryGate, setRecoveryGate } from './recoveryGate';
import { useStorage } from './StorageContext';
import { sessionOwnership } from './sessionOwnership';
import { liveBridge, onLiveApplied, sessionNow } from '../sync/live/bridge';

const newId = () => crypto.randomUUID();

/**
 * App-wide work for the active session while the app is open on ANY screen:
 * - B1: save the "last seen" time every few seconds, so time on Home or
 *   History with the app open is never treated as "time away";
 * - B2: but first, at start-up, run the recovery check. If a recovery choice
 *   is needed, write nothing (the evidence of the time away stays) until the
 *   user has chosen on the session screen;
 * - N1: store automatic crossings at zero, so Home and History show the
 *   real state even when the session screen is closed;
 * - 3e: while the session screen is closed, store the crossing at the moment
 *   it happens and play the activity-end alerts (the session screen does
 *   both while it is open, so an alert never plays twice).
 */
export function SessionHeartbeat() {
  const storage = useStorage();
  const { t } = useTranslation();
  const { preferences } = usePreferences();
  // The latest switches and texts, read when an alert plays (no effect restart).
  const onEnd = useRef<(finished: Activity) => void>(() => undefined);
  useEffect(() => {
    onEnd.current = (finished) => {
      alertActivityEnd(preferences, { title: t('ui.session.alert.title'), body: t('ui.session.alert.body', { name: finished.name }) });
    };
  }, [preferences, t]);
  useEffect(() => {
    if (storage.status !== 'ready') return;
    // An object, so the async steps read the current value after cleanup.
    const run = { stopped: false };
    // A function, so the check reads the current value after an await.
    const isStopped = () => run.stopped;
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
          now: sessionNow(active.session.id),
          newId,
        });
        setRecoveryGate(needsRecoveryPrompt(assessment) ? 'pending' : 'clear');
      })();
    }

    // The time of the previous check while the app was running (set when each timer fires, before any await).
    let aliveAt = Date.now();
    const tickAlive = () => {
      const previous = aliveAt;
      aliveAt = Date.now();
      return previous;
    };

    const beat = async (previous: number) => {
      if (recoveryGate() !== 'clear') return;
      const active = await repo.getActive();
      if (run.stopped || !active || recoveryGate() !== 'clear') return;
      const now = sessionNow(active.session.id);
      await storage.storage.saveLastSeen(GUEST, active.session.id, now);
      if (sessionScreenOpen()) return; // the session screen stores crossings and alerts
      await storeCrossing(previous);
      // An activity that reaches zero before the next beat: store it (and alert) at that moment.
      const fresh = await repo.getActive();
      if (isStopped() || !fresh) return;
      const at = crossingAt(fresh.session);
      if (at - now < LAST_SEEN_INTERVAL_MS) {
        window.clearTimeout(crossingTimer);
        crossingTimer = window.setTimeout(() => {
          const previousCheck = tickAlive();
          storeCrossing(previousCheck).catch(() => undefined);
        }, Math.max(0, at - sessionNow(fresh.session.id)) + 50);
      }
    };
    let crossingTimer = 0;
    const alerts = new CrossingAlerts();
    // Store an automatic crossing at zero. Alert only when this write stored it
    // and the end was seen while the app was running (not after sleep or closure).
    const storeCrossing = async (previousLocal: number) => {
      if (isStopped() || sessionScreenOpen() || recoveryGate() !== 'clear' || !sessionOwnership().isOwner()) return;
      const active = await repo.getActive();
      if (isStopped() || !active || sessionScreenOpen()) return;
      // Times of a shared session are in the session's clock (it can differ from this device's clock).
      const now = sessionNow(active.session.id);
      const previous = previousLocal + (now - Date.now());
      const next = advance(active.session, { now, newId });
      if (!crossed(active.session, next)) return;
      // A shared session: the device used last stores the step end; another device waits a few seconds.
      if (!liveBridge().mayStoreCrossing(active.session, crossingAt(active.session))) return;
      // "Live" is decided by the first check that sees this crossing and kept until it is stored.
      const end = crossingAt(active.session);
      const key = crossingKey(active.session.id, active.session.visits.length, active.session.currentIndex, end);
      alerts.observe(key, end, now, previous);
      const finished = active.session.plan.activities[active.session.currentIndex];
      // A commit from another screen or tab wins; a stale write is rejected by storage.
      const result = await commitResult(repo, active, { ok: true, session: next });
      if (result.ok) {
        sessionOwnership().announceChange();
        liveBridge().afterCommit(result.stored.session);
      }
      if (result.ok && alerts.stored(key) && finished && !isStopped()) onEnd.current(finished);
    };
    const timer = window.setInterval(() => {
      const previous = tickAlive();
      beat(previous).catch(() => undefined);
    }, LAST_SEEN_INTERVAL_MS);
    // Review nit N2: when the session screen closes, check at once (not up to 5 s later).
    const stopApplied = onLiveApplied(() => {
      const previous = tickAlive();
      beat(previous).catch(() => undefined);
    });
    const stopListening = onSessionScreenClosed(() => {
      const previous = tickAlive();
      beat(previous).catch(() => undefined);
    });
    return () => {
      run.stopped = true;
      stopListening();
      stopApplied();
      window.clearInterval(timer);
      window.clearTimeout(crossingTimer);
    };
  }, [storage]);
  return null;
}
