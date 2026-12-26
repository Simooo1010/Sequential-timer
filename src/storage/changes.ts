import type { Namespace } from './namespace';

/**
 * A tiny signal: "a record of this namespace was written by the user (not by sync)".
 * Sync listens to it to upload soon after a change, instead of waiting for the
 * next timer. The signal carries no data and never throws.
 */
type Listener = (ns: Namespace) => void;
const listeners = new Set<Listener>();

export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitLocalChange(ns: Namespace): void {
  for (const l of listeners) {
    try {
      l(ns);
    } catch {
      /* a listener must never break a write */
    }
  }
}
