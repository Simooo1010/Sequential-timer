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
  it('rejects a waiting session without a reason and an index outside the plan', () => {
    const base = {
      schemaVersion: 1,
      id: testId(1),
      sequenceId: null,
      deviceId: 'device',
      plan: { title: 'P', transitionMode: 'manual', activities: [activity(1, 60)] },
      state: 'running',
      waitReason: null,
      currentIndex: 0,
      visits: [],
      startedAt: 0,
      endedAt: null,
      updatedAt: 0,
      recoveries: [],
    };
    expect(sessionSchema.safeParse(base).success).toBe(true);
    expect(sessionSchema.safeParse({ ...base, state: 'waiting' }).success).toBe(false);
    expect(sessionSchema.safeParse({ ...base, currentIndex: 1 }).success).toBe(false);
  });

  it('validates a plan snapshot like a sequence', () => {
    expect(validatePlan({ title: 'P', transitionMode: 'manual', activities: [] }).ok).toBe(false);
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
