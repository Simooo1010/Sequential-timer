/** Pure spatial navigation: which box is next when an arrow is pressed. */
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Gap between two intervals; 0 when they overlap. */
function gap(a1: number, a2: number, b1: number, b2: number): number {
  return Math.max(0, b1 - a2, a1 - b2);
}

/** Index of the best box in that direction, or null when there is none. */
export function nextIndex(from: Box, boxes: readonly Box[], direction: Direction): number | null {
  const vertical = direction === 'up' || direction === 'down';
  const sign = direction === 'down' || direction === 'right' ? 1 : -1;
  const mid = (b: Box) => (vertical ? (b.top + b.bottom) / 2 : (b.left + b.right) / 2);
  const cross = (b: Box) => (vertical ? (b.left + b.right) / 2 : (b.top + b.bottom) / 2);
  let best: number | null = null;
  let bestScore = Infinity;
  boxes.forEach((box, i) => {
    if ((mid(box) - mid(from)) * sign <= 1) return;
    const along = vertical ? gap(from.top, from.bottom, box.top, box.bottom) : gap(from.left, from.right, box.left, box.right);
    const across = vertical ? gap(from.left, from.right, box.left, box.right) : gap(from.top, from.bottom, box.top, box.bottom);
    // Left and right stay on the same row.
    if (!vertical && across > 0) return;
    const score = along + across * 3 + Math.abs(cross(box) - cross(from)) * 0.1;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}
