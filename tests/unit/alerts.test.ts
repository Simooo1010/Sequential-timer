import { describe, expect, it } from 'vitest';
import { LIVE_ALERT_WINDOW_MS, shouldAlert } from '../../src/features/session/alerts';

describe('activity-end alerts', () => {
  it('alerts only for an end seen live, never after sleep or closure', () => {
    expect(shouldAlert(1_000, 1_000)).toBe(true);
    expect(shouldAlert(1_000, 1_000 + LIVE_ALERT_WINDOW_MS)).toBe(true);
    expect(shouldAlert(1_000, 1_000 + LIVE_ALERT_WINDOW_MS + 1)).toBe(false); // seen late: no invented alert
    expect(shouldAlert(1_000, 999)).toBe(false);
  });
});
