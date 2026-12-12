import type { Layer } from './creative';
import { fixture } from './fixture';
import { contentsOf, syncBoxes } from './boxes';

const base = fixture().layers[0];
const b: Layer = { ...base, id: 'b', box: { x: 100, y: 50, width: 200, height: 100, h: 'start', v: 'start' }, timing: { in: 1, out: 5 }, enter: 'slide', exit: 'fade', transition: 0.5, content: { kind: 'box' } };
const t: Layer = { ...base, id: 't', inBox: 'b', box: { x: 120, y: 60, width: 50, height: 20, h: 'start', v: 'start' } };
const x: Layer = { ...base, id: 'x' };
const at = (ls: Layer[], id: string) => ls.find(l => l.id === id)!;

test('nothing in a box: the same array back', () => {
  const ls = [b, x];
  expect(syncBoxes(ls, ls)).toBe(ls);
});

test('a layer whose box is gone goes free, keeping its timing', () => {
  const out = syncBoxes([b, t], [{ ...t, timing: b.timing }]);
  expect('inBox' in out[0]).toBe(false);
  expect(out[0].timing).toEqual(b.timing);
});

test("contents take the box's timing, entrance, exit and transition", () => {
  const out = at(syncBoxes([b, t], [b, t]), 't');
  expect([out.timing, out.enter, out.exit, out.transition]).toEqual([b.timing, 'slide', 'fade', 0.5]);
  const none = at(syncBoxes([b, t], [{ ...b, transition: undefined }, { ...t, transition: 2 }]), 't');
  expect('transition' in none).toBe(false);
});

test('a moved box moves its contents; a content moved with it moves once', () => {
  const moved = { ...b, box: { ...b.box, x: 110, y: 40 } };
  expect(at(syncBoxes([b, t], [moved, t]), 't').box).toMatchObject({ x: 130, y: 50 });
  const both = { ...t, box: { ...t.box, x: 130, y: 50 } };
  expect(at(syncBoxes([b, t], [moved, both]), 't').box).toMatchObject({ x: 130, y: 50 });
  const resized = { ...b, box: { ...b.box, width: 300 } };
  expect(at(syncBoxes([b, t], [resized, t]), 't').box).toEqual(t.box); // same corner: same offset
});

test('contents come right after their box, in their order', () => {
  const u = { ...t, id: 'u' };
  expect(syncBoxes([t, x, b, u], [t, x, b, u]).map(l => l.id)).toEqual(['x', 'b', 't', 'u']);
  expect(contentsOf([b, t, x, u], 'b').map(l => l.id)).toEqual(['t', 'u']);
});

test('a layer whose box is gone still shows only where its card did', () => {
  const screen: Layer = { ...b, placement: 'screen', orientation: 'portrait' };
  const out = syncBoxes([screen, t], [{ ...t, timing: b.timing }]);
  expect(out[0]).toMatchObject({ placement: 'screen', orientation: 'portrait' });
  expect('placement' in syncBoxes([b, t], [{ ...t, timing: b.timing }])[0]).toBe(false);
});
