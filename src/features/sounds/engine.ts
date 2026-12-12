import { generateNoise, recipes, type BaseNoise, type Layer } from './noise';
import { volumeToGain, type SoundId, type SoundTarget } from './soundPrefs';

/** Fade time for start, stop, sound change and phase change. */
export const FADE_SECONDS = 1.5;
/** Short ramp for the volume slider, so dragging feels direct but never clicks. */
export const VOLUME_RAMP_SECONDS = 0.15;
/** Overall headroom so full volume is never harsh. */
const MASTER = 0.6;

// Minimal structural types: the real Web Audio objects satisfy them, and tests can fake them.
export interface ParamLike {
  value: number;
  cancelScheduledValues(t: number): unknown;
  setValueAtTime(v: number, t: number): unknown;
  linearRampToValueAtTime(v: number, t: number): unknown;
}
export interface NodeLike {
  connect(next: unknown): unknown;
  disconnect(): void;
}
export interface GainLike extends NodeLike { gain: ParamLike }
export interface FilterLike extends NodeLike { type: string; frequency: ParamLike; Q: ParamLike }
export interface OscLike extends NodeLike { type: string; frequency: ParamLike; start(t?: number): void; stop(t?: number): void }
export interface SourceLike extends NodeLike { buffer: unknown; loop: boolean; start(t?: number): void; stop(t?: number): void; onended: (() => void) | null }
export interface BufferLike { getChannelData(channel: number): Float32Array }
export interface ContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createBuffer(channels: number, length: number, sampleRate: number): BufferLike;
  createBufferSource(): SourceLike;
  createGain(): GainLike;
  createBiquadFilter(): FilterLike;
  createOscillator(): OscLike;
}

interface Voice {
  sound: SoundId;
  /** Fade gain (crossfade in/out). */
  fade: GainLike;
  /** Volume gain (slider). */
  level: GainLike;
  stop: (at: number) => void;
}

function ramp(param: ParamLike, to: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}

export class SoundEngine {
  private ctx: ContextLike | null = null;
  private master: GainLike | null = null;
  private voice: Voice | null = null;
  private buffers = new Map<BaseNoise, BufferLike>();
  private disposed = false;

  constructor(private readonly createContext: () => ContextLike | null) {}

  /** True when audio is blocked until the user acts (autoplay policy). */
  get locked(): boolean {
    return this.ctx !== null && this.ctx.state !== 'running';
  }

  /** Set what should play. null fades to silence. Safe to call at any time. */
  apply(target: SoundTarget | null): void {
    if (this.disposed) return;
    if (!target) {
      this.fadeOutVoice();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    void ctx.resume().catch(() => undefined);
    const now = ctx.currentTime;
    const gain = volumeToGain(target.volume);
    if (this.voice && this.voice.sound === target.sound) {
      ramp(this.voice.level.gain, gain, now, VOLUME_RAMP_SECONDS);
      return;
    }
    // New sound (or first start): the old voice fades out while the new one fades in.
    this.fadeOutVoice();
    const voice = this.buildVoice(ctx, target.sound);
    if (!voice) return;
    voice.level.gain.value = gain;
    voice.fade.gain.value = 0;
    ramp(voice.fade.gain, 1, now, FADE_SECONDS);
    this.voice = voice;
  }

  /** Call from a user gesture (click, key): lets a blocked context start. */
  unlock(): void {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  dispose(): void {
    this.apply(null);
    this.disposed = true;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) window.setTimeout(() => { void ctx.close().catch(() => undefined); }, (FADE_SECONDS + 0.3) * 1000);
  }

  private ensureContext(): ContextLike | null {
    if (this.ctx) return this.ctx;
    const ctx = this.createContext();
    if (!ctx) return null;
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = MASTER;
    master.connect(ctx.destination);
    this.master = master;
    return ctx;
  }

  private fadeOutVoice(): void {
    const voice = this.voice;
    const ctx = this.ctx;
    if (!voice || !ctx) return;
    this.voice = null;
    const now = ctx.currentTime;
    ramp(voice.fade.gain, 0, now, FADE_SECONDS);
    voice.stop(now + FADE_SECONDS + 0.1);
  }

  private buffer(ctx: ContextLike, kind: BaseNoise): BufferLike {
    let buf = this.buffers.get(kind);
    if (!buf) {
      const data = generateNoise(kind, ctx.sampleRate);
      buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.getChannelData(0).set(data);
      this.buffers.set(kind, buf);
    }
    return buf;
  }

  private buildVoice(ctx: ContextLike, sound: SoundId): Voice | null {
    if (!this.master) return null;
    const fade = ctx.createGain();
    const level = ctx.createGain();
    fade.connect(level);
    level.connect(this.master);
    const sources: { stop(t?: number): void }[] = [];
    const nodes: NodeLike[] = [fade, level];
    for (const layer of recipes[sound]) this.buildLayer(ctx, layer, fade, sources, nodes);
    return {
      sound,
      fade,
      level,
      stop: (at) => {
        for (const s of sources) {
          try { s.stop(at); } catch { /* already stopped */ }
        }
        window.setTimeout(() => {
          for (const n of nodes) {
            try { n.disconnect(); } catch { /* already disconnected */ }
          }
        }, Math.max(0, (at - ctx.currentTime) * 1000) + 200);
      },
    };
  }

  private buildLayer(ctx: ContextLike, layer: Layer, out: GainLike, sources: { stop(t?: number): void }[], nodes: NodeLike[]): void {
    const src = ctx.createBufferSource();
    src.buffer = this.buffer(ctx, layer.noise);
    src.loop = true;
    src.start(0);
    sources.push(src);
    nodes.push(src);
    let tail: NodeLike = src;
    let firstLowpass: FilterLike | null = null;
    for (const spec of layer.filters) {
      const f = ctx.createBiquadFilter();
      f.type = spec.type;
      f.frequency.value = spec.frequency;
      f.Q.value = spec.q ?? 0.707;
      tail.connect(f);
      tail = f;
      nodes.push(f);
      if (spec.type === 'lowpass' && !firstLowpass) firstLowpass = f;
    }
    const g = ctx.createGain();
    g.gain.value = layer.gain;
    tail.connect(g);
    g.connect(out);
    nodes.push(g);
    const lfo = (spec: { rate: number; depth: number }, param: ParamLike): void => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = spec.rate;
      const depth = ctx.createGain();
      depth.gain.value = spec.depth;
      osc.connect(depth);
      depth.connect(param);
      osc.start(0);
      sources.push(osc);
      nodes.push(osc, depth);
    };
    for (const spec of layer.amplitudeLfos ?? []) lfo(spec, g.gain);
    if (layer.filterLfo && firstLowpass) lfo(layer.filterLfo, firstLowpass.frequency);
  }
}


/** The real engine, created on first use. Returns null where Web Audio is missing. */
let shared: SoundEngine | null = null;
export function sharedSoundEngine(): SoundEngine {
  shared ??= new SoundEngine(() => {
    const w = window as unknown as { AudioContext?: new () => ContextLike; webkitAudioContext?: new () => ContextLike };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    try {
      return new Ctor();
    } catch {
      return null;
    }
  });
  return shared;
}
