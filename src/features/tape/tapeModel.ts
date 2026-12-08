/**
 * Tape model (Tape UI, build step 1). Pure functions: a duration is a block and
 * its width is its length (design spec B1.1).
 */
import type { Activity, Session } from '../../domain/schema';

export type TapeBlockState = 'done' | 'current' | 'upcoming' | 'selected' | 'skipped';

export interface TapeBlockData {
  id: string;
  name: string;
  seconds: number;
  kind: Activity['kind'];
  state: TapeBlockState;
}

/** Share of one activity that has passed, from 0 to 1. Zero length counts as done. */
export function elapsedFraction(elapsedMs: number, allottedMs: number): number {
  if (allottedMs <= 0) return 1;
  return Math.min(1, Math.max(0, elapsedMs / allottedMs));
}

/** Playhead position over the whole tape, from 0 to 1, from the current block and its progress. */
export function playheadFraction(blocks: readonly TapeBlockData[], currentIndex: number, currentFraction: number): number {
  const total = blocks.reduce((sum, b) => sum + b.seconds, 0);
  if (total <= 0) return 0;
  let before = 0;
  for (let i = 0; i < Math.min(currentIndex, blocks.length); i += 1) before += blocks[i]?.seconds ?? 0;
  const here = (blocks[currentIndex]?.seconds ?? 0) * Math.min(1, Math.max(0, currentFraction));
  return Math.min(1, (before + here) / total);
}

/** Blocks for a running session: done, current, upcoming, or skipped (by the latest visit of each activity). */
export function sessionBlocks(session: Session): TapeBlockData[] {
  return session.plan.activities.map((a, i) => {
    const visits = session.visits.filter((v) => v.activityId === a.id);
    const last = visits[visits.length - 1];
    let state: TapeBlockState = 'upcoming';
    if (i === session.currentIndex) state = 'current';
    else if (last?.outcome === 'skipped') state = 'skipped';
    else if (last?.outcome === 'completed') state = 'done';
    else if (i < session.currentIndex) state = 'done';
    return { id: a.id, name: a.name, seconds: a.durationSeconds, kind: a.kind, state };
  });
}

/** Time left in the whole session: the current visit plus every activity after it. */
export function sessionRemainingMs(session: Session, currentRemainingMs: number): number {
  const after = session.plan.activities.slice(session.currentIndex + 1).reduce((sum, a) => sum + a.durationSeconds * 1000, 0);
  return Math.max(0, currentRemainingMs) + after;
}

/**
 * Blocks for a finished session: completed = done (ink), skipped = struck,
 * and an activity that was interrupted or never reached (ended early) = outline.
 */
export function finishedBlocks(session: Session): TapeBlockData[] {
  return session.plan.activities.map((a) => {
    const visits = session.visits.filter((v) => v.activityId === a.id);
    const last = visits[visits.length - 1];
    const state: TapeBlockState = last?.outcome === 'completed' ? 'done' : last?.outcome === 'skipped' ? 'skipped' : 'upcoming';
    return { id: a.id, name: a.name, seconds: a.durationSeconds, kind: a.kind, state };
  });
}
