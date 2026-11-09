import { describe, expect, it } from 'vitest';
import { CrossingAlerts, MAX_LIVE_GAP_MS, crossingKey, shouldAlert } from '../../src/features/session/alerts';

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

describe('one alert per crossing, decided once (review of PR #26)', () => {
  it('keeps "live" when the first save is skipped and a later tick stores the crossing', () => {
    const alerts = new CrossingAlerts();
    const key = crossingKey('s1', 1, 0, 10_000);
    alerts.observe(key, 10_000, 10_100, 9_850); // first tick: live; its save is skipped (busy)
    alerts.observe(key, 10_000, 10_350, 10_100); // next tick: alone it would be "late", but the first decision stays
    alerts.observe(key, 10_000, 10_600, 10_350);
    expect(alerts.stored(key)).toBe(true); // stored on the third tick: alert once
    expect(alerts.stored(key)).toBe(false); // never twice
  });

  it('a crossing first seen after closure or sleep stays without alert, even when stored later', () => {
    const alerts = new CrossingAlerts();
    const key = crossingKey('s1', 2, 1, 5_000);
    alerts.observe(key, 5_000, 600_000, 590_000); // ended before the app opened
    expect(alerts.stored(key)).toBe(false);
  });

  it('a new crossing gets its own decision; a stored call for an old key does nothing', () => {
    const alerts = new CrossingAlerts();
    const a = crossingKey('s1', 1, 0, 10_000);
    const b = crossingKey('s1', 2, 1, 20_000);
    alerts.observe(a, 10_000, 10_100, 9_900);
    alerts.observe(b, 20_000, 20_100, 19_900);
    expect(alerts.stored(a)).toBe(false);
    expect(alerts.stored(b)).toBe(true);
  });
});
