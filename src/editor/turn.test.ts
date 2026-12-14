import { resized, toFrame, toLocal, turnAngle, turnCss, turnedBounds, turnedResize, wrapAngle } from './turn';
import type { Box, Layer } from '../creative/creative';

const layer = (id: string, box: Partial<Box>, more: Partial<Layer> = {}): Layer => ({
  id, name: id, box: { x: 0, y: 0, width: 100, height: 50, h: 'start', v: 'start', ...box },
  timing: { in: 0, out: 1 }, enter: 'none', exit: 'none', style: {}, content: { kind: 'box' }, ...more,
});
const near = (p: { x: number; y: number }, x: number, y: number) => { expect(p.x).toBeCloseTo(x, 9); expect(p.y).toBeCloseTo(y, 9); };

test('wrapAngle brings any angle into (−180, 180]', () => {
  expect([190, -180, 360, 45, 0].map(wrapAngle)).toEqual([-170, 180, 0, 45, 0]);
});

test('toLocal and toFrame: through a layer’s own turn about its centre', () => {
  const l = layer('a', {}, { rotate: 90 });
  near(toLocal(l, [l], { x: 50, y: 25 }), 50, 25);
  near(toLocal(l, [l], { x: 50, y: 75 }), 100, 25);
  for (const p of [{ x: 3, y: 7 }, { x: 100, y: 0 }, { x: -20, y: 60 }]) { const q = toFrame(l, [l], toLocal(l, [l], p)); near(q, p.x, p.y); }
});

test('toLocal: through its box’s turn too', () => {
  const b = layer('b', { width: 100, height: 100 }, { rotate: 90 });
  const t = layer('t', { x: 10, y: 10, width: 20, height: 20 }, { inBox: 'b' });
  near(toLocal(t, [b, t], { x: 90, y: 10 }), 10, 10);
  near(toFrame(t, [b, t], { x: 20, y: 20 }), 80, 20); // its centre, as drawn
});

test('turnedBounds: the outer bounds of the turned corners', () => {
  const l = layer('a', {}, { rotate: 90 });
  const r = turnedBounds(l, [l]);
  for (const [k, v] of Object.entries({ x: 25, y: -25, width: 50, height: 100 })) expect(r[k as keyof typeof r]).toBeCloseTo(v, 9);
  expect(turnedBounds(layer('u', { x: 5 }), [])).toEqual({ x: 5, y: 0, width: 100, height: 50 });
});

test('turnCss draws an element at the box where the layer is drawn', () => {
  expect(turnCss(layer('u', {}), [])).toBe('');
  const l = layer('a', {}, { rotate: 90 });
  // The box's top-left corner (0,0) is drawn at (75,-25): translate there, then turn.
  expect(turnCss(l, [l])).toBe('translate(75px,-25px) rotate(90deg)');
});

test('turnedResize: along the layer’s own sides, the opposite edge staying put on screen', () => {
  const l = layer('a', {}, { rotate: 90 });
  const westMiddle = (box: Box) => toFrame({ ...l, box }, [l], { x: box.x, y: box.y + box.height / 2 });
  const was = westMiddle(l.box);
  const box = { ...l.box, ...turnedResize(l, [l], 'e', 0, 20) }; // screen down = the layer's own +x
  expect(box.width).toBe(120);
  expect(box.height).toBe(50);
  near(westMiddle(box), was.x, was.y);
});

test('turnedResize keeps a picture’s shape', () => {
  const l = layer('a', {}, { rotate: 30 });
  const box = { ...l.box, ...turnedResize(l, [l], 'se', 30, 10, 2) };
  expect(box.width / box.height).toBeCloseTo(2, 9);
});

test('turnedResize of an unturned layer is resized', () => {
  const l = layer('a', { x: 10, y: 20 });
  for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    const a = { ...l.box, ...resized(l.box, h, 13, -7) }, b = { ...l.box, ...turnedResize(l, [l], h, 13, -7) };
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(b[k]).toBeCloseTo(a[k], 9);
  }
});

test('turnAngle: round the centre on screen, Shift by 15°', () => {
  const l = layer('a', {}); // centre (50,25)
  expect(turnAngle(l, [l], { x: 50, y: 0 }, { x: 80, y: 25 }, false)).toBeCloseTo(90, 9);
  const at52 = { x: 50 + 30 * Math.cos((-90 + 52) * Math.PI / 180), y: 25 + 30 * Math.sin((-90 + 52) * Math.PI / 180) };
  expect(turnAngle(l, [l], { x: 50, y: 0 }, at52, true)).toBe(45);
  expect(turnAngle({ ...l, rotate: 170 }, [l], { x: 50, y: 0 }, { x: 80, y: 25 }, false)).toBeCloseTo(-100, 9);
});
