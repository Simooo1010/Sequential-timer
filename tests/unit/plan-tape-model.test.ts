import { describe, expect, it } from 'vitest';
import { dropIndex, resizedSeconds, rulerTicks } from '../../src/features/planning/planTapeModel';

describe('plan tape ruler', () => {
  it('uses 15-minute ticks for a 95-minute plan', () => {
    expect(rulerTicks(95 * 60)).toEqual([0, 15, 30, 45, 60, 75, 90]);
  });
  it('keeps the tick count small for short and long plans', () => {
    expect(rulerTicks(3 * 60)).toEqual([0, 1, 2, 3]);
    expect(rulerTicks(24 * 3600).length).toBeLessThanOrEqual(8);
    expect(rulerTicks(0)).toEqual([]);
  });
});

describe('plan tape drag', () => {
  it('resizes in whole steps, snapping to the step grid', () => {
    expect(resizedSeconds(25 * 60, 10, 10, 1)).toBe(26 * 60);
    expect(resizedSeconds(25 * 60 + 30, 10, 10, 1)).toBe(26 * 60);
    expect(resizedSeconds(25 * 60, 100, 10, 5)).toBe(35 * 60);
    expect(resizedSeconds(2 * 60, -1000, 10, 1)).toBe(60);
    expect(resizedSeconds(10 * 60, 2, 10, 1)).toBe(10 * 60);
  });
  it('finds the drop index from block centres', () => {
    expect(dropIndex([10, 30, 50], 0, 40)).toBe(1);
    expect(dropIndex([10, 30, 50], 2, 5)).toBe(0);
    expect(dropIndex([10, 30, 50], 1, 60)).toBe(2);
  });
});
