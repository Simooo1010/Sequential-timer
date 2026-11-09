/**
 * Editing upcoming activities during a session (sub-step 3f; SPEC 5.1, 5.4;
 * owner decision 2026-11-06). Pure functions: each one reads the latest
 * stored session and returns the new list of activities after the current
 * one, for `editUpcoming` (src/engine/session.ts), or null when the change is
 * not possible any more (for example the activity is no longer upcoming).
 *
 * Rules:
 * - Only activities after the current one are upcoming. The current activity
 *   and the activities before it do not change.
 * - An upcoming activity that already has a visit (the user went back past
 *   it) is "done": it can be moved, but not edited or removed, so a completed
 *   or skipped visit keeps its name and planned time in history.
 * - Operations work by activity ID, so a crossing at zero between the click
 *   and the store does not change the wrong activity.
 */
import { LIMITS, type Activity, type Session } from '../../domain/schema';

export interface UpcomingItem {
  activity: Activity;
  /** Position in the whole plan, from 0. */
  index: number;
  /** True when the activity already has a visit in this session. */
  done: boolean;
}

function hasVisit(s: Session, id: string): boolean {
  return s.visits.some((v) => v.activityId === id);
}

export function upcomingOf(s: Session): UpcomingItem[] {
  return s.plan.activities
    .map((activity, index) => ({ activity, index, done: hasVisit(s, activity.id) }))
    .filter((item) => item.index > s.currentIndex);
}

function upcomingList(s: Session): Activity[] {
  return s.plan.activities.slice(s.currentIndex + 1);
}

export function canAddUpcoming(s: Session): boolean {
  return s.plan.activities.length < LIMITS.maxActivities;
}

/** Move an upcoming activity by one place inside the upcoming list. */
export function moveUpcoming(s: Session, id: string, delta: -1 | 1): Activity[] | null {
  const list = upcomingList(s);
  const from = list.findIndex((a) => a.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return null;
  const [item] = list.splice(from, 1);
  if (!item) return null;
  list.splice(to, 0, item);
  return list;
}

/** Replace an upcoming activity (same ID). Not allowed for a done activity. */
export function replaceUpcoming(s: Session, activity: Activity): Activity[] | null {
  const list = upcomingList(s);
  const i = list.findIndex((a) => a.id === activity.id);
  if (i < 0 || hasVisit(s, activity.id)) return null;
  list[i] = activity;
  return list;
}

/** Remove an upcoming activity. Not allowed for a done activity. */
export function removeUpcoming(s: Session, id: string): { list: Activity[]; removed: Activity; at: number } | null {
  const list = upcomingList(s);
  const at = list.findIndex((a) => a.id === id);
  const removed = list[at];
  if (at < 0 || !removed || hasVisit(s, id)) return null;
  list.splice(at, 1);
  return { list, removed, at };
}

/**
 * Add an activity to the upcoming list, at position `at` inside it (default:
 * the end). Used for Add and for Undo of a removal.
 */
export function insertUpcoming(s: Session, activity: Activity, at?: number): Activity[] | null {
  if (!canAddUpcoming(s) || s.plan.activities.some((a) => a.id === activity.id)) return null;
  const list = upcomingList(s);
  list.splice(Math.min(at ?? list.length, list.length), 0, activity);
  return list;
}
