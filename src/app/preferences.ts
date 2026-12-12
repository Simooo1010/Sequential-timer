import { z } from 'zod';

/**
 * Device preferences (language override, alert switches). They are small,
 * per-device values, so they live in localStorage. Every read and write is
 * guarded: storage can be blocked or empty (private mode, cleared data).
 */
export const PREFERENCES_KEY = 'sequential-timer.preferences.v1';

/** Which time details the Focus screen shows. Remaining time of the activity is always shown. */
export const focusInfoSchema = z.object({
  elapsed: z.boolean(),
  currentTime: z.boolean(),
  activityEnd: z.boolean(),
  sessionEnd: z.boolean(),
  sessionLeft: z.boolean(),
  progress: z.boolean(),
});

export type FocusInfo = z.infer<typeof focusInfoSchema>;

/** Defaults equal what the Focus screen showed before this setting existed. */
export const defaultFocusInfo: FocusInfo = {
  elapsed: true,
  currentTime: false,
  activityEnd: false,
  sessionEnd: true,
  sessionLeft: false,
  progress: true,
};

export const preferencesSchema = z.object({
  language: z.enum(['device', 'en', 'it']),
  sound: z.boolean(),
  notifications: z.boolean(),
  focusInfo: focusInfoSchema.catch(defaultFocusInfo).default(defaultFocusInfo),
});

export type Preferences = z.infer<typeof preferencesSchema>;
export type LanguagePreference = Preferences['language'];

/** Sound and notifications default on (SPEC 5.1); permission is asked in context later. */
export const defaultPreferences: Preferences = { language: 'device', sound: true, notifications: true, focusInfo: defaultFocusInfo };

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readPreferences(store: KeyValueStore | null): Preferences {
  if (!store) return defaultPreferences;
  try {
    const raw = store.getItem(PREFERENCES_KEY);
    if (raw === null) return defaultPreferences;
    const parsed = preferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}

/** Returns false when the value could not be saved. The caller keeps it in memory. */
export function writePreferences(store: KeyValueStore | null, value: Preferences): boolean {
  if (!store) return false;
  try {
    store.setItem(PREFERENCES_KEY, JSON.stringify(preferencesSchema.parse(value)));
    return true;
  } catch {
    return false;
  }
}

export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
