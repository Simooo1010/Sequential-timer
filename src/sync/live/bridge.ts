import type { Session } from '../../domain/schema';

/**
 * Connection between the timer code and the shared-session engine. Without a
 * signed-in, syncing account nothing is registered, and every function here
 * behaves exactly like the timer did before shared sessions existed.
 */
export interface LiveBridge {
  /** The clock to use for this session on this device (epoch ms). */
  sessionNow(sessionId: string | null): number;
  /** After every stored change of the active session. */
  afterCommit(session: Session): void;
  /** May this device store the step end now (the device used last does; others wait a few seconds)? */
  mayStoreCrossing(session: Session, crossingAt: number): boolean;
}

const none: LiveBridge = {
  sessionNow: () => Date.now(),
  afterCommit: () => undefined,
  mayStoreCrossing: () => true,
};

let current: LiveBridge = none;

export function registerLiveBridge(next: LiveBridge | null): void {
  current = next ?? none;
}

export function liveBridge(): LiveBridge {
  return current;
}

/** The time to give the engine for the active session. Equals Date.now() unless the session is shared from a device with a different clock. */
export function sessionNow(sessionId: string | null): number {
  return current.sessionNow(sessionId);
}

const appliedListeners = new Set<() => void>();
/** Subscribe to "the cloud changed the local active session": screens load it again. */
export function onLiveApplied(listener: () => void): () => void {
  appliedListeners.add(listener);
  return () => {
    appliedListeners.delete(listener);
  };
}
export function emitLiveApplied(): void {
  for (const l of appliedListeners) l();
}
