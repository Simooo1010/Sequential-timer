/**
 * History view model (mockups 8a and 8b). Pure functions.
 * - Per activity: planned time, actual unpaused time over all visits, and a
 *   status: completed (a visit reached zero), skipped (skipped and never
 *   completed), or not finished (the session ended before it finished).
 * - "Save as sequence" copies the original plan snapshot, not the actual times.
 */
import { sequenceSchema, SCHEMA_VERSION, type Activity, type Sequence, type Session } from '../../domain/schema';
import { completedActivityCount, sessionBreakMs, sessionFocusMs, workActivityCount } from '../../engine/stats';
import { activityActualMs } from '../../engine/view';

export type ActivityStatus = 'completed' | 'skipped' | 'not-finished';

export interface ActivityRow {
  activity: Activity;
  plannedMs: number;
  actualMs: number;
  status: ActivityStatus;
}

export interface SessionSummary {
  focusMs: number;
  breakMs: number;
  /** Total unpaused time (focus + break). */
  actualMs: number;
  plannedMs: number;
  /** Completed work activities and the number of work activities (breaks are not counted). */
  completed: number;
  total: number;
  endedEarly: boolean;
}

export function activityStatus(s: Session, activityId: string): ActivityStatus {
  const visits = s.visits.filter((v) => v.activityId === activityId);
  if (visits.some((v) => v.outcome === 'completed')) return 'completed';
  if (visits.some((v) => v.outcome === 'skipped')) return 'skipped';
  return 'not-finished';
}

export function activityRows(s: Session): ActivityRow[] {
  const at = s.endedAt ?? s.updatedAt;
  return s.plan.activities.map((activity) => ({
    activity,
    plannedMs: activity.durationSeconds * 1000,
    actualMs: activityActualMs(s, activity.id, at),
    status: activityStatus(s, activity.id),
  }));
}

export function sessionSummary(s: Session): SessionSummary {
  const focusMs = sessionFocusMs(s);
  const breakMs = sessionBreakMs(s);
  return {
    focusMs,
    breakMs,
    actualMs: focusMs + breakMs,
    plannedMs: s.plan.activities.reduce((sum, a) => sum + a.durationSeconds * 1000, 0),
    completed: completedActivityCount(s),
    total: workActivityCount(s),
    endedEarly: s.state === 'ended-early',
  };
}

/**
 * Build a new saved sequence from a past session's plan snapshot. Activities
 * get new IDs, so the sequence never shares identity with the session.
 * Returns null when the title is not valid (1-120 characters, one line).
 */
export function sequenceFromSession(s: Session, title: string, now: number, newId: () => string): Sequence | null {
  const candidate = {
    schemaVersion: SCHEMA_VERSION,
    id: newId(),
    title: title.trim(),
    activities: s.plan.activities.map((a) => ({ ...a, id: newId() })),
    transitionMode: s.plan.transitionMode,
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
  const parsed = sequenceSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
