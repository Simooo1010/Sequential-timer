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
