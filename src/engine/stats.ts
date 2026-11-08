/**
 * Dashboard math (docs/SPEC.md sections 5.2 and 5.4). Pure functions.
 * - Focus time: actual unpaused time on work activities; breaks are excluded.
 * - Completed activities: distinct work (focus) activities with at least one
 *   visit that reached zero. Breaks and skipped visits do not count (owner
 *   decision, 2026-11-08).
 * - Completed session: reached its end without ending early, even if some
 *   activities were skipped. Ended-early sessions stay in history but do not count.
 */
import type { Session } from '../domain/schema';
import { visitElapsedMs } from './session';

export function sessionFocusMs(s: Session, now?: number): number {
  return s.visits
    .filter((v) => v.kind === 'work')
    .reduce((sum, v) => sum + Math.min(v.allottedMs, now === undefined ? v.elapsedMs : visitElapsedMs(v, now)), 0);
}

export function sessionBreakMs(s: Session, now?: number): number {
  return s.visits
    .filter((v) => v.kind === 'break')
    .reduce((sum, v) => sum + Math.min(v.allottedMs, now === undefined ? v.elapsedMs : visitElapsedMs(v, now)), 0);
}

export function completedActivityCount(s: Session): number {
  return new Set(s.visits.filter((v) => v.kind === 'work' && v.outcome === 'completed').map((v) => v.activityId)).size;
}

/** Number of work (focus) activities in the session plan: the "of N" for completed activities. */
export function workActivityCount(s: Session): number {
  return s.plan.activities.filter((a) => a.kind === 'work').length;
}

export function skippedActivityCount(s: Session): number {
  const completed = new Set(s.visits.filter((v) => v.outcome === 'completed').map((v) => v.activityId));
  return new Set(s.visits.filter((v) => v.outcome === 'skipped' && !completed.has(v.activityId)).map((v) => v.activityId))
    .size;
}

export function isCompletedSession(s: Session): boolean {
  return s.state === 'completed';
}

export interface DashboardTotals {
  focusMs: number;
  completedSessions: number;
  completedActivities: number;
}

/** Totals over finished sessions (completed or ended early). Active sessions are left out. */
export function dashboardTotals(sessions: readonly Session[]): DashboardTotals {
  return sessions.filter((s) => s.state === 'completed' || s.state === 'ended-early').reduce<DashboardTotals>(
    (t, s) => ({
      focusMs: t.focusMs + sessionFocusMs(s),
      completedSessions: t.completedSessions + (isCompletedSession(s) ? 1 : 0),
      completedActivities: t.completedActivities + completedActivityCount(s),
    }),
    { focusMs: 0, completedSessions: 0, completedActivities: 0 },
  );
}

/** Local calendar date as YYYY-MM-DD, in the device time zone. */
export function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local date of the Monday that starts the week of `ms`. */
export function localWeekKey(ms: number): string {
  const d = new Date(ms);
  const daysSinceMonday = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysSinceMonday, 12);
  return localDateKey(monday.getTime());
}

/**
 * Focus time grouped by a date key. Each visit counts on the local date it
 * started (a visit that crosses midnight is not split).
 */
export function focusByPeriod(
  sessions: readonly Session[],
  keyOf: (ms: number) => string = localDateKey,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    for (const v of s.visits) {
      if (v.kind !== 'work') continue;
      const key = keyOf(v.startedAt);
      out.set(key, (out.get(key) ?? 0) + Math.min(v.allottedMs, v.elapsedMs));
    }
  }
  return out;
}
