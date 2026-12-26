// The free Firestore plan has a daily limit. When it is reached, automatic sync stops
// until the quota is renewed. The timer and all local data keep working.
// Firestore renews the daily quota at midnight Pacific time: 07:00 or 08:00 UTC.
// 08:00 UTC is the safe choice for both winter and summer time.
const RENEW_HOUR_UTC = 8;

export function nextQuotaRetry(now: number): number {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), RENEW_HOUR_UTC, 5);
  return at > now ? at : at + 24 * 60 * 60 * 1000;
}

export class QuotaPause {
  private until = 0;

  hit(now: number): void {
    this.until = nextQuotaRetry(now);
  }

  paused(now: number): boolean {
    return now < this.until;
  }

  clear(): void {
    this.until = 0;
  }
}
