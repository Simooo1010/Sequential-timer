/**
 * App-wide flag: is a session screen open? (sub-step 3e)
 * While it is open, the session screen stores automatic crossings at zero
 * and plays the activity-end alerts. While it is closed (Home, History,
 * Settings), the app-wide heartbeat does it. So exactly one place stores a
 * crossing and alerts, and an alert is never played twice.
 * A counter, not a boolean: React StrictMode mounts effects twice in development.
 */
let open = 0;
const closeListeners = new Set<() => void>();

export function sessionScreenOpen(): boolean {
  return open > 0;
}

/** Call on mount; call the returned function on unmount. */
export function markSessionScreenOpen(): () => void {
  open += 1;
  return () => {
    open = Math.max(0, open - 1);
    if (open === 0) for (const listener of closeListeners) listener();
  };
}

/** Called when the last session screen closes (the heartbeat then takes over at once). */
export function onSessionScreenClosed(listener: () => void): () => void {
  closeListeners.add(listener);
  return () => {
    closeListeners.delete(listener);
  };
}
