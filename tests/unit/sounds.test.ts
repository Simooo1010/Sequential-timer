import { describe, expect, it } from 'vitest';
import {
  SOUND_PREFS_KEY,
  channelFor,
  defaultSoundPrefs,
  readSoundPrefs,
  soundTarget,
  volumeToGain,
  withChannel,
  writeSoundPrefs,
  type SoundPrefs,
} from '../../src/features/sounds/soundPrefs';
import { soundKindFor, type SoundView } from '../../src/features/sounds/sessionSound';
import { LOOP_SECONDS, generateNoise, recipes } from '../../src/features/sounds/noise';
import { SOUND_IDS } from '../../src/features/sounds/soundPrefs';

const on: SoundPrefs = { ...defaultSoundPrefs, enabled: true };

function memoryStore(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(SOUND_PREFS_KEY, initial);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}

describe('sound preferences', () => {
  it('defaults to off and falls back on bad data', () => {
    expect(readSoundPrefs(memoryStore()).enabled).toBe(false);
    expect(readSoundPrefs(memoryStore('{not json'))).toEqual(defaultSoundPrefs);
    expect(readSoundPrefs(memoryStore(JSON.stringify({ enabled: true })))).toEqual(defaultSoundPrefs);
    expect(readSoundPrefs(null)).toEqual(defaultSoundPrefs);
  });

  it('round-trips through the store', () => {
    const store = memoryStore();
    const next = withChannel(on, 'break', { sound: 'rain', volume: 70 });
    expect(writeSoundPrefs(store, next)).toBe(true);
    expect(readSoundPrefs(store)).toEqual(next);
    expect(writeSoundPrefs(null, next)).toBe(false);
  });

  it('chooses work and break sounds separately', () => {
    expect(soundTarget(on, 'work')).toEqual({ sound: 'brown', volume: 40 });
    expect(soundTarget(on, 'break')).toEqual({ sound: 'ocean', volume: 30 });
  });

  it('uses the work channel everywhere when "same" is on, and edits go to it', () => {
    const same = { ...on, same: true };
    expect(channelFor(same, 'break')).toEqual(same.work);
    expect(soundTarget(same, 'break')).toEqual({ sound: 'brown', volume: 40 });
    const edited = withChannel(same, 'break', { volume: 10 });
    expect(edited.work.volume).toBe(10);
    expect(edited.break.volume).toBe(30);
  });

  it('is silent when disabled, with no running kind, on "silence" or at volume 0', () => {
    expect(soundTarget(defaultSoundPrefs, 'work')).toBeNull();
    expect(soundTarget(on, null)).toBeNull();
    expect(soundTarget(withChannel(on, 'break', { sound: 'off' }), 'break')).toBeNull();
    expect(soundTarget(withChannel(on, 'work', { volume: 0 }), 'work')).toBeNull();
  });

  it('maps volume to gain on a logarithmic curve', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(100)).toBeCloseTo(1, 6);
    expect(volumeToGain(50)).toBeCloseTo(Math.pow(10, -25 / 20), 6);
    expect(volumeToGain(-5)).toBe(0);
    expect(volumeToGain(500)).toBeCloseTo(1, 6);
    let last = 0;
    for (let v = 1; v <= 100; v++) {
      const g = volumeToGain(v);
      expect(g).toBeGreaterThan(last);
      last = g;
    }
  });
});

describe('sound for a session view', () => {
  const view = (over: Partial<SoundView>): SoundView => ({ phase: 'focus', paused: false, current: { kind: 'work' }, next: { kind: 'break' }, ...over });
  it('follows the current activity while focusing', () => {
    expect(soundKindFor(view({}))).toBe('work');
    expect(soundKindFor(view({ current: { kind: 'break' } }))).toBe('break');
  });
  it('is silent when paused, waiting, finished or without a session', () => {
    expect(soundKindFor(view({ paused: true }))).toBeNull();
    expect(soundKindFor(view({ phase: 'waiting' }))).toBeNull();
    expect(soundKindFor(view({ phase: 'completed' }))).toBeNull();
    expect(soundKindFor(view({ phase: 'ended-early' }))).toBeNull();
    expect(soundKindFor(null)).toBeNull();
  });
  it('switches to the next kind at a hand-off, so the sounds cross-fade', () => {
    expect(soundKindFor(view({ phase: 'handoff' }))).toBe('break');
    expect(soundKindFor(view({ phase: 'handoff', next: null }))).toBe('work');
  });
});

describe('procedural noise', () => {
  const rate = 8000;
  const energy = (a: Float32Array, from = 0, to = a.length) => {
    let s = 0;
    for (let i = from; i < to; i++) s += (a[i] ?? 0) ** 2;
    return s / (to - from);
  };
  const diffEnergy = (a: Float32Array) => {
    let s = 0;
    for (let i = 1; i < a.length; i++) s += ((a[i] ?? 0) - (a[i - 1] ?? 0)) ** 2;
    return s / a.length;
  };

  it('is deterministic, has the loop length and stays within -1..1', () => {
    const a = generateNoise('white', rate, 7);
    expect(a.length).toBe(LOOP_SECONDS * rate);
    expect(Array.from(a.slice(0, 50))).toEqual(Array.from(generateNoise('white', rate, 7).slice(0, 50)));
    expect(Math.max(...a.map(Math.abs))).toBeLessThanOrEqual(0.9001);
  });

  it('gets smoother from white to pink to brown', () => {
    const rel = (k: 'white' | 'pink' | 'brown') => {
      const a = generateNoise(k, rate, 3);
      return diffEnergy(a) / energy(a);
    };
    expect(rel('white')).toBeGreaterThan(rel('pink'));
    expect(rel('pink')).toBeGreaterThan(rel('brown'));
  });

  it('loops without a jump at the seam', () => {
    for (const k of ['white', 'pink', 'brown', 'drops'] as const) {
      const a = generateNoise(k, rate, 5);
      const jump = Math.abs((a[0] ?? 0) - (a[a.length - 1] ?? 0));
      expect(jump).toBeLessThan(k === 'white' ? 1.8 : 0.5);
    }
  });

  it('makes rain drops sparse', () => {
    const a = generateNoise('drops', rate, 2);
    const loud = a.filter((x) => Math.abs(x) > 0.1).length;
    expect(loud / a.length).toBeLessThan(0.1);
    expect(loud).toBeGreaterThan(0);
  });

  it('has a recipe for every sound; the waves are modulated slowly', () => {
    for (const id of SOUND_IDS) expect(recipes[id].length).toBeGreaterThan(0);
    const waves = recipes.ocean.flatMap((l) => l.amplitudeLfos ?? []);
    expect(waves.length).toBeGreaterThan(0);
    for (const l of waves) {
      expect(l.rate).toBeGreaterThanOrEqual(0.05);
      expect(l.rate).toBeLessThanOrEqual(0.15);
    }
    const dark = recipes.darkBrown[0]?.filters ?? [];
    expect(dark.every((f) => f.type === 'lowpass' && f.frequency >= 150 && f.frequency <= 250)).toBe(true);
  });
});
