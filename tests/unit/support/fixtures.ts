import type { Activity, PlanSnapshot, Sequence } from '../../../src/domain/schema';

/** Deterministic UUID v4-shaped IDs for tests: 00000000-0000-4000-8000-<n as 12 hex>. */
export function testId(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export function idFactory(start = 1000): () => string {
  let n = start;
  return () => testId(n++);
}

export function activity(n: number, durationSeconds: number, kind: Activity['kind'] = 'work'): Activity {
  return { id: testId(n), name: `Activity ${n}`, kind, durationSeconds };
}

export function plan(
  durations: number[],
  transitionMode: PlanSnapshot['transitionMode'] = 'manual',
  kinds?: Activity['kind'][],
): PlanSnapshot {
  return {
    title: 'Test plan',
    transitionMode,
    activities: durations.map((d, i) => activity(i + 1, d, kinds?.[i] ?? 'work')),
  };
}

export function sequence(overrides: Partial<Sequence> = {}): Sequence {
  return {
    schemaVersion: 1,
    id: testId(900),
    title: 'Morning focus',
    activities: [activity(1, 25 * 60), activity(2, 5 * 60, 'break')],
    transitionMode: 'manual',
    createdAt: 1_000,
    updatedAt: 1_000,
    revision: 0,
    ...overrides,
  };
}
