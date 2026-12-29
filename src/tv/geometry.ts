/** Pure spatial navigation: which box is next when an arrow is pressed. */
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Controls this close in height count as the same row. */
const ROW = 48;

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
  const found: { i: number; along: number; across: number; off: number }[] = [];
  boxes.forEach((box, i) => {
    if ((mid(box) - mid(from)) * sign <= 1) return;
    const along = vertical ? gap(from.top, from.bottom, box.top, box.bottom) : gap(from.left, from.right, box.left, box.right);
    const across = vertical ? gap(from.left, from.right, box.left, box.right) : gap(from.top, from.bottom, box.top, box.bottom);
    // Left and right stay on the same row.
    if (!vertical && across > 0) return;
    found.push({ i, along, across, off: Math.abs(cross(box) - cross(from)) });
  });
  // Up and down stop at the nearest row, even off to the side, so no row is jumped over.
  const nearest = Math.min(...found.map((f) => f.along));
  const row = vertical ? found.filter((f) => f.along <= nearest + ROW) : found;
  const score = (f: (typeof found)[number]) => (vertical ? f.across : f.along) + f.off * 0.1 + f.along * 0.01;
  const best = row.sort((a, b) => score(a) - score(b))[0];
  return best?.i ?? null;
}
