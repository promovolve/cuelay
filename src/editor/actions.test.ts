import { addAsset, addLayer, deleteLayers, duplicateLayers, moveLayers, reorder, setBox, setReference, updateLayer } from './actions';
import { emptyProject, type Project } from '../project/project';
import { parseCreative } from '../creative/creative';

function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !ArrayBuffer.isView(v)) { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
}
/** A frozen project with layers text-1, box-2, box-3 (bottom to top). */
function three(): Project {
  let p = emptyProject();
  for (const kind of ['text', 'box', 'box'] as const) p = addLayer(p, kind).project;
  return deepFreeze(p);
}
const ids = (p: Project) => p.creative.layers.map(l => l.id);
const box = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!.box;

test('addLayer centres and numbers ids', () => {
  const a = addLayer(emptyProject(), 'text');
  const b = addLayer(a.project, 'box');
  const c = addLayer(b.project, 'image', { src: 'assets/a.png', width: 100, height: 50 });
  expect([a.id, b.id, c.id]).toEqual(['text-1', 'box-2', 'image-3']);
  expect(ids(c.project)).toEqual(['text-1', 'box-2', 'image-3']);
  for (const l of c.project.creative.layers) {
    expect(l.box.x + l.box.width / 2).toBe(320);
    expect(l.box.y + l.box.height / 2).toBe(180);
    expect(l).toMatchObject({ timing: { in: 0, out: 30 }, enter: 'fade', exit: 'fade' });
  }
  expect(box(c.project, 'image-3')).toMatchObject({ width: 100, height: 50 });
  expect(c.project.creative.layers[2].content).toEqual({ kind: 'image', src: 'assets/a.png', fit: 'contain' });
  expect(() => parseCreative(c.project.creative)).not.toThrow();
});

test('addLayer does not reuse the id of a deleted layer that is still the highest', () => {
  const p = deleteLayers(three(), ['box-2']);
  expect(addLayer(p, 'box').id).toBe('box-4');
});

test('setBox rounds and clamps to 8', () => {
  const p = setBox(three(), 'box-2', { x: 10.4, y: 19.6, width: 3, height: 100.5 });
  expect(box(p, 'box-2')).toMatchObject({ x: 10, y: 20, width: 8, height: 101, h: 'start', v: 'start' });
  expect(box(setBox(p, 'box-2', { h: 'end' }), 'box-2')).toMatchObject({ x: 10, width: 8, h: 'end' });
});

test('moveLayers moves only the given ids', () => {
  const before = three();
  const p = moveLayers(before, ['text-1', 'box-3'], 5, -7);
  expect(box(p, 'text-1').x).toBe(box(before, 'text-1').x + 5);
  expect(box(p, 'box-3').y).toBe(box(before, 'box-3').y - 7);
  expect(p.creative.layers[1]).toBe(before.creative.layers[1]);
});

test('updateLayer changes one layer', () => {
  const before = three();
  const p = updateLayer(before, 'box-2', l => ({ ...l, name: 'CTA' }));
  expect(p.creative.layers.map(l => l.name)).toEqual([before.creative.layers[0].name, 'CTA', before.creative.layers[2].name]);
});

test('deleteLayers', () => {
  expect(ids(deleteLayers(three(), ['text-1', 'box-3']))).toEqual(['box-2']);
});

test('duplicate offsets and keeps order above the source', () => {
  const before = three();
  const d = duplicateLayers(before, ['text-1', 'box-2']);
  expect(d.ids).toEqual(['text-4', 'box-5']);
  expect(ids(d.project)).toEqual(['text-1', 'text-4', 'box-2', 'box-5', 'box-3']);
  expect(box(d.project, 'text-4')).toEqual({ ...box(before, 'text-1'), x: box(before, 'text-1').x + 16, y: box(before, 'text-1').y + 16 });
  expect(() => parseCreative(d.project.creative)).not.toThrow();
});

test('reorder', () => {
  const p = three();
  expect(ids(reorder(p, 'text-1', 'up'))).toEqual(['box-2', 'text-1', 'box-3']);
  expect(ids(reorder(p, 'text-1', 'top'))).toEqual(['box-2', 'box-3', 'text-1']);
  expect(ids(reorder(p, 'box-3', 'down'))).toEqual(['text-1', 'box-3', 'box-2']);
  expect(ids(reorder(p, 'box-3', 'bottom'))).toEqual(['box-3', 'text-1', 'box-2']);
  expect(ids(reorder(p, 'box-3', 'up'))).toEqual(ids(p)); // already on top
  expect(ids(reorder(p, 'text-1', 'down'))).toEqual(ids(p));
});

test('setReference clamps timings', () => {
  let p = three();
  p = updateLayer(p, 'box-2', l => ({ ...l, timing: { in: 25, out: 28 } }));
  p = setReference(deepFreeze(p), { name: 'v.mp4', width: 1280, height: 720, duration: 20 });
  expect(p.reference).toEqual({ name: 'v.mp4', width: 1280, height: 720, duration: 20 });
  expect(p.creative.frame).toEqual({ width: 1280, height: 720 });
  expect(p.creative.duration).toBe(20);
  expect(p.creative.layers[0].timing).toEqual({ in: 0, out: 20 });
  const late = p.creative.layers[1].timing as { in: number; out: number };
  expect(late.out).toBe(20);
  expect(late.in).toBeLessThan(20);
  expect(() => parseCreative(p.creative)).not.toThrow();
});

test('addAsset', () => {
  const bytes = new Uint8Array([1, 2]);
  expect(addAsset(three(), 'assets/a.png', bytes).assets).toEqual({ 'assets/a.png': bytes });
});

test('actions do not mutate their input', () => {
  const p = three(); // frozen: a mutation throws
  const snapshot = JSON.stringify(p);
  addLayer(p, 'text');
  updateLayer(p, 'box-2', l => ({ ...l, name: 'x' }));
  setBox(p, 'box-2', { x: 1 });
  moveLayers(p, ['box-2'], 1, 1);
  deleteLayers(p, ['box-2']);
  duplicateLayers(p, ['box-2']);
  reorder(p, 'box-2', 'top');
  setReference(p, { name: 'v', width: 100, height: 100, duration: 5 });
  addAsset(p, 'assets/a.png', new Uint8Array(1));
  expect(JSON.stringify(p)).toBe(snapshot);
});
