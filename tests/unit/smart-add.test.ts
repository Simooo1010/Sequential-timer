import { describe, expect, it } from 'vitest';
import type { Activity, Session } from '../../src/domain/schema';
import { baseSteps, nameSimilarity, suggestAddMinutes } from '../../src/features/session/smartAdd';

const act = (name: string, minutes: number, kind: 'work' | 'break' = 'work'): Activity =>
  ({ id: `a-${name}-${minutes}`, name, kind, durationSeconds: minutes * 60, note: '' });

/** A finished session where `a` was given `givenMinutes` in total. */
function past(a: Activity, givenMinutes: number, n: number): Session {
  return {
    plan: { activities: [{ ...a, id: `p${n}` }] },
    visits: [{ activityId: `p${n}`, allottedMs: givenMinutes * 60_000 }],
  } as unknown as Session;
}

describe('smart Add time', () => {
  it('scales steps with the planned length', () => {
    expect(baseSteps(5 * 60)).toEqual([1, 3]);
    expect(baseSteps(45 * 60)).toEqual([5, 10]);
    expect(baseSteps(3 * 3600)).toEqual([15, 30]);
  });

  it('uses smaller steps for breaks', () => {
    const [a, b] = suggestAddMinutes(act('Pausa caffè', 15, 'break'), []);
    expect(a).toBeLessThanOrEqual(2);
    expect(b).toBeGreaterThan(a);
  });

  it('matches similar names without accents or case', () => {
    expect(nameSimilarity('Studio Storia', 'studio storia')).toBe(1);
    expect(nameSimilarity('Studio storia', 'Studio matematica')).toBeCloseTo(1 / 3);
  });

  it('learns from time added in past sessions', () => {
    const a = act('Write report', 25);
    const history = [1, 2, 3, 4].map((n) => past(a, 25 + 10, n));
    const [first] = suggestAddMinutes(a, history);
    expect(first).toBe(10);
  });

  it('always returns two different increasing steps', () => {
    for (const m of [1, 10, 30, 60, 120, 600]) {
      const [a, b] = suggestAddMinutes(act('X', m), []);
      expect(b).toBeGreaterThan(a);
    }
  });
});
