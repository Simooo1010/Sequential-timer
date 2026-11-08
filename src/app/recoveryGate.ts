/**
 * App-wide recovery gate (review blocker B2, PR #25). After the app opens,
 * the stored "last seen" time is the evidence for "time away". Nothing may
 * overwrite it until the recovery check has run and, when a choice is needed,
 * until the user has chosen. Then the heartbeat may write again.
 *
 * - 'unknown': the start-up check has not run yet: do not write.
 * - 'pending': a recovery choice is needed: do not write.
 * - 'clear': no choice needed, or the choice is stored: writing is allowed.
 */
export type RecoveryGateState = 'unknown' | 'pending' | 'clear';

let state: RecoveryGateState = 'unknown';
const listeners = new Set<() => void>();

export function recoveryGate(): RecoveryGateState {
  return state;
}

export function setRecoveryGate(next: RecoveryGateState): void {
  if (state === next) return;
  state = next;
  for (const listener of listeners) listener();
}

export function subscribeRecoveryGate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tests only: reset to the start-up state. */
export function resetRecoveryGateForTests(): void {
  state = 'unknown';
}
