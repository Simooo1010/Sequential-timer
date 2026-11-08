import type { z } from 'zod';
import {
  DEFAULT_TRANSITION_MODE,
  planSnapshotSchema,
  sequenceSchema,
  type Draft,
  type PlanSnapshot,
  type Sequence,
} from './schema';

export interface ValidationIssue {
  /** Path to the field, for example ['activities', 2, 'name']. */
  path: (string | number)[];
  /** i18n message key under `validation.*`. */
  key: string;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

const GENERIC_KEY = 'validation.invalid';

export function toIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.filter((p): p is string | number => typeof p !== 'symbol'),
    key: issue.message.startsWith('validation.') ? issue.message : GENERIC_KEY,
  }));
}

function validateWith<T>(schema: z.ZodType<T>, input: unknown): Validated<T> {
  const result = schema.safeParse(input);
  return result.success ? { ok: true, value: result.data } : { ok: false, issues: toIssues(result.error) };
}

export function validateSequence(input: unknown): Validated<Sequence> {
  return validateWith(sequenceSchema, input);
}

export function validatePlan(input: unknown): Validated<PlanSnapshot> {
  return validateWith(planSnapshotSchema, input);
}

/** Convert an autosaved draft into a plan that a session can start. Applies the strict rules. */
export function planFromDraft(draft: Draft): Validated<PlanSnapshot> {
  return validatePlan({
    title: draft.title,
    transitionMode: draft.transitionMode,
    activities: draft.activities.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      durationSeconds: a.durationSeconds,
      ...(a.note !== undefined && a.note !== '' ? { note: a.note } : {}),
    })),
  });
}

export function emptyDraft(id: string, now: number): Draft {
  return {
    schemaVersion: 1,
    id,
    sequenceId: null,
    title: '',
    activities: [],
    transitionMode: DEFAULT_TRANSITION_MODE,
    updatedAt: now,
  };
}
