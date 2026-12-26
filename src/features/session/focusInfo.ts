/**
 * Time details for the Focus screen. Pure: the caller passes the wall clock.
 * End times are "now + time left", so they move on their own while the session
 * is paused (the clock runs, the time left does not) and when time is added.
 */

export interface FocusTimes {
  /** Wall-clock end of the current activity (ms since epoch). */
  activityEndAt: number;
  /** Wall-clock end of the whole session. */
  sessionEndAt: number;
}

export function focusTimes(nowMs: number, activityRemainingMs: number, sessionRemainingMs: number): FocusTimes {
  return {
    activityEndAt: nowMs + Math.max(0, activityRemainingMs),
    sessionEndAt: nowMs + Math.max(0, sessionRemainingMs),
  };
}

export { formatClock } from '../format';

/** Time left in the session: "45 min", "1 h 05 min". */
export function formatLeft(ms: number): string {
  const minutes = Math.ceil(Math.max(0, ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
