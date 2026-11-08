import { describe, expect, it } from 'vitest';
import { emptyDraft } from '../../src/domain/validation';
import type { DraftActivity } from '../../src/domain/schema';
import {
  addStep,
  canAddStep,
  canStart,
  draftFromSequence,
  editorFieldsFor,
  moveStep,
  planTotals,
  removeStep,
  replaceStep,
  restoreStep,
  sequenceFromDraft,
  splitDuration,
  validateEditor,
  type EditorFields,
} from '../../src/features/planning/planModel';
import { idFactory, sequence, testId } from './support/fixtures';

const fields = (over: Partial<EditorFields> = {}): EditorFields => ({
  name: 'Write',
  kind: 'work',
  hours: '0',
  minutes: '4',
  seconds: '0',
  note: '',
  ...over,
});
const step = (n: number, seconds = 60, kind: DraftActivity['kind'] = 'work'): DraftActivity => ({
  id: testId(n),
  name: `Step ${n}`,
  kind,
  durationSeconds: seconds,
});
const draftWith = (...activities: DraftActivity[]) => ({ ...emptyDraft(testId(900), 1), activities });

describe('planning editor', () => {
  it('builds a valid activity and adds up hours, minutes and seconds', () => {
    const r = validateEditor(fields({ hours: '1', minutes: '90', seconds: '5', name: '  Write  ', note: 'Three points' }), testId(1));
    expect(r).toEqual({ ok: true, activity: { id: testId(1), name: 'Write', kind: 'work', durationSeconds: 3600 + 5400 + 5, note: 'Three points' } });
  });

  it('rejects an empty name, a zero or too long duration, non-numbers and a too long note', () => {
    expect(validateEditor(fields({ name: '   ' }), testId(1))).toEqual({ ok: false, errors: { name: 'ui.planning.errors.name' } });
    expect(validateEditor(fields({ name: 'x'.repeat(121) }), testId(1))).toMatchObject({ ok: false, errors: { name: 'ui.planning.errors.name' } });
    expect(validateEditor(fields({ minutes: '0' }), testId(1))).toEqual({ ok: false, errors: { duration: 'ui.planning.errors.duration' } });
    expect(validateEditor(fields({ hours: '24', minutes: '0', seconds: '1' }), testId(1))).toMatchObject({ ok: false });
    expect(validateEditor(fields({ minutes: '1.5' }), testId(1))).toMatchObject({ ok: false, errors: { duration: 'ui.planning.errors.duration' } });
    expect(validateEditor(fields({ minutes: '-1' }), testId(1))).toMatchObject({ ok: false });
    expect(validateEditor(fields({ note: 'n'.repeat(2001) }), testId(1))).toEqual({ ok: false, errors: { note: 'ui.planning.errors.note' } });
  });

  it('accepts exactly 24 hours and exactly 1 second', () => {
    expect(validateEditor(fields({ hours: '24', minutes: '0', seconds: '0' }), testId(1)).ok).toBe(true);
    expect(validateEditor(fields({ hours: '', minutes: '', seconds: '1' }), testId(1)).ok).toBe(true);
  });

  it('prefills the editor from a step, and a new step defaults to 5 minutes of focus', () => {
    expect(splitDuration(3725)).toEqual({ hours: '1', minutes: '2', seconds: '5' });
    expect(editorFieldsFor(null)).toEqual({ name: '', kind: 'work', hours: '0', minutes: '5', seconds: '0', note: '' });
    expect(editorFieldsFor({ ...step(1, 90, 'break'), note: 'Stretch' })).toMatchObject({ kind: 'break', minutes: '1', seconds: '30', note: 'Stretch' });
  });
});

describe('planning list operations', () => {
  it('adds, replaces, moves, deletes and restores steps', () => {
    let d = addStep(draftWith(step(1), step(2)), step(3), 10);
    expect(d.activities.map((a) => a.id)).toEqual([testId(1), testId(2), testId(3)]);
    expect(d.updatedAt).toBe(10);
    d = replaceStep(d, { ...step(2), name: 'Renamed' }, 11);
    expect(d.activities[1]?.name).toBe('Renamed');
    const moved = moveStep(d, testId(3), -1, 12);
    expect(moved?.index).toBe(1);
    expect(moved?.draft.activities.map((a) => a.id)).toEqual([testId(1), testId(3), testId(2)]);
    expect(moveStep(d, testId(1), -1, 12)).toBeNull();
    expect(moveStep(d, testId(3), 1, 12)).toBeNull();
    const { draft: afterDelete, removed } = removeStep(d, testId(2), 13);
    expect(afterDelete.activities).toHaveLength(2);
    expect(removed?.index).toBe(1);
    if (!removed) throw new Error('expected a removed step');
    const restored = restoreStep(afterDelete, removed.activity, removed.index, 14);
    expect(restored.activities.map((a) => a.id)).toEqual([testId(1), testId(2), testId(3)]);
    expect(restoreStep(restored, removed.activity, 0, 15)).toBe(restored); // no duplicate on a second undo
  });

  it('stops at 100 steps', () => {
    const full = draftWith(...Array.from({ length: 100 }, (_, i) => step(i + 1)));
    expect(canAddStep(full)).toBe(false);
    expect(addStep(full, step(101), 1)).toBe(full);
  });

  it('totals split focus and break time', () => {
    expect(planTotals([step(1, 180), step(2, 240), step(3, 300, 'break'), step(4, 480)])).toEqual({
      count: 4,
      plannedSeconds: 1200,
      focusSeconds: 900,
      breakSeconds: 300,
    });
  });
});

describe('starting and saving', () => {
  it('a draft can start only with 1 or more valid steps', () => {
    expect(canStart(draftWith())).toBe(false);
    expect(canStart(draftWith(step(1)))).toBe(true);
    expect(canStart(draftWith({ ...step(1), name: '' }))).toBe(false);
  });

  it('save as sequence copies the plan with new IDs and a trimmed title', () => {
    const d = { ...draftWith(step(1), step(2, 60, 'break')), transitionMode: 'automatic' as const };
    const seq = sequenceFromDraft(d, '  Morning  ', 5, idFactory(5000));
    expect(seq?.title).toBe('Morning');
    expect(seq?.transitionMode).toBe('automatic');
    expect(seq?.activities.map((a) => a.kind)).toEqual(['work', 'break']);
    expect(seq?.activities.some((a) => a.id === testId(1))).toBe(false);
    expect(sequenceFromDraft(d, ' ', 5, idFactory())).toBeNull();
    expect(sequenceFromDraft(draftWith(), 'Empty', 5, idFactory())).toBeNull();
  });

  it('opening a saved sequence loads its steps into the draft with new IDs', () => {
    const seq = sequence();
    const d = draftFromSequence(draftWith(step(1)), seq, 9, idFactory(7000));
    expect(d.sequenceId).toBe(seq.id);
    expect(d.title).toBe(seq.title);
    expect(d.activities.map((a) => a.name)).toEqual(seq.activities.map((a) => a.name));
    expect(d.activities.some((a) => seq.activities.some((s) => s.id === a.id))).toBe(false);
  });
});
