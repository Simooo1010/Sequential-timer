import { describe, expect, it } from 'vitest';
import { LIMITS, charLength, draftSchema, sessionSchema } from '../../src/domain/schema';
import { emptyDraft, planFromDraft, validatePlan, validateSequence } from '../../src/domain/validation';
import { en, it as itMessages } from '../../src/i18n/messages';
import { activity, sequence, testId } from './support/fixtures';
import schemaSource from '../../src/domain/schema.ts?raw';
import validationSource from '../../src/domain/validation.ts?raw';

function keysOf(result: ReturnType<typeof validateSequence>): string[] {
  return result.ok ? [] : result.issues.map((i) => i.key);
}

function lookup(catalog: object, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);
}

describe('sequence validation', () => {
  it('accepts a valid sequence', () => {
    expect(validateSequence(sequence()).ok).toBe(true);
  });

  it('defaults the transition mode to manual', () => {
    const input: Partial<ReturnType<typeof sequence>> = sequence();
    delete input.transitionMode;
    const result = validateSequence(input);
    expect(result.ok && result.value.transitionMode).toBe('manual');
  });

  it('accepts 1 and 100 activities, rejects 0 and 101', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => activity(i + 1, 60));
    expect(validateSequence(sequence({ activities: many(1) })).ok).toBe(true);
    expect(validateSequence(sequence({ activities: many(100) })).ok).toBe(true);
    expect(keysOf(validateSequence(sequence({ activities: [] })))).toContain('validation.activities.empty');
    expect(keysOf(validateSequence(sequence({ activities: many(101) })))).toContain('validation.activities.tooMany');
  });

  it('rejects duplicate activity IDs', () => {
    const a = activity(1, 60);
    expect(keysOf(validateSequence(sequence({ activities: [a, { ...a }] })))).toContain(
      'validation.activities.duplicateId',
    );
  });

  it('checks the duration bounds: 1 s to 24 h in whole seconds', () => {
    const withDuration = (d: number) => sequence({ activities: [{ ...activity(1, 1), durationSeconds: d }] });
    expect(validateSequence(withDuration(1)).ok).toBe(true);
    expect(validateSequence(withDuration(LIMITS.maxDurationSeconds)).ok).toBe(true);
    expect(keysOf(validateSequence(withDuration(0)))).toEqual(['validation.duration.tooShort']);
    expect(keysOf(validateSequence(withDuration(86_401)))).toEqual(['validation.duration.tooLong']);
    expect(keysOf(validateSequence(withDuration(1.5)))).toEqual(['validation.duration.wholeSeconds']);
    expect(keysOf(validateSequence(withDuration(Number.NaN)))).toContain('validation.duration.invalid');
  });

  it('checks the name: 1 to 120 characters of plain single-line text, trimmed', () => {
    const named = (name: string) => sequence({ activities: [{ ...activity(1, 60), name }] });
    expect(keysOf(validateSequence(named('')))).toEqual(['validation.name.required']);
    expect(keysOf(validateSequence(named('   ')))).toEqual(['validation.name.required']);
    expect(validateSequence(named('x'.repeat(120))).ok).toBe(true);
    expect(keysOf(validateSequence(named('x'.repeat(121))))).toEqual(['validation.name.tooLong']);
    expect(keysOf(validateSequence(named('two\nlines')))).toEqual(['validation.name.invalidCharacters']);
    expect(keysOf(validateSequence(named('line\u2028separator')))).toEqual(['validation.name.invalidCharacters']);
    // Plain text: markup is kept as literal characters, never interpreted.
    const html = validateSequence(named('<b>Write</b>'));
    expect(html.ok && html.value.activities[0]?.name).toBe('<b>Write</b>');
    const trimmed = validateSequence(named('  Read  '));
    expect(trimmed.ok && trimmed.value.activities[0]?.name).toBe('Read');
  });

  it('counts characters by code point (emoji count as one)', () => {
    expect(charLength('🍅'.repeat(120))).toBe(120);
    const named = sequence({ activities: [{ ...activity(1, 60), name: '🍅'.repeat(120) }] });
    expect(validateSequence(named).ok).toBe(true);
  });

  it('allows an optional note of up to 2,000 characters with line breaks', () => {
    const noted = (note: string) => sequence({ activities: [{ ...activity(1, 60), note }] });
    expect(validateSequence(noted('line 1\nline 2\ttab')).ok).toBe(true);
    expect(validateSequence(noted('n'.repeat(2000))).ok).toBe(true);
    expect(keysOf(validateSequence(noted('n'.repeat(2001))))).toEqual(['validation.note.tooLong']);
    expect(keysOf(validateSequence(noted('bell\u0007')))).toEqual(['validation.note.invalidCharacters']);
  });

  it('requires UUIDs and a work or break kind', () => {
    expect(keysOf(validateSequence(sequence({ id: 'not-a-uuid' })))).toEqual(['validation.id.invalid']);
    const badKind = { ...activity(1, 60), kind: 'meeting' };
    expect(keysOf(validateSequence({ ...sequence(), activities: [badKind] }))).toEqual(['validation.kind.invalid']);
  });

  it('reports the path of the invalid field', () => {
    const result = validateSequence(sequence({ activities: [activity(1, 60), { ...activity(2, 60), name: '' }] }));
    expect(result.ok ? null : result.issues[0]?.path).toEqual(['activities', 1, 'name']);
  });
});

describe('drafts', () => {
  it('saves incomplete drafts (empty names, zero duration)', () => {
    const draft = {
      ...emptyDraft(testId(1), 5),
      activities: [{ id: testId(2), name: '', kind: 'work', durationSeconds: 0 }],
    };
    expect(draftSchema.safeParse(draft).success).toBe(true);
  });

  it('applies the strict rules when a draft becomes a plan', () => {
    const draft = {
      ...emptyDraft(testId(1), 5),
      title: 'Plan',
      activities: [{ id: testId(2), name: '', kind: 'work' as const, durationSeconds: 0 }],
    };
    const result = planFromDraft(draft);
    expect(result.ok ? [] : result.issues.map((i) => i.key)).toEqual([
      'validation.name.required',
      'validation.duration.tooShort',
    ]);
    const empty = planFromDraft({ ...draft, activities: [] });
    expect(empty.ok ? [] : empty.issues.map((i) => i.key)).toEqual(['validation.activities.empty']);
  });

  it('turns a complete draft into a plan and drops empty notes', () => {
    const result = planFromDraft({
      ...emptyDraft(testId(1), 5),
      title: 'Plan',
      transitionMode: 'automatic',
      activities: [{ id: testId(2), name: 'Write', note: '', kind: 'work', durationSeconds: 60 }],
    });
    expect(result).toEqual({
      ok: true,
      value: {
        title: 'Plan',
        transitionMode: 'automatic',
        activities: [{ id: testId(2), name: 'Write', kind: 'work', durationSeconds: 60 }],
      },
    });
  });

  it('an empty draft defaults to manual transitions', () => {
    expect(emptyDraft(testId(1), 0).transitionMode).toBe('manual');
  });
});

describe('session schema', () => {
  const a1 = activity(1, 60);
  const a2 = activity(2, 30, 'break');
  const runningVisit = {
    id: testId(10),
    activityId: a1.id,
    kind: 'work' as const,
    allottedMs: 60_000,
    elapsedMs: 0,
    runStartedAt: 100,
    startedAt: 100,
    endedAt: null,
    outcome: null,
  };
  const doneVisit = { ...runningVisit, elapsedMs: 60_000, runStartedAt: null, endedAt: 60_100, outcome: 'completed' as const };
  const base = {
    schemaVersion: 1,
    id: testId(1),
    sequenceId: null,
    deviceId: 'device',
    plan: { title: 'P', transitionMode: 'manual' as const, activities: [a1, a2] },
    state: 'running' as const,
    waitReason: null,
    currentIndex: 0,
    visits: [runningVisit],
    startedAt: 100,
    endedAt: null,
    updatedAt: 100,
    recoveries: [],
  };
  const valid = (v: unknown) => sessionSchema.safeParse(v).success;

  it('accepts consistent running, paused, waiting, completed and ended-early sessions', () => {
    expect(valid(base)).toBe(true);
    expect(valid({ ...base, state: 'paused', visits: [{ ...runningVisit, runStartedAt: null, elapsedMs: 5000 }] })).toBe(true);
    expect(valid({ ...base, state: 'waiting', waitReason: 'finished', visits: [doneVisit] })).toBe(true);
    expect(valid({ ...base, state: 'completed', endedAt: 60_100, visits: [doneVisit] })).toBe(true);
    expect(valid({ ...base, state: 'ended-early', endedAt: 200, visits: [] })).toBe(true);
  });

  it('rejects contradictory states', () => {
    expect(valid({ ...base, state: 'waiting' })).toBe(false); // waiting without a reason
    expect(valid({ ...base, waitReason: 'finished' })).toBe(false); // reason while running
    expect(valid({ ...base, currentIndex: 2 })).toBe(false); // index outside the plan
    expect(valid({ ...base, endedAt: 500 })).toBe(false); // active with an end time
    expect(valid({ ...base, state: 'completed', visits: [doneVisit] })).toBe(false); // finished without an end time
    expect(valid({ ...base, visits: [] })).toBe(false); // running without a visit
    expect(valid({ ...base, state: 'paused' })).toBe(false); // paused with a running visit
    expect(valid({ ...base, state: 'waiting', waitReason: 'finished' })).toBe(false); // waiting with a visit in progress
  });

  it('rejects inconsistent visits', () => {
    expect(valid({ ...base, visits: [{ ...runningVisit, activityId: testId(99) }] })).toBe(false); // not in the plan
    expect(valid({ ...base, visits: [{ ...doneVisit, endedAt: null }, runningVisit] })).toBe(false); // outcome without end time
    expect(valid({ ...base, visits: [{ ...runningVisit, endedAt: 5 }] })).toBe(false); // end time without outcome
    expect(valid({ ...base, visits: [runningVisit, { ...runningVisit, id: testId(11) }] })).toBe(false); // two in progress
    expect(valid({ ...base, visits: [{ ...doneVisit, runStartedAt: 5 }, runningVisit] })).toBe(false); // closed but running
    expect(valid({ ...base, visits: [{ ...runningVisit, allottedMs: 0 }] })).toBe(false); // no time allotted
    expect(valid({ ...base, visits: [{ ...runningVisit, elapsedMs: -1 }] })).toBe(false);
    expect(valid({ ...base, visits: [{ ...runningVisit, kind: 'nap' }] })).toBe(false);
  });

  it('keeps the kind a visit had when it ran, even if the plan was edited later', () => {
    const editedPlan = { ...base.plan, activities: [{ ...a1, kind: 'break' as const }, a2] };
    expect(valid({ ...base, plan: editedPlan })).toBe(true);
  });

  it('validates recovery records', () => {
    const record = { at: 500, savedAt: 200, estimatedAwayMs: 300, choice: 'apply-estimate' };
    expect(valid({ ...base, recoveries: [record] })).toBe(true);
    expect(valid({ ...base, recoveries: [{ ...record, choice: 'guess' }] })).toBe(false);
    expect(valid({ ...base, recoveries: [{ ...record, savedAt: -1 }] })).toBe(false);
  });

  it('a plan snapshot may have an empty title; a saved sequence may not', () => {
    expect(validatePlan({ title: '', transitionMode: 'manual', activities: [a1] }).ok).toBe(true);
    expect(validatePlan({ title: 'P', transitionMode: 'manual', activities: [] }).ok).toBe(false);
    expect(keysOf(validateSequence(sequence({ title: '' })))).toEqual(['validation.title.required']);
    expect(keysOf(validateSequence(sequence({ title: 't'.repeat(121) })))).toEqual(['validation.title.tooLong']);
  });

  it('a draft without a title can start a session', () => {
    const result = planFromDraft({
      ...emptyDraft(testId(1), 5),
      activities: [{ id: testId(2), name: 'Write', kind: 'work', durationSeconds: 60 }],
    });
    expect(result.ok).toBe(true);
  });
});

describe('draft limits', () => {
  const draft = emptyDraft(testId(1), 5);
  const draftActivity = (n: number) => ({ id: testId(100 + n), name: '', kind: 'work' as const, durationSeconds: 0 });
  it('allows up to 100 draft activities and names or titles up to 120 characters', () => {
    expect(draftSchema.safeParse({ ...draft, activities: Array.from({ length: 100 }, (_, i) => draftActivity(i)) }).success).toBe(true);
    expect(draftSchema.safeParse({ ...draft, activities: Array.from({ length: 101 }, (_, i) => draftActivity(i)) }).success).toBe(false);
    expect(draftSchema.safeParse({ ...draft, title: 't'.repeat(121) }).success).toBe(false);
    expect(draftSchema.safeParse({ ...draft, activities: [{ ...draftActivity(1), name: 'n'.repeat(121) }] }).success).toBe(false);
    expect(draftSchema.safeParse({ ...draft, activities: [{ ...draftActivity(1), durationSeconds: -1 }] }).success).toBe(false);
    expect(draftSchema.safeParse({ ...draft, activities: [{ ...draftActivity(1), durationSeconds: 86_401 }] }).success).toBe(false);
  });

  it('keeps pasted line breaks in a draft so autosave never fails; the plan conversion rejects them', () => {
    const pasted = { ...draft, title: 'T', activities: [{ ...draftActivity(1), name: 'a\nb', durationSeconds: 5 }] };
    expect(draftSchema.safeParse(pasted).success).toBe(true);
    const plan = planFromDraft(pasted);
    expect(plan.ok ? [] : plan.issues.map((i) => i.key)).toEqual(['validation.name.invalidCharacters']);
  });
});

describe('validation messages', () => {
  it('every validation key used by the schemas exists in English and Italian', () => {
    const keys = [
      'validation.invalid',
      'validation.id.invalid',
      'validation.timestamp.invalid',
      ...['required', 'tooLong', 'invalidCharacters'].flatMap((k) => [`validation.name.${k}`, `validation.title.${k}`]),
      'validation.note.invalid',
      'validation.note.tooLong',
      'validation.note.invalidCharacters',
      'validation.duration.invalid',
      'validation.duration.wholeSeconds',
      'validation.duration.tooShort',
      'validation.duration.tooLong',
      'validation.kind.invalid',
      'validation.transitionMode.invalid',
      'validation.activities.invalid',
      'validation.activities.empty',
      'validation.activities.tooMany',
      'validation.activities.duplicateId',
      'validation.session.invalidIndex',
      'validation.session.invalidState',
    ];
    for (const key of keys) {
      expect(typeof lookup(en, key), `en ${key}`).toBe('string');
      expect(typeof lookup(itMessages, key), `it ${key}`).toBe('string');
    }
  });

  it('every key in the schema source is in the catalog', () => {
    const sources = `${schemaSource}\n${validationSource}`;
    const used = new Set<string>();
    for (const m of sources.matchAll(/validation\.[a-zA-Z.]+[a-zA-Z]/g)) used.add(m[0]);
    for (const m of sources.matchAll(/`validation\.\$\{keyPrefix\}\.([a-zA-Z]+)`/g)) {
      used.add(`validation.name.${m[1] ?? ''}`);
      used.add(`validation.title.${m[1] ?? ''}`);
    }
    for (const key of used) {
      if (key.endsWith('.')) continue;
      expect(typeof lookup(en, key), `en ${key}`).toBe('string');
      expect(typeof lookup(itMessages, key), `it ${key}`).toBe('string');
    }
  });
});
