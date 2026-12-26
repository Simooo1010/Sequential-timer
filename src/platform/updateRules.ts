/** Rules for offering an app update. Pure functions, so they are easy to test. */
export const SNOOZE_MS = 24 * 60 * 60 * 1000;
export const FIRST_CHECK_DELAY_MS = 15_000;
export const RECHECK_MS = 6 * 60 * 60 * 1000;

export interface Snooze {
  version: string;
  until: number;
}

/** Show the automatic notice unless this very version was postponed and the pause has not ended. */
export function noticeVisible(version: string, snooze: Snooze | null, now: number): boolean {
  return !(snooze && snooze.version === version && now < snooze.until);
}

export function parseSnooze(raw: string | null): Snooze | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { version, until } = value as { version?: unknown; until?: unknown };
    return typeof version === 'string' && typeof until === 'number' ? { version, until } : null;
  } catch {
    return null;
  }
}

/**
 * The updater plugin throws plain error text. When the update server answered but has no usable
 * update file (for example a 404 while a release is still a draft), the message must not blame the
 * person's connection. Anything else (no network, TLS, timeout) is treated as a connection problem.
 */
export function classifyUpdateError(error: unknown): 'unavailable' | 'connection' {
  const text = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return /valid release json|status code|404|not found|signature|platform|no such/.test(text) ? 'unavailable' : 'connection';
}
