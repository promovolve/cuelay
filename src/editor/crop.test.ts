import { describe, expect, it } from 'vitest';
import { resizeCrop, toPixels } from './crop';

const bounds = { x: 100, y: 50, width: 200, height: 100 };
const start = { x: 120, y: 60, width: 50, height: 40 };

describe('resizeCrop', () => {
  it("'move' keeps the size and stays inside", () => {
    expect(resizeCrop(start, 'move', 500, -500, bounds)).toEqual({ x: 250, y: 50, width: 50, height: 40 });
  });
  it("'se' grows to the image edge, no further", () => {
    expect(resizeCrop(start, 'se', 1000, 1000, bounds)).toEqual({ x: 120, y: 60, width: 180, height: 90 });
  });
  it("'nw' moves the top-left corner, clamped", () => {
    expect(resizeCrop(start, 'nw', -1000, -1000, bounds)).toEqual({ x: 100, y: 50, width: 70, height: 50 });
  });
  it('never under MIN_SIZE', () => {
    expect(resizeCrop(start, 'e', -1000, 0, bounds)).toMatchObject({ x: 120, width: 8 });
    expect(resizeCrop(start, 'n', 0, 1000, bounds)).toMatchObject({ y: 92, height: 8 });
  });
});

describe('toPixels', () => {
  it('scales from shown to the image', () => {
    expect(toPixels({ x: 150, y: 75, width: 100, height: 50 }, bounds, { width: 400, height: 200 })).toEqual({ x: 100, y: 50, width: 200, height: 100 });
  });
  it('rounds, stays inside, at least 1×1', () => {
    expect(toPixels({ x: 299.9, y: 149.9, width: 0.05, height: 0.05 }, bounds, { width: 20, height: 10 })).toEqual({ x: 19, y: 9, width: 1, height: 1 });
  });
});
