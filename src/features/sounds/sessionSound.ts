import type { ActivityKind } from './soundPrefs';

/** The parts of a session view that decide the background sound. */
export interface SoundView {
  phase: 'focus' | 'handoff' | 'waiting' | 'completed' | 'ended-early';
  paused: boolean;
  current: { kind: ActivityKind };
  next: { kind: ActivityKind } | null;
}

/**
 * Which kind of sound should play now. null is silence:
 * paused, waiting for the user, or finished. At a hand-off the sound of the
 * next activity starts, so work and break cross-fade on the phase change.
 */
export function soundKindFor(view: SoundView | null): ActivityKind | null {
  if (!view || view.paused) return null;
  if (view.phase === 'focus') return view.current.kind;
  if (view.phase === 'handoff') return (view.next ?? view.current).kind;
  return null;
}
