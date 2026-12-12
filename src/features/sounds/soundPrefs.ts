import { z } from 'zod';
import { browserStore, type KeyValueStore } from '../../app/preferences';

/**
 * Background sound preferences (white/pink/brown noise, ocean, rain).
 * They live in their own small localStorage record so this feature does not
 * touch the main preferences schema. Every read and write is guarded.
 */
export const SOUND_PREFS_KEY = 'sequential-timer.sounds.v1';

export const SOUND_IDS = ['white', 'pink', 'brown', 'darkBrown', 'ocean', 'rain'] as const;
export type SoundId = (typeof SOUND_IDS)[number];
export type SoundChoice = SoundId | 'off';
export type ActivityKind = 'work' | 'break';

const choiceSchema = z.enum([...SOUND_IDS, 'off']);
const channelSchema = z.object({
  sound: choiceSchema,
  /** 0 to 100, mapped to gain on a logarithmic curve. */
  volume: z.number().int().min(0).max(100),
});

export const soundPrefsSchema = z.object({
  enabled: z.boolean(),
  /** When true, breaks use the work setting. */
  same: z.boolean(),
  work: channelSchema,
  break: channelSchema,
});

export type SoundPrefs = z.infer<typeof soundPrefsSchema>;
export type SoundChannel = z.infer<typeof channelSchema>;

/** Off by default: sound must be a conscious choice. */
export const defaultSoundPrefs: SoundPrefs = {
  enabled: false,
  same: false,
  work: { sound: 'brown', volume: 40 },
  break: { sound: 'ocean', volume: 30 },
};

export function readSoundPrefs(store: KeyValueStore | null): SoundPrefs {
  if (!store) return defaultSoundPrefs;
  try {
    const raw = store.getItem(SOUND_PREFS_KEY);
    if (raw === null) return defaultSoundPrefs;
    const parsed = soundPrefsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : defaultSoundPrefs;
  } catch {
    return defaultSoundPrefs;
  }
}

export function writeSoundPrefs(store: KeyValueStore | null, value: SoundPrefs): boolean {
  if (!store) return false;
  try {
    store.setItem(SOUND_PREFS_KEY, JSON.stringify(soundPrefsSchema.parse(value)));
    return true;
  } catch {
    return false;
  }
}

export interface SoundTarget {
  sound: SoundId;
  volume: number;
}

/** The channel that applies to an activity kind ("same everywhere" uses the work channel). */
export function channelFor(prefs: SoundPrefs, kind: ActivityKind): SoundChannel {
  return prefs.same ? prefs.work : prefs[kind];
}

/** What should play now. null means silence (off, paused, no running activity or "silence" chosen). */
export function soundTarget(prefs: SoundPrefs, kind: ActivityKind | null): SoundTarget | null {
  if (!prefs.enabled || kind === null) return null;
  const channel = channelFor(prefs, kind);
  if (channel.sound === 'off' || channel.volume <= 0) return null;
  return { sound: channel.sound, volume: channel.volume };
}

/** Returns new preferences with the channel of one kind changed. With "same", the shared channel is the work one. */
export function withChannel(prefs: SoundPrefs, kind: ActivityKind, change: Partial<SoundChannel>): SoundPrefs {
  const key = prefs.same ? 'work' : kind;
  return { ...prefs, [key]: { ...prefs[key], ...change } };
}

/** Logarithmic volume curve: 0 is silent, 100 is full scale (0 dB), 1 is about -50 dB. */
export function volumeToGain(volume: number): number {
  const v = Math.min(100, Math.max(0, volume));
  if (v === 0) return 0;
  const db = -50 * (1 - v / 100);
  return Math.pow(10, db / 20);
}

// --- tiny external store (shared by Settings, the Focus control and the player) ---

let current: SoundPrefs | null = null;
let saved = true;
const listeners = new Set<() => void>();

export function getSoundPrefs(): SoundPrefs {
  current ??= readSoundPrefs(browserStore());
  return current;
}

export function getSoundPrefsSaved(): boolean {
  return saved;
}

export function setSoundPrefs(next: SoundPrefs): void {
  current = next;
  saved = writeSoundPrefs(browserStore(), next);
  listeners.forEach((l) => { l(); });
}

export function subscribeSoundPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
