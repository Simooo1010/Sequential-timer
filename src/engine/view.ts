/**
 * Derived, display-ready state of a session at a given time (a view model for
 * step 3 screens). Pure: no clock, no I/O.
 */
import type { Activity, Session, WaitReason } from '../domain/schema';
import { advance, currentActivity, currentVisit, visitElapsedMs, visitRemainingMs, type EngineContext } from './session';

/** Automatic mode shows the handoff in the last ten seconds when a next activity exists. */
export const HANDOFF_MS = 10_000;

export type Phase = 'focus' | 'handoff' | 'waiting' | 'completed' | 'ended-early';

export interface HandoffInfo {
  finished: {
    activity: Activity;
    plannedSeconds: number;
    /**
     * Actual unpaused time on this activity in this session, summed over all
     * its visits (a restarted activity shows more than its planned time).
     * Pending owner confirmation that "actual time" means this total.
     */
    actualMs: number;
    status: 'in-progress' | 'completed' | 'skipped';
  };
  next: Activity | null;
}

export interface SessionView {
  session: Session;
  phase: Phase;
  paused: boolean;
  waitReason: WaitReason | null;
  current: Activity;
  previous: Activity | null;
  next: Activity | null;
  /** Remaining time of the current visit (0 while waiting). */
  remainingMs: number;
  /** Unpaused time of the current visit. */
  visitElapsedMs: number;
  handoff: HandoffInfo | null;
}

/** Countdown display: round up, so 00:00 shows only at the real zero. */
export function countdownSeconds(remainingMs: number): number {
  return Math.ceil(Math.max(0, remainingMs) / 1000);
}

/** Elapsed display: round down, so countdown + elapsed equals the allotted time. */
export function elapsedSeconds(elapsedMs: number): number {
  return Math.floor(Math.max(0, elapsedMs) / 1000);
}

/** Format whole seconds as m:ss, or h:mm:ss from one hour. */
export function formatClock(totalSeconds: number): string {
  const t = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function activityActualMs(s: Session, activityId: string, now: number): number {
  return s.visits.filter((v) => v.activityId === activityId).reduce((sum, v) => sum + visitElapsedMs(v, now), 0);
}

export function viewSession(session: Session, ctx: EngineContext): SessionView {
  const s = advance(session, ctx);
  const now = ctx.now;
  const current = currentActivity(s);
  const previous = s.plan.activities[s.currentIndex - 1] ?? null;
  const next = s.plan.activities[s.currentIndex + 1] ?? null;
  const v = currentVisit(s);
  const remainingMs = v ? visitRemainingMs(v, now) : 0;
  const elapsed = v ? Math.min(v.allottedMs, visitElapsedMs(v, now)) : 0;

  let phase: Phase;
  let handoff: HandoffInfo | null = null;
  const finishedInfo = (status: HandoffInfo['finished']['status']): HandoffInfo => ({
    finished: {
      activity: current,
      plannedSeconds: current.durationSeconds,
      actualMs: activityActualMs(s, current.id, now),
      status,
    },
    next,
  });

  if (s.state === 'completed' || s.state === 'ended-early') {
    phase = s.state;
  } else if (s.state === 'waiting') {
    phase = 'waiting';
    if (s.waitReason === 'finished') handoff = finishedInfo('completed');
    if (s.waitReason === 'skipped') handoff = finishedInfo('skipped');
  } else if (s.plan.transitionMode === 'automatic' && next !== null && remainingMs <= HANDOFF_MS) {
    // Includes short activities (10 s or less), which enter the handoff at once.
    phase = 'handoff';
    handoff = finishedInfo('in-progress');
  } else {
    phase = 'focus';
  }

  return {
    session: s,
    phase,
    paused: s.state === 'paused',
    waitReason: s.waitReason,
    current,
    previous,
    next,
    remainingMs,
    visitElapsedMs: elapsed,
    handoff,
  };
}
