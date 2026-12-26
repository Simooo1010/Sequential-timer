/**
 * History view model (mockups 8a and 8b). Pure functions.
 * - Per activity: planned time, actual unpaused time over all visits, and a
 *   status: completed (a visit reached zero), skipped (skipped and never
 *   completed), or not finished (the session ended before it finished).
 * - "Save as sequence" copies the original plan snapshot, not the actual times.
 */
import {
  LIMITS,
  noteSchema,
  planSnapshotSchema,
  sequenceSchema,
  sessionSchema,
  SCHEMA_VERSION,
  type Activity,
  type Sequence,
  type Session,
} from '../../domain/schema';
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

/* ---- Editing a finished session ------------------------------------------------
 * Rules (one simple model):
 * - A step's actual time and status can be changed. Start and end of the whole
 *   session can be changed. The steps must fit inside the session:
 *   the sum of the steps' actual time is at most (end - start). The rest is
 *   pause time.
 * - If any step changed, the timeline is rebuilt: one block per step, in plan
 *   order, from the start time. Otherwise the blocks keep their layout and
 *   move with the start time.
 * - The plan the session came from is never changed.
 */

export interface EditRowInput {
  activityId: string;
  /** Actual unpaused time in whole seconds. */
  actualSeconds: number;
  status: ActivityStatus;
}

export interface SessionEditInput {
  title: string;
  note: string;
  startedAt: number;
  endedAt: number;
  rows: EditRowInput[];
}

export type EditErrorField = 'title' | 'note' | 'time' | 'steps' | `row:${string}`;
export type EditErrors = Partial<Record<EditErrorField, string>>;

/** Starting values for the edit form. */
export function editInputFromSession(s: Session): SessionEditInput {
  const endedAt = s.endedAt ?? s.updatedAt;
  return {
    title: s.plan.title,
    note: s.note ?? '',
    startedAt: s.startedAt,
    endedAt,
    rows: activityRows(s).map((r) => ({
      activityId: r.activity.id,
      actualSeconds: Math.round(r.actualMs / 1000),
      status: r.status,
    })),
  };
}

/**
 * Validate and apply an edit. Returns error message keys (i18n keys under
 * `ui.history.edit.errors`) or the new session.
 */
export function applySessionEdit(
  s: Session,
  input: SessionEditInput,
  now: number,
  newId: () => string,
): { ok: true; session: Session } | { ok: false; errors: EditErrors } {
  const errors: EditErrors = {};
  const title = input.title.trim();
  if (!planSnapshotSchema.shape.title.safeParse(title).success) errors.title = 'title';
  const note = input.note.trim();
  if (!noteSchema.safeParse(note).success) errors.note = 'note';
  if (!Number.isInteger(input.startedAt) || !Number.isInteger(input.endedAt) || input.startedAt < 0) errors.time = 'invalidTime';
  else if (input.endedAt <= input.startedAt) errors.time = 'endBeforeStart';

  const before = editInputFromSession(s);
  let sumMs = 0;
  let rowsChanged = false;
  for (const row of input.rows) {
    const old = before.rows.find((r) => r.activityId === row.activityId);
    if (!old) return { ok: false, errors: { steps: 'invalidTime' } };
    if (!Number.isInteger(row.actualSeconds) || row.actualSeconds < 0 || row.actualSeconds > LIMITS.maxDurationSeconds * 2) {
      errors[`row:${row.activityId}`] = 'badDuration';
    } else if (row.status === 'completed' && row.actualSeconds === 0) {
      errors[`row:${row.activityId}`] = 'completedNeedsTime';
    }
    sumMs += row.actualSeconds * 1000;
    if (row.actualSeconds !== old.actualSeconds || row.status !== old.status) rowsChanged = true;
  }
  if (!errors.time && sumMs > input.endedAt - input.startedAt) errors.steps = 'stepsTooLong';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const timeChanged = input.startedAt !== s.startedAt || input.endedAt !== before.endedAt;
  let visits = s.visits;
  if (rowsChanged) {
    let cursor = input.startedAt;
    visits = [];
    for (const a of s.plan.activities) {
      const row = input.rows.find((r) => r.activityId === a.id);
      if (!row || (row.actualSeconds === 0 && row.status === 'not-finished')) continue;
      const elapsedMs = row.actualSeconds * 1000;
      const old = s.visits.find((v) => v.activityId === a.id);
      visits.push({
        id: old?.id ?? newId(),
        activityId: a.id,
        kind: a.kind,
        allottedMs: Math.max(1, a.durationSeconds * 1000, elapsedMs),
        elapsedMs,
        runStartedAt: null,
        startedAt: cursor,
        endedAt: cursor + elapsedMs,
        outcome: row.status === 'completed' ? 'completed' : row.status === 'skipped' ? 'skipped' : 'interrupted',
      });
      cursor += elapsedMs;
    }
  } else if (input.startedAt !== s.startedAt) {
    const delta = input.startedAt - s.startedAt;
    visits = s.visits.map((v) => ({
      ...v,
      startedAt: Math.max(0, v.startedAt + delta),
      endedAt: v.endedAt === null ? null : Math.max(0, v.endedAt + delta),
    }));
  }

  const changed = rowsChanged || timeChanged || title !== s.plan.title || note !== (s.note ?? '');
  if (!changed) return { ok: true, session: s };
  const original = s.edit?.original ?? {
    title: s.plan.title,
    ...(s.note ? { note: s.note } : {}),
    startedAt: s.startedAt,
    endedAt: before.endedAt,
    visits: s.visits,
  };
  const next: Session = {
    ...s,
    plan: { ...s.plan, title },
    visits,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    updatedAt: Math.max(now, s.updatedAt + 1),
    edit: { editedAt: now, original },
  };
  if (note) next.note = note;
  else delete next.note;
  const parsed = sessionSchema.safeParse(next);
  return parsed.success ? { ok: true, session: parsed.data } : { ok: false, errors: { steps: 'invalidTime' } };
}

/** Put back the values from before the first edit. Returns null when the session was never edited. */
export function restoreOriginalSession(s: Session, now: number): Session | null {
  if (!s.edit) return null;
  const o = s.edit.original;
  const next: Session = {
    ...s,
    plan: { ...s.plan, title: o.title },
    visits: o.visits,
    startedAt: o.startedAt,
    endedAt: o.endedAt,
    updatedAt: Math.max(now, s.updatedAt + 1),
  };
  delete next.edit;
  if (o.note) next.note = o.note;
  else delete next.note;
  return next;
}
