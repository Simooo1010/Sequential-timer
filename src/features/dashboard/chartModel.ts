/**
 * Data for the dashboard focus chart (hand-built SVG, no chart package).
 * Pure functions: the screen passes `now` and the finished sessions.
 *
 * - Daily view: the last 7 local days, today last.
 * - Weekly view: the last 6 weeks (Monday start), this week last.
 * - Values are focus milliseconds (work visits only, breaks excluded), grouped
 *   by the local date a visit started (engine rule: a visit is not split).
 */
import type { Session } from '../../domain/schema';
import { focusByPeriod, localDateKey, localWeekKey } from '../../engine/stats';

export type ChartPeriod = 'day' | 'week';

export interface ChartBar {
  /** Local date key (YYYY-MM-DD); for weeks, the Monday of that week. */
  key: string;
  /** Local noon of the day (or of the Monday), for label formatting. */
  dateMs: number;
  focusMs: number;
  current: boolean;
}

export const DAY_BARS = 7;
export const WEEK_BARS = 6;

function localNoon(year: number, month: number, day: number): number {
  return new Date(year, month, day, 12).getTime();
}

/** Finished sessions only: dashboard totals count completed or ended-early sessions (SPEC 5.4). */
export function finishedSessions(sessions: readonly Session[]): Session[] {
  return sessions.filter((s) => s.state === 'completed' || s.state === 'ended-early');
}

export function chartBars(sessions: readonly Session[], period: ChartPeriod, now: number): ChartBar[] {
  const finished = finishedSessions(sessions);
  const today = new Date(now);
  const bars: ChartBar[] = [];
  if (period === 'day') {
    const totals = focusByPeriod(finished, localDateKey);
    for (let back = DAY_BARS - 1; back >= 0; back -= 1) {
      // Calendar arithmetic in local time, so daylight-saving days stay correct.
      const dateMs = localNoon(today.getFullYear(), today.getMonth(), today.getDate() - back);
      const key = localDateKey(dateMs);
      bars.push({ key, dateMs, focusMs: totals.get(key) ?? 0, current: back === 0 });
    }
    return bars;
  }
  const totals = focusByPeriod(finished, localWeekKey);
  const daysSinceMonday = (today.getDay() + 6) % 7;
  for (let back = WEEK_BARS - 1; back >= 0; back -= 1) {
    const dateMs = localNoon(today.getFullYear(), today.getMonth(), today.getDate() - daysSinceMonday - back * 7);
    const key = localDateKey(dateMs);
    bars.push({ key, dateMs, focusMs: totals.get(key) ?? 0, current: back === 0 });
  }
  return bars;
}

/** Bar heights as a share of the tallest bar (0..1). All zero when there is no focus time. */
export function barRatios(bars: readonly ChartBar[]): number[] {
  const max = Math.max(0, ...bars.map((b) => b.focusMs));
  return bars.map((b) => (max === 0 ? 0 : b.focusMs / max));
}

/** Whole minutes for display (rounded down, so a value is never overstated). */
export function focusMinutes(ms: number): number {
  return Math.floor(ms / 60_000);
}

/** One finished focus visit drawn as a block in a "week as tapes" row. */
export interface FocusPiece {
  id: string;
  ms: number;
}

/**
 * "Week as tapes" (design spec B3): for each bar (day or week), the finished
 * focus visits in start order. Breaks are not drawn. Grouping follows the same
 * rule as the bar values (local date of the visit start), so a row's pieces
 * always add up to its bar's focusMs.
 */
export function tapeRows(sessions: readonly Session[], bars: readonly ChartBar[], period: ChartPeriod): FocusPiece[][] {
  const keyOf = period === 'day' ? localDateKey : localWeekKey;
  const byKey = new Map<string, { start: number; piece: FocusPiece }[]>();
  for (const s of finishedSessions(sessions)) {
    s.visits.forEach((v, i) => {
      if (v.kind !== 'work') return;
      const ms = Math.min(v.allottedMs, v.elapsedMs);
      if (ms <= 0) return;
      const key = keyOf(v.startedAt);
      const list = byKey.get(key) ?? [];
      list.push({ start: v.startedAt, piece: { id: `${s.id}:${String(i)}`, ms } });
      byKey.set(key, list);
    });
  }
  return bars.map((b) => (byKey.get(b.key) ?? []).sort((a, c) => a.start - c.start).map((x) => x.piece));
}

/** Hour ruler for the tape rows: whole hours, the last one at or past the longest row, at most 9 labels. */
export function hourTicks(maxMs: number): number[] {
  const hours = Math.ceil(maxMs / 3_600_000);
  if (hours <= 0) return [];
  const step = Math.max(1, Math.ceil(hours / 8));
  const ticks: number[] = [];
  // The last tick is the scale of the rows, so it must reach the longest row.
  for (let h = 0; h < hours + step; h += step) ticks.push(h);
  return ticks;
}
