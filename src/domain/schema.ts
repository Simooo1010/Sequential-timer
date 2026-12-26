import { z } from 'zod';

/**
 * Data model for sequences, drafts and sessions (docs/SPEC.md section 5.4,
 * docs/IMPLEMENTATION-PROPOSAL.md "Data and behavior specification").
 *
 * Error messages are i18n message keys (see src/i18n/messages.ts, `validation.*`).
 * Times are epoch milliseconds. Durations are whole seconds.
 */

export const LIMITS = {
  minActivities: 1,
  maxActivities: 100,
  maxNameLength: 120,
  maxNoteLength: 2000,
  minDurationSeconds: 1,
  maxDurationSeconds: 24 * 60 * 60,
  minAddSeconds: 1,
  maxAddSeconds: 24 * 60 * 60,
} as const;

export const SCHEMA_VERSION = 1;

/** Count user-visible characters by Unicode code point, not UTF-16 units. */
export function charLength(value: string): number {
  return Array.from(value).length;
}

// Control characters are not allowed in single-line text (names, titles).
// Notes may contain line breaks and tabs, but no other control characters.
// eslint-disable-next-line no-control-regex
const SINGLE_LINE_FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u;
// eslint-disable-next-line no-control-regex
const MULTI_LINE_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

function singleLineText(keyPrefix: string, min: number) {
  return z
    .string({ error: `validation.${keyPrefix}.required` })
    .trim()
    .refine((v) => charLength(v) >= min, { error: `validation.${keyPrefix}.required` })
    .refine((v) => charLength(v) <= LIMITS.maxNameLength, { error: `validation.${keyPrefix}.tooLong` })
    .refine((v) => !SINGLE_LINE_FORBIDDEN.test(v), { error: `validation.${keyPrefix}.invalidCharacters` });
}

export const idSchema = z.uuid({ error: 'validation.id.invalid' });
export const timestampSchema = z
  .number({ error: 'validation.timestamp.invalid' })
  .int({ error: 'validation.timestamp.invalid' })
  .nonnegative({ error: 'validation.timestamp.invalid' });

export const activityKindSchema = z.enum(['work', 'break'], { error: 'validation.kind.invalid' });
export type ActivityKind = z.infer<typeof activityKindSchema>;

export const transitionModeSchema = z.enum(['manual', 'automatic'], {
  error: 'validation.transitionMode.invalid',
});
export type TransitionMode = z.infer<typeof transitionModeSchema>;
export const DEFAULT_TRANSITION_MODE: TransitionMode = 'manual';

export const durationSecondsSchema = z
  .number({ error: 'validation.duration.invalid' })
  .int({ error: 'validation.duration.wholeSeconds' })
  .min(LIMITS.minDurationSeconds, { error: 'validation.duration.tooShort' })
  .max(LIMITS.maxDurationSeconds, { error: 'validation.duration.tooLong' });

export const noteSchema = z
  .string({ error: 'validation.note.invalid' })
  .refine((v) => charLength(v) <= LIMITS.maxNoteLength, { error: 'validation.note.tooLong' })
  .refine((v) => !MULTI_LINE_FORBIDDEN.test(v), { error: 'validation.note.invalidCharacters' });

export const activitySchema = z.object({
  id: idSchema,
  name: singleLineText('name', 1),
  note: noteSchema.optional(),
  kind: activityKindSchema,
  durationSeconds: durationSecondsSchema,
});
export type Activity = z.infer<typeof activitySchema>;

export const activityListSchema = z
  .array(activitySchema, { error: 'validation.activities.invalid' })
  .min(LIMITS.minActivities, { error: 'validation.activities.empty' })
  .max(LIMITS.maxActivities, { error: 'validation.activities.tooMany' })
  .refine((list) => new Set(list.map((a) => a.id)).size === list.length, {
    error: 'validation.activities.duplicateId',
  });

export const sequenceSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: idSchema,
  title: singleLineText('title', 1),
  activities: activityListSchema,
  transitionMode: transitionModeSchema.default(DEFAULT_TRANSITION_MODE),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  revision: z.number().int().nonnegative(),
});
export type Sequence = z.infer<typeof sequenceSchema>;

/**
 * A planning draft is saved automatically while the user types, so it may be
 * incomplete: empty names, zero durations and pasted line breaks are allowed,
 * so autosave never fails while the user types. Converting a draft
 * into a sequence or a session applies the strict rules above.
 */
export const draftActivitySchema = z.object({
  id: idSchema,
  name: z.string().refine((v) => charLength(v) <= LIMITS.maxNameLength, { error: 'validation.name.tooLong' }),
  note: noteSchema.optional(),
  kind: activityKindSchema,
  durationSeconds: z
    .number({ error: 'validation.duration.invalid' })
    .int({ error: 'validation.duration.wholeSeconds' })
    .min(0, { error: 'validation.duration.invalid' })
    .max(LIMITS.maxDurationSeconds, { error: 'validation.duration.tooLong' }),
});
export type DraftActivity = z.infer<typeof draftActivitySchema>;

export const draftSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: idSchema,
  /** Set when the draft edits an existing saved sequence. */
  sequenceId: idSchema.nullable(),
  title: z.string().refine((v) => charLength(v) <= LIMITS.maxNameLength, { error: 'validation.title.tooLong' }),
  activities: z.array(draftActivitySchema).max(LIMITS.maxActivities, { error: 'validation.activities.tooMany' }),
  transitionMode: transitionModeSchema.default(DEFAULT_TRANSITION_MODE),
  updatedAt: timestampSchema,
});
export type Draft = z.infer<typeof draftSchema>;

/** The plan as frozen at session start. Later edits to the saved sequence do not change it. */
export const planSnapshotSchema = z.object({
  /**
   * May be empty: a draft without a title can still start a session (the
   * screen shows a default label). A saved sequence needs a title.
   */
  title: singleLineText('title', 0),
  transitionMode: transitionModeSchema,
  activities: activityListSchema,
});
export type PlanSnapshot = z.infer<typeof planSnapshotSchema>;

export const sessionStateSchema = z.enum(['running', 'paused', 'waiting', 'completed', 'ended-early']);
export type SessionState = z.infer<typeof sessionStateSchema>;

/**
 * Why a session waits at 00:00:
 * - finished: manual mode, the activity reached zero; waits for Start next.
 * - skipped: manual mode, the activity was skipped; waits for Start next.
 * - revisit-finished: the user went back to a completed activity; waits for
 *   Add time, Restart or Continue to next.
 */
export const waitReasonSchema = z.enum(['finished', 'skipped', 'revisit-finished']);
export type WaitReason = z.infer<typeof waitReasonSchema>;

/** How a visit ended. `null` while the visit is in progress. */
export const visitOutcomeSchema = z.enum(['completed', 'skipped', 'interrupted']);
export type VisitOutcome = z.infer<typeof visitOutcomeSchema>;

export const visitSchema = z.object({
  id: idSchema,
  activityId: idSchema,
  kind: activityKindSchema,
  /**
   * Time given to this visit in milliseconds: the planned duration, the
   * remaining time when an unfinished activity is resumed, or added time.
   * Added time can extend it while the visit runs.
   */
  allottedMs: z.number().int().min(1),
  /** Unpaused milliseconds accumulated before the current running segment. */
  elapsedMs: z.number().int().nonnegative(),
  /** Start of the current running segment, or null when not running. */
  runStartedAt: timestampSchema.nullable(),
  startedAt: timestampSchema,
  endedAt: timestampSchema.nullable(),
  outcome: visitOutcomeSchema.nullable(),
});
export type Visit = z.infer<typeof visitSchema>;

export const recoveryRecordSchema = z.object({
  at: timestampSchema,
  savedAt: timestampSchema,
  estimatedAwayMs: z.number().int(),
  choice: z.enum(['apply-estimate', 'resume-from-saved']),
});
export type RecoveryRecord = z.infer<typeof recoveryRecordSchema>;

/**
 * Set when the person edited a finished session in History. `original` keeps
 * the values before the first edit so they can be restored. Absent on
 * sessions that were never edited, and unknown to apps older than this field.
 */
export const sessionEditSchema = z.object({
  editedAt: timestampSchema,
  original: z.object({
    title: z.string(),
    note: noteSchema.optional(),
    startedAt: timestampSchema,
    endedAt: timestampSchema,
    visits: z.array(visitSchema),
  }),
});
export type SessionEdit = z.infer<typeof sessionEditSchema>;

const sessionObjectSchema = z.object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: idSchema,
    sequenceId: idSchema.nullable(),
    deviceId: z.string().min(1),
    plan: planSnapshotSchema,
    state: sessionStateSchema,
    waitReason: waitReasonSchema.nullable(),
    currentIndex: z.number().int().nonnegative(),
    visits: z.array(visitSchema),
    startedAt: timestampSchema,
    endedAt: timestampSchema.nullable(),
    updatedAt: timestampSchema,
    recoveries: z.array(recoveryRecordSchema),
    /** Short note added in History (finished sessions only). */
    note: noteSchema.optional(),
    edit: sessionEditSchema.optional(),
  });

export const sessionSchema = sessionObjectSchema
  .refine((s) => s.currentIndex < s.plan.activities.length, { error: 'validation.session.invalidIndex' })
  .refine(sessionIsConsistent, { error: 'validation.session.invalidState' });
export type Session = z.infer<typeof sessionSchema>;

type SessionShape = Pick<z.infer<typeof sessionObjectSchema>, 'state' | 'waitReason' | 'endedAt' | 'visits' | 'plan'>;

/**
 * Cross-field rules a stored session must satisfy:
 * - waiting has a reason; other states have none;
 * - an active session has no end time; a finished session has one;
 * - only the last visit can be in progress; a visit is in progress exactly
 *   when it has no outcome and no end time;
 * - running: the last visit runs; paused: the last visit is in progress but
 *   not running; waiting or finished: no visit in progress;
 * - every visit refers to an activity of the plan (activities with visits
 *   are never removed). A visit keeps the kind it had when it ran, so a
 *   later edit of an upcoming activity does not change past focus time.
 */
export function sessionIsConsistent(s: SessionShape): boolean {
  if ((s.state === 'waiting') !== (s.waitReason !== null)) return false;
  const active = s.state === 'running' || s.state === 'paused' || s.state === 'waiting';
  if (active !== (s.endedAt === null)) return false;
  const ids = new Set(s.plan.activities.map((a) => a.id));
  for (const [i, v] of s.visits.entries()) {
    if (!ids.has(v.activityId)) return false;
    const inProgress = v.outcome === null;
    if (inProgress !== (v.endedAt === null)) return false;
    if (inProgress && i !== s.visits.length - 1) return false;
    if (!inProgress && v.runStartedAt !== null) return false;
  }
  const last = s.visits.at(-1);
  const lastInProgress = last !== undefined && last.outcome === null;
  if (s.state === 'running') return lastInProgress && last.runStartedAt !== null;
  if (s.state === 'paused') return lastInProgress && last.runStartedAt === null;
  return !lastInProgress;
}

export const ACTIVE_STATES: readonly SessionState[] = ['running', 'paused', 'waiting'];
export function isActive(state: SessionState): boolean {
  return ACTIVE_STATES.includes(state);
}
