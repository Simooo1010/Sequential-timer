import { describe, expect, it } from 'vitest';
import { rulerTicks } from '../../src/features/planning/planTapeModel';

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
