/**
 * Planning view model (mockups 2a-2e). Pure functions on the autosaved draft.
 * The draft may be incomplete while the user types; the editor applies the
 * strict activity rules before a step is added or changed (SPEC 5.4:
 * name 1-120 characters, note up to 2,000, duration 1 s to 24 h, 1-100 steps).
 */
import {
  activitySchema,
  charLength,
  LIMITS,
  sequenceSchema,
  SCHEMA_VERSION,
  type ActivityKind,
  type Draft,
  type DraftActivity,
  type Sequence,
} from '../../domain/schema';
import { planFromDraft } from '../../domain/validation';

export interface EditorFields {
  name: string;
  kind: ActivityKind;
  hours: string;
  minutes: string;
  seconds: string;
  note: string;
}

export type EditorErrorKey = 'name' | 'duration' | 'note';
export type EditorResult = { ok: true; activity: DraftActivity } | { ok: false; errors: Partial<Record<EditorErrorKey, string>> };

/** Default for a new step: a 5-minute focus activity with an empty name. */
export const NEW_STEP_SECONDS = 5 * 60;

export function splitDuration(totalSeconds: number): { hours: string; minutes: string; seconds: string } {
  const s = Math.max(0, Math.floor(totalSeconds));
  return { hours: String(Math.floor(s / 3600)), minutes: String(Math.floor((s % 3600) / 60)), seconds: String(s % 60) };
}

export function editorFieldsFor(activity: DraftActivity | null): EditorFields {
  if (!activity) return { name: '', kind: 'work', ...splitDuration(NEW_STEP_SECONDS), note: '' };
  return { name: activity.name, kind: activity.kind, ...splitDuration(activity.durationSeconds), note: activity.note ?? '' };
}

/** Whole, non-negative numbers only. Empty counts as 0. Returns null for anything else. */
function wholeNumber(value: string): number | null {
  const v = value.trim();
  if (v === '') return 0;
  if (!/^\d{1,6}$/.test(v)) return null;
  return Number(v);
}

/**
 * Check the editor fields. Error values are i18n keys (ui.planning.errors.*).
 * Minutes and seconds above 59 are allowed (for example 90 minutes) and are
 * added up; only the total must be 1 s to 24 h.
 */
export function validateEditor(fields: EditorFields, id: string): EditorResult {
  const errors: Partial<Record<EditorErrorKey, string>> = {};
  const name = fields.name.trim();
  if (charLength(name) < 1 || charLength(name) > LIMITS.maxNameLength || /[\p{Cc}]/u.test(name)) errors.name = 'ui.planning.errors.name';
  const h = wholeNumber(fields.hours);
  const m = wholeNumber(fields.minutes);
  const s = wholeNumber(fields.seconds);
  const total = h === null || m === null || s === null ? null : h * 3600 + m * 60 + s;
  if (total === null || total < LIMITS.minDurationSeconds || total > LIMITS.maxDurationSeconds) errors.duration = 'ui.planning.errors.duration';
  const note = fields.note;
  if (charLength(note) > LIMITS.maxNoteLength) errors.note = 'ui.planning.errors.note';
  if (Object.keys(errors).length > 0 || total === null) return { ok: false, errors };
  const candidate = { id, name, kind: fields.kind, durationSeconds: total, ...(note.trim() !== '' ? { note } : {}) };
  const parsed = activitySchema.safeParse(candidate);
  if (!parsed.success) {
    // The schema has the final word (for example characters it does not allow in a note).
    const paths = new Set(parsed.error.issues.map((i) => String(i.path[0])));
    return {
      ok: false,
      errors: {
        ...(paths.has('name') ? { name: 'ui.planning.errors.name' } : {}),
        ...(paths.has('durationSeconds') ? { duration: 'ui.planning.errors.duration' } : {}),
        ...(paths.has('note') ? { note: 'ui.planning.errors.note' } : {}),
      },
    };
  }
  return { ok: true, activity: { ...parsed.data } };
}

export function canAddStep(draft: Draft): boolean {
  return draft.activities.length < LIMITS.maxActivities;
}

function touch(draft: Draft, activities: DraftActivity[], now: number): Draft {
  return { ...draft, activities, updatedAt: now };
}

export function addStep(draft: Draft, activity: DraftActivity, now: number): Draft {
  if (!canAddStep(draft)) return draft;
  return touch(draft, [...draft.activities, activity], now);
}

export function replaceStep(draft: Draft, activity: DraftActivity, now: number): Draft {
  return touch(
    draft,
    draft.activities.map((a) => (a.id === activity.id ? activity : a)),
    now,
  );
}

export function removeStep(draft: Draft, id: string, now: number): { draft: Draft; removed: { activity: DraftActivity; index: number } | null } {
  const index = draft.activities.findIndex((a) => a.id === id);
  const activity = draft.activities[index];
  if (index < 0 || !activity) return { draft, removed: null };
  return { draft: touch(draft, draft.activities.filter((a) => a.id !== id), now), removed: { activity, index } };
}

/** Undo of a delete: put the step back at its old position (or at the end). */
export function restoreStep(draft: Draft, activity: DraftActivity, index: number, now: number): Draft {
  if (!canAddStep(draft) || draft.activities.some((a) => a.id === activity.id)) return draft;
  const list = [...draft.activities];
  list.splice(Math.min(index, list.length), 0, activity);
  return touch(draft, list, now);
}

/** Move a step by `delta` places. Returns the new index, or null when the move is not possible. */
export function moveStep(draft: Draft, id: string, delta: -1 | 1, now: number): { draft: Draft; index: number } | null {
  const from = draft.activities.findIndex((a) => a.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= draft.activities.length) return null;
  const list = [...draft.activities];
  const [item] = list.splice(from, 1);
  if (!item) return null;
  list.splice(to, 0, item);
  return { draft: touch(draft, list, now), index: to };
}

/** Move a step to an absolute index (drag on the plan tape). */
export function moveStepTo(draft: Draft, id: string, to: number, now: number): Draft {
  const from = draft.activities.findIndex((a) => a.id === id);
  if (from < 0 || to === from || to < 0 || to >= draft.activities.length) return draft;
  const list = [...draft.activities];
  const [item] = list.splice(from, 1);
  if (!item) return draft;
  list.splice(to, 0, item);
  return touch(draft, list, now);
}

/** Insert a new step at `index` (the "+" on a seam of the plan tape). */
export function insertStep(draft: Draft, activity: DraftActivity, index: number, now: number): Draft {
  if (!canAddStep(draft)) return draft;
  const list = [...draft.activities];
  list.splice(Math.max(0, Math.min(index, list.length)), 0, activity);
  return touch(draft, list, now);
}

export interface PlanTotals {
  count: number;
  plannedSeconds: number;
  focusSeconds: number;
  breakSeconds: number;
}

export function planTotals(activities: readonly DraftActivity[]): PlanTotals {
  return activities.reduce<PlanTotals>(
    (t, a) => ({
      count: t.count + 1,
      plannedSeconds: t.plannedSeconds + a.durationSeconds,
      focusSeconds: t.focusSeconds + (a.kind === 'work' ? a.durationSeconds : 0),
      breakSeconds: t.breakSeconds + (a.kind === 'break' ? a.durationSeconds : 0),
    }),
    { count: 0, plannedSeconds: 0, focusSeconds: 0, breakSeconds: 0 },
  );
}

/** A draft can start a session when it passes the strict plan rules. */
export function canStart(draft: Draft): boolean {
  return planFromDraft(draft).ok;
}

/** Save the current plan as a new reusable sequence (mockup 2e). The draft on screen does not change. */
export function sequenceFromDraft(draft: Draft, title: string, now: number, newId: () => string): Sequence | null {
  const plan = planFromDraft(draft);
  if (!plan.ok) return null;
  const parsed = sequenceSchema.safeParse({
    schemaVersion: SCHEMA_VERSION,
    id: newId(),
    title: title.trim(),
    activities: plan.value.activities.map((a) => ({ ...a, id: newId() })),
    transitionMode: plan.value.transitionMode,
    createdAt: now,
    updatedAt: now,
    revision: 0,
  });
  return parsed.success ? parsed.data : null;
}

/** Load a saved sequence into the draft (dashboard "Open"). Activities get new IDs. */
export function draftFromSequence(draft: Draft, sequence: Sequence, now: number, newId: () => string): Draft {
  return {
    ...draft,
    sequenceId: sequence.id,
    title: sequence.title,
    transitionMode: sequence.transitionMode,
    activities: sequence.activities.map((a) => ({ ...a, id: newId() })),
    updatedAt: now,
  };
}
