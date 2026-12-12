/**
 * Time details for the Focus screen. Pure: the caller passes the wall clock.
 * End times are "now + time left", so they move on their own while the session
 * is paused (the clock runs, the time left does not) and when time is added.
 */
import type { Language } from '../../i18n/messages';

export interface FocusTimes {
  /** Wall-clock end of the current activity (ms since epoch). */
  activityEndAt: number;
  /** Wall-clock end of the whole session. */
  sessionEndAt: number;
}

export function focusTimes(nowMs: number, activityRemainingMs: number, sessionRemainingMs: number): FocusTimes {
  return {
    activityEndAt: nowMs + Math.max(0, activityRemainingMs),
    sessionEndAt: nowMs + Math.max(0, sessionRemainingMs),
  };
}

const locales: Record<Language, string> = { en: 'en-GB', it: 'it-IT' };

/** Clock time in the hour style of the device ("16:20" or "4:20 PM"); the app language only picks the digits and the 24h default. */
export function formatClock(ms: number, language: Language, deviceLocale?: string): string {
  const locale = deviceLocale ?? (typeof navigator === 'undefined' ? undefined : navigator.language) ?? locales[language];
  return new Intl.DateTimeFormat(locale || locales[language], { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
}

/** Time left in the session: "45 min", "1 h 05 min". */
export function formatLeft(ms: number): string {
  const minutes = Math.ceil(Math.max(0, ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
