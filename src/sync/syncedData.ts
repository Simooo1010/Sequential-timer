import { useSyncExternalStore } from 'react';

/**
 * A counter that goes up when sync wrote plans or history from another device.
 * Screens that list them add it to their load effect, so a change shows up
 * while the screen is open, without a reload.
 */
let version = 0;
const listeners = new Set<() => void>();

export function bumpSyncedData(): void {
  version++;
  for (const l of listeners) l();
}

export function useSyncedDataVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => version,
  );
}
