import { describe, expect, it } from 'vitest';
import type { Session } from '../../src/domain/schema';
import { blockWeight, elapsedFraction, finishedBlocks, sessionBlocks, sessionRemainingMs } from '../../src/features/tape/tapeModel';


describe('tape model', () => {
  it('clamps the elapsed fraction', () => {
    expect(elapsedFraction(-5, 1000)).toBe(0);
    expect(elapsedFraction(500, 1000)).toBe(0.5);
    expect(elapsedFraction(5000, 1000)).toBe(1);
    expect(elapsedFraction(0, 0)).toBe(1);
  });
  it('weights a block by its minutes, at least 1', () => {
    expect(blockWeight(1500)).toBe(25);
    expect(blockWeight(90)).toBe(1.5);
    expect(blockWeight(30)).toBe(1);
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
