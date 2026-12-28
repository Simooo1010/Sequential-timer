import { describe, expect, it } from 'vitest';
import { isTvUserAgent } from '../../src/tv/detect';
import { nextIndex, type Box } from '../../src/tv/geometry';

const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, right: left + width, bottom: top + height });

describe('TV detection', () => {
  it('needs the TV app mark', () => {
    expect(isTvUserAgent('Mozilla/5.0 (Linux; Android 11; wv) Chrome/142 StepClockTV/1')).toBe(true);
    expect(isTvUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/142')).toBe(false);
  });
});

describe('TV arrow navigation', () => {
  const from = box(200, 200);
  it('moves to the nearest control in that direction', () => {
    const boxes = [box(200, 400), box(200, 260), box(200, 100), box(340, 200), box(60, 200)];
    expect(nextIndex(from, boxes, 'down')).toBe(1);
    expect(nextIndex(from, boxes, 'up')).toBe(2);
    expect(nextIndex(from, boxes, 'right')).toBe(3);
    expect(nextIndex(from, boxes, 'left')).toBe(4);
  });
  it('keeps left and right on the same row and stops at the edge', () => {
    expect(nextIndex(from, [box(400, 300)], 'right')).toBeNull();
    expect(nextIndex(from, [], 'down')).toBeNull();
  });
});
