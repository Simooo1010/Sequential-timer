import { z } from 'zod';
import { focusInfoSchema, defaultFocusInfo, defaultPreferences, type Preferences } from '../app/preferences';

/**
 * Preferences that follow the person, and how two devices agree on them
 * (docs/SHARED-SESSION.md "Step 2"). Pure functions.
 *
 * Synced: `language` and `focusInfo` (the time details shown in Focus).
 * Stays on the device: sound, notifications, background sounds (they depend on the
 * speakers, the permission and the place), the AI key, window and compact settings.
 * Manual or Automatic is a property of each plan, so it travels with the plan.
 *
 * Each synced setting is one field with the time of the person's last choice (`at`).
 * The newest choice wins, per field. A device that never chose a field has no `at` for it
 * and never sends it, so old defaults cannot replace a choice made elsewhere.
 * `at` is the device clock, but never lower than the newest `at` this device has seen
 * plus one: a later choice always wins, even when a clock is wrong by minutes.
 */

export const SYNCED_KEYS = ['language', 'focusInfo'] as const;
export type SyncedKey = (typeof SYNCED_KEYS)[number];

const fieldAt = z.number().int().nonnegative();
export const cloudPrefsSchema = z.object({
  language: z.object({ v: z.enum(['device', 'en', 'it']), at: fieldAt }).optional(),
  focusInfo: z.object({ v: focusInfoSchema, at: fieldAt }).optional(),
});
export type CloudPrefs = z.infer<typeof cloudPrefsSchema>;

/** `at` of this device's own choices. A missing entry: never chosen here. */
export type Stamps = Partial<Record<SyncedKey, number>>;

export function parseCloudPrefs(payload: string): CloudPrefs | null {
  try {
    const parsed = cloudPrefsSchema.safeParse(JSON.parse(payload));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const defaults: Record<SyncedKey, unknown> = { language: defaultPreferences.language, focusInfo: defaultFocusInfo };

export interface MergeResult {
  /** Changes to apply on this device (values from the cloud). */
  apply: Partial<Pick<Preferences, SyncedKey>>;
  stamps: Stamps;
  /** Fields to send to the cloud, or null when there is nothing to send. */
  upload: CloudPrefs | null;
}

/** Newest `at` in the cloud document and in the local stamps. */
export function newestAt(cloud: CloudPrefs | null, stamps: Stamps): number {
  return Math.max(0, ...SYNCED_KEYS.map((k) => Math.max(cloud?.[k]?.at ?? 0, stamps[k] ?? 0)));
}

export function mergePrefs(local: Pick<Preferences, SyncedKey>, stamps: Stamps, cloud: CloudPrefs | null, now: number): MergeResult {
  const apply: MergeResult['apply'] = {};
  const nextStamps: Stamps = { ...stamps };
  const upload: CloudPrefs = {};
  for (const key of SYNCED_KEYS) {
    const remote = cloud?.[key];
    const mine = stamps[key];
    if (remote && (mine === undefined || remote.at > mine)) {
      // The cloud has a newer choice, or this device never chose: the cloud wins.
      if (!sameValue(remote.v, local[key])) Object.assign(apply, { [key]: remote.v });
      nextStamps[key] = remote.at;
    } else if (remote && mine !== undefined && mine > remote.at) {
      if (!sameValue(remote.v, local[key])) Object.assign(upload, { [key]: { v: local[key], at: mine } });
    } else if (!remote) {
      if (mine !== undefined) Object.assign(upload, { [key]: { v: local[key], at: mine } });
      else if (!sameValue(local[key], defaults[key])) {
        // Chosen here before sync existed, and the cloud has no choice yet: adopt it.
        const at = Math.max(now, newestAt(cloud, stamps) + 1);
        nextStamps[key] = at;
        Object.assign(upload, { [key]: { v: local[key], at } });
      }
    }
  }
  return { apply, stamps: nextStamps, upload: Object.keys(upload).length > 0 ? upload : null };
}

/** The person changed a synced field here: stamp it so that it wins over everything seen so far. */
export function stampChange(stamps: Stamps, keys: readonly SyncedKey[], cloud: CloudPrefs | null, now: number): Stamps {
  const at = Math.max(now, newestAt(cloud, stamps) + 1);
  const next = { ...stamps };
  for (const k of keys) next[k] = at;
  return next;
}

/** Merge what a device sends into the cloud document (field by field, newest `at` wins). */
export function mergeIntoCloud(cloud: CloudPrefs | null, upload: CloudPrefs): CloudPrefs {
  const out: CloudPrefs = { ...cloud };
  for (const key of SYNCED_KEYS) {
    const incoming = upload[key];
    const current = cloud?.[key];
    if (incoming && (!current || incoming.at >= current.at)) Object.assign(out, { [key]: incoming });
  }
  return out;
}
