/**
 * Display formats from the design system README ("Number formats").
 * Pure functions; the language comes from the caller.
 */
import type { Language } from '../i18n/messages';

/** Focus totals: "45 min", "2 h 05 min". Rounded down to whole minutes. */
export function formatFocusTotal(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Planned duration in lists: "4 min"; below one minute "45 s"; mixed "1 min 30 s". */
export function formatPlanned(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h} h${m ? ` ${m} min` : ''}${rest ? ` ${rest} s` : ''}`;
  }
  return `${minutes} min${rest ? ` ${rest} s` : ''}`;
}

/** Elapsed or planned time in handoff and history: "m:ss" (over one hour "h:mm:ss"). */
export function formatElapsed(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const locales: Record<Language, string> = { en: 'en-GB', it: 'it-IT' };

/** Local short date and time: "8 Nov, 10:00" / "8 nov, 10:00". */
export function formatDateTime(ms: number, language: Language): string {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat(locales[language], { day: 'numeric', month: 'short' }).format(d).replace('.', '');
  const time = new Intl.DateTimeFormat(locales[language], { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date}, ${time}`;
}

/** Short weekday: "Mon" / "lun". */
export function formatWeekday(ms: number, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], { weekday: 'short' }).format(new Date(ms)).replace('.', '');
}

/** Short date: "8 Nov" / "8 nov". */
export function formatShortDate(ms: number, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], { day: 'numeric', month: 'short' }).format(new Date(ms)).replace('.', '');
}

/** Local clock time: "16:20". */
export function formatTime(ms: number, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
}
