import { describe, expect, it } from 'vitest';
import type { Session } from '../../src/domain/schema';
import { elapsedFraction, finishedBlocks, playheadFraction, sessionBlocks, sessionRemainingMs, type TapeBlockData } from '../../src/features/tape/tapeModel';

const blocks: TapeBlockData[] = [
  { id: 'a', name: 'A', seconds: 600, kind: 'work', state: 'done' },
  { id: 'b', name: 'B', seconds: 300, kind: 'break', state: 'current' },
  { id: 'c', name: 'C', seconds: 100, kind: 'work', state: 'upcoming' },
];

describe('tape model', () => {
  it('clamps the elapsed fraction', () => {
    expect(elapsedFraction(-5, 1000)).toBe(0);
    expect(elapsedFraction(500, 1000)).toBe(0.5);
    expect(elapsedFraction(5000, 1000)).toBe(1);
    expect(elapsedFraction(0, 0)).toBe(1);
  });
  it('places the playhead by time, not by block count', () => {
    expect(playheadFraction(blocks, 1, 0)).toBeCloseTo(600 / 1000);
    expect(playheadFraction(blocks, 1, 0.5)).toBeCloseTo(750 / 1000);
    expect(playheadFraction([], 0, 0.5)).toBe(0);
  });
  it('places the playhead in the same weights as the block widths (short steps count as 1 minute)', () => {
    const short: TapeBlockData[] = [
      { id: 'a', name: 'A', seconds: 1500, kind: 'work', state: 'done' },
      { id: 'b', name: 'B', seconds: 30, kind: 'break', state: 'done' },
      { id: 'c', name: 'C', seconds: 1500, kind: 'work', state: 'current' },
    ];
    // Weights 25 + 1 + 25: the third block starts at 26/51, not at 1530/3030.
    expect(playheadFraction(short, 2, 0)).toBeCloseTo(26 / 51);
  });
});

// Only the fields the tape model reads.
function fakeSession(currentIndex: number, visits: { activityId: string; outcome: 'completed' | 'skipped' | null }[]): Session {
  return {
    currentIndex,
    visits,
    plan: {
      activities: [
        { id: 'a', name: 'A', durationSeconds: 600, kind: 'work' },
        { id: 'b', name: 'B', durationSeconds: 300, kind: 'break' },
        { id: 'c', name: 'C', durationSeconds: 100, kind: 'work' },
      ],
    },
  } as unknown as Session;
}

describe('session blocks', () => {
  it('marks done, current, skipped and upcoming from the visits', () => {
    const s = fakeSession(1, [
      { activityId: 'a', outcome: 'skipped' },
      { activityId: 'b', outcome: null },
    ]);
    expect(sessionBlocks(s).map((b) => b.state)).toEqual(['skipped', 'current', 'upcoming']);
    const t = fakeSession(2, [
      { activityId: 'a', outcome: 'completed' },
      { activityId: 'b', outcome: 'completed' },
    ]);
    expect(sessionBlocks(t).map((b) => b.state)).toEqual(['done', 'done', 'current']);
  });
  it('uses the latest visit when an activity was revisited', () => {
    const s = fakeSession(0, [
      { activityId: 'b', outcome: 'skipped' },
      { activityId: 'b', outcome: 'completed' },
    ]);
    expect(sessionBlocks(s).map((b) => b.state)).toEqual(['current', 'done', 'upcoming']);
  });
  it('computes the time left in the whole session', () => {
    expect(sessionRemainingMs(fakeSession(0, []), 30_000)).toBe(30_000 + 400_000);
    expect(sessionRemainingMs(fakeSession(2, []), -5)).toBe(0);
  });
  it('draws a finished session: done, skipped, and outline for what was not reached', () => {
    const s = fakeSession(2, [
      { activityId: 'a', outcome: 'completed' },
      { activityId: 'b', outcome: 'skipped' },
    ]);
    expect(finishedBlocks(s).map((b) => b.state)).toEqual(['done', 'skipped', 'upcoming']);
  });
});
