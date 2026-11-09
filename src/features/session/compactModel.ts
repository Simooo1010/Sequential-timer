/**
 * Compact view model (build step 4b). Pure: maps the engine view to the few
 * things the small always-on-top window shows.
 */
import type { Activity } from '../../domain/schema';
import { countdownSeconds, type SessionView } from '../../engine/view';

export type CompactState =
  | { kind: 'running' | 'paused'; name: string; activityKind: Activity['kind']; seconds: number }
  | { kind: 'waiting'; name: string; activityKind: Activity['kind'] }
  | { kind: 'finished' };

export function compactState(view: SessionView): CompactState {
  if (view.phase === 'completed' || view.phase === 'ended-early') return { kind: 'finished' };
  const base = { name: view.current.name, activityKind: view.current.kind };
  // Manual mode at zero, after Skip, or a revisit: the next choice needs the full app.
  if (view.phase === 'waiting') return { kind: 'waiting', ...base };
  // Focus and the automatic handoff both count down the current activity.
  return { kind: view.paused ? 'paused' : 'running', ...base, seconds: countdownSeconds(view.remainingMs) };
}
