import type { KeyValueStore } from '../app/preferences';

/**
 * Whether sync is on for an account on this device.
 *
 * Sync is on by default for a signed-in account. A person who switched it off
 * stays off. The choice is stored per account in CHOICE_KEY:
 *  - 'on': the person (or the app, after the notice was closed) chose on.
 *  - 'auto': turned on by the default; the notice was not closed yet. Counts as on.
 *  - 'off': the person switched it off.
 *
 * Older versions (before this default) stored only a list of accounts with
 * sync on, in LEGACY_KEY. That list cannot tell "never chose" from "switched
 * off". So an account that is not in the list keeps sync off if the list
 * exists at all (someone made a choice on this device). It turns on by
 * default only when the list was never written. This never uploads data
 * against the wish of someone who switched sync off.
 */
export const LEGACY_KEY = 'sequential-timer.sync.v1';
export const CHOICE_KEY = 'sequential-timer.sync.choice.v2';

export type SyncChoice = 'on' | 'auto' | 'off';

function readJson(store: KeyValueStore | null, key: string): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readChoices(store: KeyValueStore | null): Record<string, SyncChoice> {
  const parsed = readJson(store, CHOICE_KEY);
  const out: Record<string, SyncChoice> = {};
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (const [uid, v] of Object.entries(parsed as Record<string, unknown>)) if (v === 'on' || v === 'auto' || v === 'off') out[uid] = v;
  }
  return out;
}

function legacyList(store: KeyValueStore | null): string[] | null {
  const parsed = readJson(store, LEGACY_KEY);
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null;
}

/** The stored choice for this account, or what the default gives (nothing is written here). */
export function readSyncChoice(store: KeyValueStore | null, uid: string): SyncChoice {
  if (!store) return 'off'; // Nothing can be stored: do not start uploading.
  const stored = readChoices(store)[uid];
  if (stored) return stored;
  let raw: string | null;
  try {
    raw = store.getItem(LEGACY_KEY);
  } catch {
    return 'off';
  }
  if (raw === null) return 'auto'; // Nobody ever chose on this device.
  const legacy = legacyList(store);
  return legacy?.includes(uid) ? 'on' : 'off'; // A list exists (or is unreadable): a choice was made here.
}

export function isSyncOn(choice: SyncChoice): boolean {
  return choice !== 'off';
}

export function writeSyncChoice(store: KeyValueStore | null, uid: string, choice: SyncChoice): boolean {
  try {
    store?.setItem(CHOICE_KEY, JSON.stringify({ ...readChoices(store), [uid]: choice }));
    return store !== null;
  } catch {
    return false;
  }
}

/** True when the choice for this account was never stored: the default applies. */
export function hasStoredChoice(store: KeyValueStore | null, uid: string): boolean {
  return readChoices(store)[uid] !== undefined;
}
