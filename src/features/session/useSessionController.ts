import { useCallback, useEffect, useRef, useState } from 'react';
import { isActive, type Activity, type Session } from '../../domain/schema';
import { advance, type EngineContext, type EngineResult } from '../../engine/session';
import { applyRecovery, assessRecovery, type RecoveryAssessment, type RecoveryChoice } from '../../engine/recovery';
import { viewSession, type SessionView } from '../../engine/view';
import { GUEST, StorageError, commitResult, type VersionedSession } from '../../storage';
import { useStorage } from '../../app/StorageContext';
import { LAST_SEEN_INTERVAL_MS, crossed, crossingAt, isStorageFullError, needsRecoveryPrompt, recoveryReference } from './sessionModel';
import { sessionOwnership } from '../../app/sessionOwnership';
import { recoveryGate, setRecoveryGate } from '../../app/recoveryGate';
import { CrossingAlerts, crossingKey } from './alerts';
import { markSessionScreenOpen } from '../../app/sessionScreenOpen';
import { liveBridge, onLiveApplied, sessionNow } from '../../sync/live/bridge';

const TICK_MS = 250;
const newId = () => crypto.randomUUID();
const ctxAt = (now: number): EngineContext => ({ now, newId });

export type ControllerState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error' }
  | { status: 'ready'; stored: VersionedSession; view: SessionView; recovery: RecoveryAssessment | null; error: 'command' | 'stale' | 'full' | null };

/**
 * Drives the active session screen. "Store first, then show" (SPEC 5.4):
 * every change, including automatic crossings at zero, is committed before
 * the screen shows it. While the screen is open it saves the "last seen" time
 * every few seconds; on open it checks whether recovery is needed.
 */
export function useSessionController(onActivityEnd?: (finished: Activity) => void) {
  const storage = useStorage();
  const [state, setState] = useState<ControllerState>({ status: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const storedRef = useRef<VersionedSession | null>(null);
  const onEndRef = useRef(onActivityEnd);
  useEffect(() => {
    onEndRef.current = onActivityEnd;
  }, [onActivityEnd]);
  // While this screen is open, it (not the app-wide heartbeat) stores crossings and alerts.
  useEffect(() => markSessionScreenOpen(), []);

  // Another tab stored a change: load the session again.
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(
    () =>
      sessionOwnership().onRemoteChange(() => {
        setReloadKey((k) => k + 1);
      }),
    [],
  );
  // The cloud changed the session (another device): load it again.
  useEffect(
    () =>
      onLiveApplied(() => {
        setReloadKey((k) => k + 1);
      }),
    [],
  );

  // Load the active session and decide about recovery.
  useEffect(() => {
    if (storage.status !== 'ready') return;
    let cancelled = false;
    const repo = storage.store.sessions;
    const load = async (): Promise<ControllerState> => {
      const stored = await repo.getActive();
      if (!stored) {
        // The session shown here ended (for example on another device): show how it ended.
        const previous = storedRef.current;
        const finished = previous ? await repo.get(previous.session.id).catch(() => null) : null;
        if (previous && finished && !isActive(finished.state)) {
          return { status: 'ready', stored: { session: finished, rev: previous.rev }, view: viewSession(finished, ctxAt(sessionNow(finished.id))), recovery: null, error: null };
        }
        return { status: 'none' };
      }
      const at = sessionNow(stored.session.id);
      const lastSeen = await storage.storage.lastSeen(GUEST, stored.session.id);
      const assessment = assessRecovery(stored.session, recoveryReference(stored.session, lastSeen), ctxAt(at));
      const needsChoice = needsRecoveryPrompt(assessment);
      // Keep the app-wide gate closed while a recovery choice is open (no last-seen writes).
      if (needsChoice) setRecoveryGate('pending');
      else if (recoveryGate() === 'unknown') setRecoveryGate('clear');
      return {
        status: 'ready',
        stored,
        view: viewSession(stored.session, ctxAt(at)),
        recovery: needsChoice ? assessment : null,
        error: null,
      };
    };
    load().then(
      (next) => {
        if (cancelled) return;
        if (next.status === 'ready') {
          storedRef.current = next.stored;
          setNow(sessionNow(next.stored.session.id));
        }
        setState(next);
      },
      () => {
        if (!cancelled) setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [storage, reloadKey]);

  const ready = state.status === 'ready' ? state : null;
  const waitingForRecovery = ready?.recovery != null;
  const sessionId = ready?.stored.session.id ?? null;

  // Save "last seen" regularly while the screen is open (recovery reference after closure).
  useEffect(() => {
    if (!sessionId || storage.status !== 'ready' || waitingForRecovery) return;
    const save = () => {
      if (recoveryGate() !== 'clear') return;
      storage.storage.saveLastSeen(GUEST, sessionId, sessionNow(sessionId)).catch(() => undefined);
    };
    save();
    const timer = window.setInterval(save, LAST_SEEN_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [sessionId, storage, waitingForRecovery]);

  /** Commit a computed next session; show it only after the commit. */
  const commit = useCallback(
    async (compute: (s: Session, ctx: EngineContext) => EngineResult, afterStored?: () => void) => {
      const base = storedRef.current;
      if (!base || storage.status !== 'ready' || busy.current) return;
      // Another tab controls the session: this tab is read-only.
      if (!sessionOwnership().isOwner()) return;
      busy.current = true;
      const at = sessionNow(base.session.id);
      try {
        const result = await commitResult(storage.store.sessions, base, compute(base.session, ctxAt(at)));
        if (!result.ok) {
          setState((s) => (s.status === 'ready' ? { ...s, error: 'command' } : s));
          return;
        }
        storedRef.current = result.stored;
        sessionOwnership().announceChange();
        liveBridge().afterCommit(result.stored.session);
        afterStored?.();
        const stamp = sessionNow(base.session.id);
        setNow(stamp);
        setState({ status: 'ready', stored: result.stored, view: viewSession(result.stored.session, ctxAt(stamp)), recovery: null, error: null });
      } catch (error) {
        if (error instanceof StorageError && (error.code === 'stale-session' || error.code === 'session-already-ended' || error.code === 'not-active-session')) {
          // Another tab changed the session: show the saved state.
          const fresh = await storage.store.sessions.getActive().catch(() => null);
          const finished = fresh ? null : await storage.store.sessions.get(base.session.id).catch(() => null);
          if (fresh) {
            storedRef.current = fresh;
            setState({ status: 'ready', stored: fresh, view: viewSession(fresh.session, ctxAt(sessionNow(fresh.session.id))), recovery: null, error: 'stale' });
          } else if (finished) {
            const view = viewSession(finished, ctxAt(sessionNow(finished.id)));
            setState({ status: 'ready', stored: { session: finished, rev: base.rev }, view, recovery: null, error: 'stale' });
          } else {
            setState({ status: 'none' });
          }
        } else {
          const kind = isStorageFullError(error) ? 'full' : 'command';
          setState((s) => (s.status === 'ready' ? { ...s, error: kind } : s));
        }
      } finally {
        busy.current = false;
      }
    },
    [storage],
  );

  // Clock tick: the countdown is derived from elapsed time, never from tick counts.
  // An automatic crossing at zero is stored like a command before it is shown.
  useEffect(() => {
    if (!sessionId || waitingForRecovery) return;
    // The time of the previous check: the end is seen "live" only while the screen keeps running.
    let lastTick = sessionNow(sessionId);
    const alerts = new CrossingAlerts();
    const timer = window.setInterval(() => {
      const at = sessionNow(sessionId);
      const previousTick = lastTick;
      lastTick = at;
      setNow(at);
      const base = storedRef.current;
      // A shared session: the device used last stores the step end. Another device waits a few seconds.
      if (base && crossed(base.session, advance(base.session, ctxAt(at))) && liveBridge().mayStoreCrossing(base.session, crossingAt(base.session))) {
        // "Live" is decided by the first tick that sees this crossing and kept until it is stored.
        const end = crossingAt(base.session);
        const key = crossingKey(base.session.id, base.session.visits.length, base.session.currentIndex, end);
        alerts.observe(key, end, at, previousTick);
        const finished = base.session.plan.activities[base.session.currentIndex];
        void commit(
          (s, ctx) => ({ ok: true, session: advance(s, ctx) }),
          () => {
            if (alerts.stored(key) && finished) onEndRef.current?.(finished);
          },
        );
      }
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [sessionId, waitingForRecovery, commit]);

  // Until a crossing is stored, show the stored session just before its zero,
  // so no unstored change is shown (store first, then show).
  let current: SessionView | null = null;
  if (ready && !ready.recovery) {
    const live = viewSession(ready.stored.session, ctxAt(now));
    // The device that stores the step end shows the stored state just before zero; another device of a shared session shows the live time.
    current = crossed(ready.stored.session, live.session) && liveBridge().mayStoreCrossing(ready.stored.session, crossingAt(ready.stored.session))
      ? viewSession(ready.stored.session, ctxAt(Math.min(now, crossingAt(ready.stored.session) - 1)))
      : live;
  }

  const recover = useCallback(
    (choice: RecoveryChoice) => {
      const assessment = ready?.recovery;
      if (!assessment || assessment.kind !== 'choice') return;
      void commit(
        (s, ctx) => ({ ok: true, session: applyRecovery(s, assessment.referenceAt, choice, ctx) }),
        () => {
          setRecoveryGate('clear');
        },
      );
    },
    [ready, commit],
  );

  const effective: ControllerState = storage.status === 'error' ? { status: 'error' } : state;
  return { state: effective, view: current ?? ready?.view ?? null, now, commit, recover };
}
