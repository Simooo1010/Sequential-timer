import { describe, expect, it } from 'vitest';
import { MAX_LIVE_GAP_MS, shouldAlert } from '../../src/features/session/alerts';

describe('activity-end alerts', () => {
  it('alerts for an end seen while the app was running, also in a slowed background tab', () => {
    expect(shouldAlert(1_000, 1_100, 900)).toBe(true); // normal tick
    expect(shouldAlert(30_000, 60_000, 0)).toBe(true); // background tab: one check per minute, seen 30 s late
  });

  it('never invents an alert after sleep, closure or a reload', () => {
    expect(shouldAlert(1_000, 5_000, 2_000)).toBe(false); // ended before the app (or screen) opened
    expect(shouldAlert(1_000, 10 * 60_000, 900)).toBe(false); // asleep for minutes: gap too long
    expect(shouldAlert(1_000, 900 + MAX_LIVE_GAP_MS + 1, 900)).toBe(false);
    expect(shouldAlert(1_000, 999, 900)).toBe(false); // not reached yet
  });
});
