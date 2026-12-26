import { describe, expect, it } from 'vitest';
import { nextQuotaRetry, QuotaPause } from '../../src/sync/quota';

describe('quota pause', () => {
  it('waits for the next renewal and then allows passes again', () => {
    const now = Date.UTC(2027, 0, 5, 20, 0);
    const retry = nextQuotaRetry(now);
    expect(retry).toBe(Date.UTC(2027, 0, 6, 8, 5));
    const pause = new QuotaPause();
    expect(pause.paused(now)).toBe(false);
    pause.hit(now);
    expect(pause.paused(now + 60_000)).toBe(true);
    expect(pause.paused(retry - 1)).toBe(true);
    expect(pause.paused(retry)).toBe(false);
  });

  it('uses the same day when the renewal is still ahead, and clear lifts the pause', () => {
    const now = Date.UTC(2027, 0, 5, 3, 0);
    expect(nextQuotaRetry(now)).toBe(Date.UTC(2027, 0, 5, 8, 5));
    const pause = new QuotaPause();
    pause.hit(now);
    pause.clear();
    expect(pause.paused(now)).toBe(false);
  });
});
