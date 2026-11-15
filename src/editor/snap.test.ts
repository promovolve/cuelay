import { snap, type Rect } from './snap';

const FRAME = { width: 640, height: 360 };
const rect = (x: number, y: number, width = 100, height = 50): Rect => ({ x, y, width, height });

test("snaps the left edge to another rect's right edge within 4 px", () => {
  const other = rect(100, 200); // right edge at 200
  expect(snap(rect(203, 30), [other], FRAME)).toMatchObject({ dx: -3, guides: [{ axis: 'x', at: 200 }] });
  expect(snap(rect(196, 30), [other], FRAME).dx).toBe(4);
});

test('snaps the centre to the frame centre', () => {
  const s = snap(rect(268, 157), [], FRAME); // centre at 318, 182
  expect([s.dx, s.dy]).toEqual([2, -2]);
});

test('does not snap at 5 px', () => {
  const s = snap(rect(205, 30), [rect(100, 200)], FRAME);
  expect(s).toEqual({ dx: 0, dy: 0, guides: [] });
});

test('picks the nearest candidate per axis', () => {
  // x: the left edge is 3 from one rect's right edge (200) and 1 from another's left edge (204).
  const s = snap(rect(203, 100), [rect(100, 300), rect(204, 250)], FRAME);
  expect(s.dx).toBe(1);
  expect(s.dy).toBe(0); // nothing near on y: the axes are independent
  // y alone: top edge 2 above a rect's bottom edge, x far from everything.
  const t = snap(rect(431, 98, 33, 33), [rect(10, 50)], FRAME);
  expect([t.dx, t.dy]).toEqual([0, 2]);
});

test('returns guides at the snapped coordinates', () => {
  const s = snap(rect(268, 157), [], FRAME);
  expect(s.guides).toEqual([{ axis: 'x', at: 320 }, { axis: 'y', at: 180 }]);
  // The right edge to the frame's right edge, the top to the frame's top.
  expect(snap(rect(538, 2), [], FRAME)).toEqual({ dx: 2, dy: -2, guides: [{ axis: 'x', at: 640 }, { axis: 'y', at: 0 }] });
});

test('a custom threshold', () => {
  expect(snap(rect(205, 30), [rect(100, 200)], FRAME, 5).dx).toBe(-5);
  expect(snap(rect(1, 30), [], FRAME, 0).dx).toBe(0);
});
