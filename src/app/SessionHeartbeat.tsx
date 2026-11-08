import { useEffect } from 'react';
import { GUEST } from '../storage';
import { LAST_SEEN_INTERVAL_MS } from '../features/session/sessionModel';
import { useStorage } from './StorageContext';

/**
 * Saves the "last seen" time of the active session every few seconds while
 * the app is open on ANY screen (review blocker B1, PR #25). Recovery after
 * closure uses this time; time spent on Home or History with the app open is
 * therefore never treated as "time away".
 */
export function SessionHeartbeat() {
  const storage = useStorage();
  useEffect(() => {
    if (storage.status !== 'ready') return;
    let stopped = false;
    const beat = () => {
      storage.store.sessions
        .getActive()
        .then((active) => {
          if (stopped || !active) return;
          return storage.storage.saveLastSeen(GUEST, active.session.id, Date.now());
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(beat, LAST_SEEN_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [storage]);
  return null;
}
