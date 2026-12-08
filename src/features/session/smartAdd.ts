/**
 * Smart "Add time" suggestions shown while an activity runs.
 *
 * The prediction is local and needs no network. It combines three signals:
 * 1. History: how much time the user added before to activities with the
 *    same or a similar name (planned time versus time actually given).
 * 2. Context: the activity length, its kind, and keywords in its name.
 * 3. Fallback: steps scaled to the planned length.
 */
import type { Activity, Session } from '../../domain/schema';

/** Rounded steps that read well on a button, in minutes. */
const NICE = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120] as const;

function nice(minutes: number): number {
  let best: number = NICE[0];
  for (const n of NICE) if (Math.abs(n - minutes) < Math.abs(best - minutes)) best = n;
  return best;
}

/** Lower case, accents removed, split into words of two letters or more. */
export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

/** Jaccard similarity of the name words, 0 to 1. */
export function nameSimilarity(a: string, b: string): number {
  const x = new Set(nameTokens(a));
  const y = new Set(nameTokens(b));
  if (x.size === 0 || y.size === 0) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}

const SHORT_WORDS = ['break', 'pausa', 'rest', 'riposo', 'caffe', 'coffee', 'stretch', 'water', 'acqua', 'snack'];
const LONG_WORDS = ['meeting', 'riunione', 'call', 'study', 'studio', 'studiare', 'write', 'scrivere', 'code', 'coding', 'project', 'progetto', 'deep', 'lezione', 'lesson', 'workout', 'allenamento'];

/** Steps from the planned length only, in minutes. */
export function baseSteps(durationSeconds: number): [number, number] {
  const m = durationSeconds / 60;
  if (m <= 10) return [1, 3];
  if (m <= 30) return [2, 5];
  if (m <= 60) return [5, 10];
  if (m <= 120) return [10, 15];
  return [15, 30];
}

/**
 * Minutes added to activities like `activity` in past sessions. One sample
 * per session and activity: all time given across its visits minus the
 * planned time. Samples are weighted by name similarity (at least 0.5).
 */
export function addedSamples(activity: Activity, history: readonly Session[]): { minutes: number; weight: number }[] {
  const out: { minutes: number; weight: number }[] = [];
  for (const s of history) {
    for (const a of s.plan.activities) {
      const sim = a.name.trim().toLowerCase() === activity.name.trim().toLowerCase() ? 1 : nameSimilarity(a.name, activity.name);
      if (sim < 0.5 || a.kind !== activity.kind) continue;
      const visits = s.visits.filter((v) => v.activityId === a.id);
      if (visits.length === 0) continue;
      const given = visits.reduce((t, v) => t + v.allottedMs, 0) / 1000;
      const added = (given - a.durationSeconds) / 60;
      if (added > 0.5) out.push({ minutes: added, weight: sim });
    }
  }
  return out;
}

function weightedQuantile(samples: { minutes: number; weight: number }[], q: number): number {
  const sorted = [...samples].sort((a, b) => a.minutes - b.minutes);
  const total = sorted.reduce((t, s) => t + s.weight, 0);
  let acc = 0;
  for (const s of sorted) {
    acc += s.weight;
    if (acc >= q * total) return s.minutes;
  }
  return sorted.at(-1)?.minutes ?? 0;
}

/**
 * Two suggested steps in minutes, smaller first and always different.
 * `history` is the list of finished sessions; the current session may be
 * included too, so the app learns within a session.
 */
export function suggestAddMinutes(activity: Activity, history: readonly Session[]): [number, number] {
  let [a, b] = baseSteps(activity.durationSeconds);
  const words = new Set(nameTokens(activity.name));
  if (activity.kind === 'break' || SHORT_WORDS.some((w) => words.has(w))) {
    [a, b] = [Math.max(1, Math.round(a / 2)), Math.max(2, Math.round(b / 2))];
  } else if (LONG_WORDS.some((w) => words.has(w)) && activity.durationSeconds >= 20 * 60) {
    b = b * 1.5;
  }
  const samples = addedSamples(activity, history);
  const weight = samples.reduce((t, s) => t + s.weight, 0);
  if (weight >= 1) {
    // Trust history more as it grows: full trust from three good samples.
    const trust = Math.min(1, weight / 3);
    a = a * (1 - trust) + weightedQuantile(samples, 0.5) * trust;
    b = b * (1 - trust) + weightedQuantile(samples, 0.85) * trust;
  }
  const first = nice(a);
  let second = nice(Math.max(b, first * 2));
  if (second <= first) second = NICE.find((n) => n > first) ?? first * 2;
  return [first, Math.min(second, 24 * 60)];
}
