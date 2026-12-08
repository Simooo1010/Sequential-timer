/** Ruler under the plan tape: tick labels in minutes, about 4 to 8 ticks whatever the total. */
export function rulerTicks(totalSeconds: number): number[] {
  const totalMinutes = totalSeconds / 60;
  if (totalMinutes <= 0) return [];
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 240];
  const step = steps.find((s) => totalMinutes / s <= 8) ?? 480;
  const ticks: number[] = [];
  for (let m = 0; m <= totalMinutes + 1e-9; m += step) ticks.push(m);
  return ticks;
}

const MAX_SECONDS = 24 * 60 * 60;

/**
 * New duration while the edge of a block is dragged: whole steps of
 * `stepMinutes` (1, or 5 with Shift), at least one step, at most 24 h.
 * `deltaPx` is the pointer travel; `pxPerMinute` the tape scale.
 */
export function resizedSeconds(startSeconds: number, deltaPx: number, pxPerMinute: number, stepMinutes: number): number {
  if (!(pxPerMinute > 0)) return startSeconds;
  const steps = Math.round(deltaPx / pxPerMinute / stepMinutes);
  if (steps === 0) return startSeconds;
  const step = stepMinutes * 60;
  // Snap to the step grid first, so 25:30 + 1 step = 26:00, not 26:30.
  const snapped = steps > 0 ? Math.floor(startSeconds / step) * step : Math.ceil(startSeconds / step) * step;
  return Math.min(MAX_SECONDS, Math.max(step, snapped + steps * step));
}

/** Index where a dragged block lands: the number of other block centres before the pointer. */
export function dropIndex(centres: readonly number[], from: number, pointer: number): number {
  let index = 0;
  centres.forEach((c, i) => {
    if (i !== from && pointer > c) index++;
  });
  return index;
}
