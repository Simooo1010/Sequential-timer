import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { GUEST } from '../storage';
import { currentRuntime } from '../platform/runtime';
import { LAST_SEEN_INTERVAL_MS } from '../features/session/sessionModel';
import { recoveryGate } from './recoveryGate';
import { sessionOwnership } from './sessionOwnership';
import { sessionNow } from '../sync/live/bridge';
import { useStorage } from './StorageContext';

/**
 * Protection against losing a running session (task: no session or data loss).
 * It does not change the session screen. It adds, app-wide:
 * - a "last seen" save when the page is hidden or closed (not only every 5 s),
 *   so a reload right after a change has a precise recovery time;
 * - a warning before the page is closed or reloaded while a session runs
 *   (web only; the desktop app has its own window);
 * - a read-only notice, with a "Take control" button, when another tab owns
 *   the session.
 */
export function SessionProtection() {
  const storage = useStorage();
  const { t } = useTranslation();
  const ownership = sessionOwnership();
  const owner = useSyncExternalStore(
    (l) => ownership.subscribe(l),
    () => ownership.isOwner(),
  );
  const [active, setActive] = useState<{ id: string; running: boolean } | null>(null);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const refresh = useCallback(async () => {
    if (storage.status !== 'ready') return;
    const stored = await storage.store.sessions.getActive().catch(() => null);
    setActive(stored ? { id: stored.session.id, running: stored.session.state === 'running' } : null);
  }, [storage]);

  useEffect(() => {
    if (storage.status !== 'ready') return;
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), LAST_SEEN_INTERVAL_MS);
    const stop = ownership.onRemoteChange(() => void refresh());
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      stop();
    };
  }, [storage, ownership, refresh]);

  useEffect(() => {
    if (storage.status !== 'ready') return;
    const saveNow = () => {
      const a = activeRef.current;
      if (!a || recoveryGate() !== 'clear' || !ownership.isOwner()) return;
      storage.storage.saveLastSeen(GUEST, a.id, sessionNow(a.id)).catch(() => undefined);
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    const onPageHide = () => {
      saveNow();
      ownership.release();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (currentRuntime() === 'tauri' || !activeRef.current?.running) return;
      event.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [storage, ownership]);

  if (owner || !active) return null;
  return (
    <div className="ban warn" role="status" style={{ position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 50 }}>
      <p>{t('ui.session.otherTab')}</p>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          ownership.takeControl();
        }}
      >
        {t('ui.session.takeControl')}
      </button>
    </div>
  );
}
