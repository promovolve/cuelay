// @vitest-environment happy-dom
import { SHAPES } from '../creative/creative';
import { shapePath, shapeSvg } from './shape';

const nums = (d: string) => [...d.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(m => Number(m[0]));

test('every shape is drawn, with no broken number, down to a box smaller than its outline', () => {
  for (const s of SHAPES) for (const [w, h, t] of [[200, 100, 4], [8, 8, 40], [300, 20, 0]]) {
    const d = shapePath(s, w, h, t);
    expect(d).toMatch(/^M/);
    expect(d).not.toMatch(/NaN|Infinity|undefined/);
  }
});

test("a star touches all four sides, its outline inside the box", () => {
  const p = nums(shapePath('star', 200, 100, 10));
  const xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
  for (const [got, want] of [[Math.min(...xs), 5], [Math.max(...xs), 195], [Math.min(...ys), 5], [Math.max(...ys), 95]]) expect(got).toBeCloseTo(want, 6);
});

test('an arrow is a line and a head: the line dashed, the head solid in its colour', () => {
  const svg = shapeSvg({ kind: 'shape', shape: 'arrow', dashed: true }, { fill: '#00ff00', borderWidth: 5, borderColor: '#ff0000' }, { width: 100, height: 24 });
  const [line, head] = [...svg.querySelectorAll('path')];
  expect([line.getAttribute('d'), line.getAttribute('fill'), line.getAttribute('stroke-dasharray')]).toEqual(['M0 12H80', 'none', '15 10']);
  expect([head.getAttribute('d'), head.getAttribute('fill'), head.getAttribute('stroke-dasharray')]).toEqual(['M80 2L100 12L80 22Z', '#ff0000', null]);
});
