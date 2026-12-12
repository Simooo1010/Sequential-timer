import type { SoundId } from './soundPrefs';

/**
 * Procedural noise. Sounds are generated at run time (no audio files, so no
 * new hosts in the CSP and nothing copied from anywhere). Each base buffer
 * loops without a click: the tail is cross-faded into the head.
 */
export type BaseNoise = 'white' | 'pink' | 'brown' | 'drops';

export const LOOP_SECONDS = 10;
const SEAM_SECONDS = 1;

/** Small seeded generator so tests are deterministic. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function raw(kind: BaseNoise, length: number, rnd: () => number): Float32Array {
  const out = new Float32Array(length);
  if (kind === 'white') {
    for (let i = 0; i < length; i++) out[i] = rnd() * 2 - 1;
  } else if (kind === 'pink') {
    // Paul Kellet's economy pink filter.
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const w = rnd() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else if (kind === 'brown') {
    // Leaky integration of white noise (-6 dB per octave).
    let last = 0;
    for (let i = 0; i < length; i++) {
      const w = rnd() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      out[i] = last * 3.5;
    }
  } else {
    // Rain drops: sparse, very short, bright, exponentially decaying clicks.
    const tail = 40;
    for (let i = 0; i < length; i++) {
      if (rnd() < 0.0009) {
        const amp = 0.25 + rnd() * 0.75;
        for (let k = 0; k < tail && i + k < length; k++) {
          out[i + k] = (out[i + k] ?? 0) + (rnd() * 2 - 1) * amp * Math.exp(-k / 7);
        }
      }
    }
  }
  return out;
}

/** One loopable buffer of the base noise, peak-normalised to 0.9. */
export function generateNoise(kind: BaseNoise, sampleRate: number, seed = 1): Float32Array {
  const loop = Math.round(LOOP_SECONDS * sampleRate);
  const seam = Math.round(SEAM_SECONDS * sampleRate);
  const rnd = mulberry32(seed);
  const src = raw(kind, loop + seam, rnd);
  const out = new Float32Array(loop);
  // Seamless loop: the first `seam` samples blend the head with the extra tail (equal power).
  for (let i = 0; i < loop; i++) {
    if (i < seam) {
      const x = i / seam;
      out[i] = (src[i] ?? 0) * Math.sin((x * Math.PI) / 2) + (src[loop + i] ?? 0) * Math.cos((x * Math.PI) / 2);
    } else {
      out[i] = src[i] ?? 0;
    }
  }
  let peak = 0;
  for (let i = 0; i < loop; i++) peak = Math.max(peak, Math.abs(out[i] ?? 0));
  const scale = peak > 0 ? 0.9 / peak : 1;
  for (let i = 0; i < loop; i++) out[i] = (out[i] ?? 0) * scale;
  return out;
}

export interface FilterSpec {
  type: 'lowpass' | 'highpass';
  frequency: number;
  q?: number;
}

export interface LfoSpec {
  /** Hz. */
  rate: number;
  /** Peak change added to the target value. */
  depth: number;
}

export interface Layer {
  noise: BaseNoise;
  filters: readonly FilterSpec[];
  gain: number;
  /** Slow amplitude modulation (waves). */
  amplitudeLfos?: readonly LfoSpec[];
  /** Slow sweep of the first low-pass filter (waves). */
  filterLfo?: LfoSpec;
}

/** Sound recipes: the timbre is built from the base noise, filters and slow modulation. */
export const recipes: Record<SoundId, readonly Layer[]> = {
  white: [{ noise: 'white', filters: [], gain: 0.5 }],
  pink: [{ noise: 'pink', filters: [], gain: 0.8 }],
  brown: [{ noise: 'brown', filters: [], gain: 0.9 }],
  // Deeper brown: two low-pass stages near 200 Hz, gain raised to make up the lost energy.
  darkBrown: [{ noise: 'brown', filters: [{ type: 'lowpass', frequency: 200, q: 0.7 }, { type: 'lowpass', frequency: 200, q: 0.7 }], gain: 3 }],
  ocean: [
    {
      noise: 'brown',
      filters: [{ type: 'lowpass', frequency: 700, q: 0.8 }],
      gain: 0.55,
      amplitudeLfos: [{ rate: 0.1, depth: 0.32 }, { rate: 0.067, depth: 0.16 }],
      filterLfo: { rate: 0.1, depth: 450 },
    },
    {
      // Foam: a faint hiss that swells with the wave.
      noise: 'pink',
      filters: [{ type: 'highpass', frequency: 1500 }, { type: 'lowpass', frequency: 6000 }],
      gain: 0.12,
      amplitudeLfos: [{ rate: 0.1, depth: 0.1 }],
    },
  ],
  rain: [
    { noise: 'pink', filters: [{ type: 'highpass', frequency: 350 }, { type: 'lowpass', frequency: 7500 }], gain: 0.55 },
    { noise: 'drops', filters: [{ type: 'highpass', frequency: 1800 }], gain: 0.35 },
  ],
};
