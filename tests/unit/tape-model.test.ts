import { describe, expect, it } from 'vitest';
import { elapsedFraction, playheadFraction, type TapeBlockData } from '../../src/features/tape/tapeModel';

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
});
