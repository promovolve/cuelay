import {
  addAsset, addEvent, addLayer, addScanMessage, addSqueezeback, bindLayer, deleteEvent, deleteLayers, duplicateLayers, eventProblem, eventWindow, moveLayers, placeInBand, reorder, setMemberScan,
  scanClash, setBox, setLayout, setOrientation, setPlacement, setReference, setTiming, updateEvent, updateLayer,
  addTag, deleteTag, setAd, setBaseUrl, updateTag, eventName, toggleHidden, toggleLocked, shippedCreative, putInBox, setImage, seeThroughL,
} from './actions';

describe('hide and lock', () => {
  test('toggle on and off; the list goes when it is empty', () => {
    const p = three();
    const h = toggleHidden(p, 'box-2');
    expect(h.hidden).toEqual(['box-2']);
    expect(toggleHidden(toggleHidden(h, 'text-1'), 'box-2').hidden).toEqual(['text-1']);
    expect('hidden' in toggleHidden(h, 'box-2')).toBe(false);
    const l = toggleLocked(p, 'box-3');
    expect(l.locked).toEqual(['box-3']);
    expect('locked' in toggleLocked(l, 'box-3')).toBe(false);
    expect(toggleHidden(p, 'nope')).toBe(p);
  });

  test('a locked layer is not moved', () => {
    const p = toggleLocked(three(), 'box-2');
    const boxes = (q: Project) => q.creative.layers.map(l => [l.box.x, l.box.y]);
    const at = boxes(p)[1];
    expect(boxes(moveLayers(p, ['text-1', 'box-2'], 5, 5))[1]).toEqual(at);
    expect(boxes(moveLayers(p, ['text-1', 'box-2'], 5, 5))[0]).not.toEqual(boxes(p)[0]);
  });

  test('a deleted layer leaves both lists', () => {
    const p = toggleLocked(toggleHidden(toggleHidden(three(), 'box-2'), 'text-1'), 'box-2');
    const q = deleteLayers(p, ['box-2']);
    expect([q.hidden, q.locked]).toEqual([['text-1'], undefined]);
    expect('locked' in q).toBe(false);
  });

  test('what ships leaves the hidden layers out; the copy of a hidden layer is not hidden', () => {
    const p = toggleHidden(three(), 'box-2');
    expect(shippedCreative(p).layers.map(l => l.id)).toEqual(['text-1', 'box-3']);
    const q = three();
    expect(shippedCreative(q)).toBe(q.creative); // nothing hidden: the creative itself
    const d = duplicateLayers(p, ['box-2']);
    expect(d.project.hidden).toEqual(['box-2']);
  });
});

test('eventName: the type and its number, or the type and an id from elsewhere', () => {
  expect(eventName({ id: 'pause-2', type: 'pause', at: 1, duration: 3, fallback: 'skip' })).toBe('Pause 2');
  expect(eventName({ id: 'extend-14', type: 'extend', by: 5, fallback: 'skip' })).toBe('Extend 14');
  expect(eventName({ id: 'scanned-3', type: 'scanned', duration: 5, qr: 'qr-1' })).toBe('Member scan'); // one per ad: no number
  expect(eventName({ id: 's', type: 'shrink', at: 1, duration: 3, scale: 0.6, corner: 'top-left', fallback: 'skip' })).toBe('Shrink s');
  expect(eventName({ id: 'shrink-2', type: 'mute', at: 1, duration: 3, fallback: 'skip' })).toBe('Mute shrink-2');
});
import type { PlayerEvent, TextStyle } from '../creative/creative';
import { emptyProject, parseProject, serializeProject, type Project } from '../project/project';
import { plainSnapshot } from '../vast/fixtures';
import { parseCreative } from '../creative/creative';
import { groupLayers } from './groups';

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

test('addLayer centres and numbers ids; text goes in the upper part', () => {
  const a = addLayer(emptyProject(), 'text');
  const b = addLayer(a.project, 'box');
  const c = addLayer(b.project, 'image', { src: 'assets/a.png', width: 100, height: 50 });
  expect([a.id, b.id, c.id]).toEqual(['text-1', 'box-2', 'image-3']);
  expect(ids(c.project)).toEqual(['text-1', 'box-2', 'image-3']);
  // Each on an empty frame: where its kind goes
  for (const kind of ['text', 'box', 'image'] as const) {
    const l = addLayer(emptyProject(), kind, kind === 'image' ? { src: 'assets/a.png', width: 100, height: 50 } : {}).project.creative.layers[0];
    expect(l.box.x + l.box.width / 2).toBe(320);
    if (kind !== 'text') expect(l.box.y + l.box.height / 2).toBe(180);
    expect(l).toMatchObject({ timing: { in: 0, out: 30 }, enter: 'fade', exit: 'fade' });
  }
  expect(box(c.project, 'text-1').y).toBe(54); // 15% down
  expect(box(c.project, 'image-3')).toMatchObject({ width: 100, height: 50 });
  expect(c.project.creative.layers[2].content).toEqual({ kind: 'image', src: 'assets/a.png', fit: 'contain' });
  expect(() => parseCreative(c.project.creative)).not.toThrow();
});

test('a new layer goes to the nearest free place, so the first few never cover each other; with none free it steps 16 px off', () => {
  let p = emptyProject();
  for (const kind of ['qr', 'text', 'card'] as const) p = addLayer(p, kind).project; // the usual first three
  const boxes = p.creative.layers.map(l => l.box);
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
    expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= 640 && a.y + a.height <= 360).toBe(true);
  }
  expect(boxes[0]).toMatchObject({ x: 640 - 18 - boxes[0].width, y: 360 - 18 - boxes[0].height }); // the first of each kind where it goes
  // A frame with no room left: 16 px down and right, not hidden under it
  const big = addLayer(emptyProject(), 'image', { src: 'assets/a.png', width: 400, height: 200 }).project;
  expect(addLayer(big, 'image', { src: 'assets/a.png', width: 400, height: 200 }).project.creative.layers[1].box).toMatchObject({ x: 136, y: 96 });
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

describe('groups', () => {
  /** A frozen `a b c d` (bottom to top) with `b` and `c` grouped. */
  const bc = (): Project => {
    const p = three();
    const layers = [...'abcd'].map(id => ({ ...p.creative.layers[1], id, name: id }));
    return deepFreeze({ ...p, creative: { ...p.creative, layers }, groups: [{ id: 'group-1', name: 'Group 1', layers: ['b', 'c'] }] });
  };
  const order = (p: Project) => ids(p).join(' ');

  test('a layer moving past a group jumps the whole block', () => {
    expect(order(reorder(bc(), 'a', 'up'))).toBe('b c a d');
    expect(order(reorder(bc(), 'd', 'down'))).toBe('a d b c');
    expect(order(reorder(bc(), 'a', 'top'))).toBe('b c d a');
    expect(order(reorder(bc(), 'd', 'bottom'))).toBe('d a b c');
  });

  test('a member moves only inside its group', () => {
    const p = bc();
    expect(reorder(p, 'c', 'up')).toBe(p);
    expect(reorder(p, 'b', 'down')).toBe(p);
    expect(order(reorder(p, 'b', 'up'))).toBe('a c b d');
    expect(order(reorder(p, 'c', 'down'))).toBe('a c b d');
    expect(order(reorder(p, 'b', 'top'))).toBe('a c b d');
    expect(order(reorder(p, 'c', 'bottom'))).toBe('a c b d');
    expect(reorder(p, 'c', 'top')).toBe(p);
  });

  test("a copy joins its source's group, even above the top member", () => {
    const d = duplicateLayers(bc(), ['c', 'd']);
    expect(d.ids).toEqual(['box-1', 'box-2']);
    expect(order(d.project)).toBe('a b c box-1 d box-2');
    expect(d.project.groups).toEqual([{ id: 'group-1', name: 'Group 1', layers: ['b', 'c', 'box-1'] }]);
    expect(parseProject(serializeProject(d.project))).toEqual(d.project);
  });

  test('duplicating a whole group makes a second group above it', () => {
    const d = duplicateLayers(bc(), ['b', 'c']);
    expect(d.ids).toEqual(['box-1', 'box-2']);
    expect(order(d.project)).toBe('a b c box-1 box-2 d');
    expect(d.project.groups).toEqual([
      { id: 'group-1', name: 'Group 1', layers: ['b', 'c'] },
      { id: 'group-2', name: 'Group 1 copy', layers: ['box-1', 'box-2'] },
    ]);
    expect(parseProject(serializeProject(d.project))).toEqual(d.project);
  });

  test('a whole group and a loose layer duplicated together: a new group, and the loose copy above its source', () => {
    const d = duplicateLayers(bc(), ['d', 'c', 'b']);
    expect(order(d.project)).toBe('a b c box-1 box-2 d box-3');
    expect(d.project.groups.map(g => g.layers)).toEqual([['b', 'c'], ['box-1', 'box-2']]);
  });

  test('deleting some members keeps the group with the rest', () => {
    expect(deleteLayers(bc(), ['c', 'd']).groups).toEqual([{ id: 'group-1', name: 'Group 1', layers: ['b'] }]);
    const p = bc();
    expect(deleteLayers(p, ['a']).groups).toBe(p.groups);
  });

  test('deleting the last member removes the group', () => {
    const p = deleteLayers(bc(), ['b', 'c']);
    expect(order(p)).toBe('a d');
    expect(p.groups).toEqual([]);
    expect(parseProject(serializeProject(p))).toEqual(p);
  });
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

test('a new layer is drawn for the frame: on 1920×1080 it is three times its 640×360 size, type included', () => {
  const small = emptyProject();
  const big = setReference(emptyProject(), { name: 'v', width: 1920, height: 1080, duration: 30 });
  for (const kind of ['text', 'card', 'qr'] as const) {
    const a = addLayer(small, kind), b = addLayer(big, kind);
    const la = a.project.creative.layers[0], lb = b.project.creative.layers[0];
    expect([lb.box.width, lb.box.height]).toEqual([la.box.width * 3, la.box.height * 3]);
    if (la.content.kind === 'text' && lb.content.kind === 'text') expect(lb.content.style.size).toBe(la.content.style.size * 3);
    if (la.content.kind === 'card' && lb.content.kind === 'card') expect(lb.content.text.size).toBe(la.content.text.size * 3);
    expect(lb.box.x + lb.box.width).toBeLessThanOrEqual(1920); // still in the frame
  }
  expect(addLayer(big, 'image', { width: 50, height: 40 }).project.creative.layers[0].box).toMatchObject({ width: 50, height: 40 }); // a given size is kept
});

test('a new frame refits the layers: they look as they did, a QR stays square', () => {
  let p = emptyProject();
  for (const kind of ['qr', 'text', 'card'] as const) p = addLayer(p, kind).project;
  const before = p.creative; // 640×360
  const q = setReference(deepFreeze(p), { name: 'v', width: 1920, height: 1080, duration: 30 });
  q.creative.layers.forEach((l, i) => {
    const b = before.layers[i].box;
    expect(l.box).toMatchObject({ x: b.x * 3, y: b.y * 3, width: b.width * 3, height: b.height * 3 });
  });
  const [qr, text, card] = q.creative.layers;
  expect(qr.box.width).toBe(qr.box.height);
  const pill = setReference(updateLayer(p, qr.id, l => ({ ...l, style: { radius: 'pill' } })), { name: 'v', width: 1920, height: 1080, duration: 30 });
  expect(pill.creative.layers[0].style.radius).toBe('pill'); // a pill stays a pill
  expect(text.content.kind === 'text' && text.content.style.size).toBe((before.layers[1].content as { style: TextStyle }).style.size * 3);
  expect(card.content.kind === 'card' && card.content.text.size).toBe((before.layers[2].content as { text: TextStyle }).text.size * 3);
  // Portrait: sizes by the smaller ratio, the centre where it was.
  const v = setReference(p, { name: 'v', width: 360, height: 640, duration: 30 }).creative.layers[0].box;
  const b = before.layers[0].box, k = 360 / 640;
  expect(v.width).toBe(Math.round(b.width * k));
  expect(v.x + v.width / 2).toBeCloseTo((b.x + b.width / 2) * k, 0);
  expect(v.y + v.height / 2).toBeCloseTo((b.y + b.height / 2) * 640 / 360, 0);
  // The same frame again changes nothing.
  expect(setReference(q, { name: 'w', width: 1920, height: 1080, duration: 30 }).creative.layers).toEqual(q.creative.layers);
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
  addLayer(p, 'card');
  addLayer(p, 'marquee');
  expect(JSON.stringify(p)).toBe(snapshot);

  const q = deepFreeze(bindLayer(ok(addEvent(ok(addEvent(p, 'pause', 4)), 'extend', 0)), 'box-2', 'pause-1'));
  const snapshot2 = JSON.stringify(q);
  addEvent(q, 'shrink', 4);
  addEvent(q, 'pause', 5);
  updateEvent(q, 'pause-1', e => ({ ...e, fallback: 'skip' }));
  updateEvent(q, 'pause-1', e => ({ ...e, at: 40 } as PlayerEvent));
  eventProblem(q, q.creative.events[0]);
  eventWindow(q, q.creative.events[1]);
  deleteEvent(q, 'pause-1');
  setTiming(q, 'box-3', { in: 1, out: 2 });
  bindLayer(q, 'box-3', 'pause-1');
  bindLayer(q, 'box-2', null);
  expect(JSON.stringify(q)).toBe(snapshot2);
});

/** The project of an action that was expected to be taken. */
function ok(r: Project | { project: Project } | { error: string }): Project {
  if ('error' in r) throw new Error(r.error);
  return 'project' in r ? r.project : r;
}
const error = (r: object): string => ('error' in r ? String(r.error) : '');
const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
const event = (p: Project, id: string) => p.creative.events.find(e => e.id === id)!;

test('addLayer card and marquee defaults', () => {
  const a = addLayer(emptyProject(), 'card');
  const b = addLayer(a.project, 'marquee');
  expect([a.id, b.id]).toEqual(['card-1', 'marquee-2']);
  const text = { family: 'system-ui, sans-serif', weight: 600, align: 'left' };
  expect(layer(b.project, 'card-1')).toEqual({
    id: 'card-1', name: 'Question 1', box: { x: 180, y: 80, width: 280, height: 200, h: 'start', v: 'start' },
    timing: { in: 20, out: 30 }, /* asks in the last 10 s: over the whole video it would hide it */ enter: 'fade', exit: 'fade', style: { fill: '#ffffff', radius: 12 },
    content: {
      kind: 'card', question: 'Have you heard of this brand?', choices: ['Yes', 'No'], skip: 'Skip',
      text: { ...text, size: 18, color: '#111827', lineHeight: 1.3 }, choice: { fill: '#2563eb', color: '#ffffff', radius: 6 },
    },
    placement: 'web', // nobody answers a question on a store screen
  });
  expect(layer(b.project, 'marquee-2')).toEqual({
    id: 'marquee-2', name: 'Marquee 1', box: { x: 0, y: 312, width: 640, height: 48, h: 'both', v: 'end' },
    timing: { in: 0, out: 10 }, enter: 'none', exit: 'none', style: { fill: '#111827' },
    content: { kind: 'marquee', text: 'Your message here', style: { ...text, size: 24, color: '#ffffff', lineHeight: 1.2 } },
  });
  const short = setReference(emptyProject(), { name: 'v', width: 640, height: 360, duration: 6 });
  expect(layer(addLayer(short, 'marquee').project, 'marquee-1').timing).toEqual({ in: 0, out: 6 });
});

test('addLayer qr: 200 x 200, in the bottom-right corner and kept there, black on white, no click of its own', () => {
  const { project, id } = addLayer(emptyProject(), 'qr');
  expect(id).toBe('qr-1');
  expect(layer(project, id)).toEqual({
    id: 'qr-1', name: 'QR code 1', box: { x: 422, y: 142, width: 200, height: 200, h: 'end', v: 'end' },
    timing: { in: 0, out: 30 }, enter: 'fade', exit: 'fade', style: {},
    content: { kind: 'qr', color: '#000000', background: '#ffffff' },
  });
});

test('every added kind survives parseCreative', () => {
  let p = emptyProject();
  for (const kind of ['text', 'box', 'image', 'card', 'marquee', 'qr'] as const) p = addLayer(p, kind, { src: 'assets/a.png' }).project;
  for (const type of ['shrink', 'pause', 'mute', 'extend'] as const) p = ok(addEvent(p, type, 2));
  expect(p.creative.layers.map(l => l.content.kind)).toEqual(['text', 'box', 'image', 'card', 'marquee', 'qr']);
  expect(p.creative.events.map(e => e.id)).toEqual(['shrink-1', 'pause-2', 'mute-3', 'extend-4']);
  expect(() => parseCreative(p.creative)).not.toThrow();
});

test('addEvent at the playhead', () => {
  const r = addEvent(three(), 'shrink', 4.26);
  if ('error' in r) throw new Error(r.error);
  expect(r.id).toBe('shrink-1');
  expect(r.project.creative.events).toEqual([{ id: 'shrink-1', type: 'shrink', at: 4.3, duration: 3, scale: 0.6, corner: 'top-left', fallback: 'showAnyway' }]);
  expect(event(ok(addEvent(r.project, 'pause', 4.3)), 'pause-2')).toEqual({ id: 'pause-2', type: 'pause', at: 4.3, duration: 3, fallback: 'showAnyway' });
  expect(event(ok(addEvent(r.project, 'extend', 4.3)), 'extend-2')).toEqual({ id: 'extend-2', type: 'extend', by: 5, fallback: 'showAnyway' });
  const deleted = deleteEvent(ok(addEvent(r.project, 'pause', 10)), 'shrink-1');
  expect(ok(addEvent(deleted, 'mute', 0)).creative.events.map(e => e.id)).toEqual(['pause-2', 'mute-3']);
});

const squeezeback = () => {
  const r = addSqueezeback(setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 }), 4.26);
  if ('error' in r) throw new Error(r.error);
  return r;
};

test('addSqueezeback: a shrink and three bands filling the L the video leaves, shown with it', () => {
  const r = squeezeback();
  expect(event(r.project, r.id)).toEqual({ id: 'shrink-1', type: 'shrink', at: 4.3, duration: 3, scale: 0.6, corner: 'top-left', transition: 1, layout: 'corner', fallback: 'skip', orientation: 'landscape' });
  const bands = r.project.creative.layers;
  expect(r.layers).toEqual(bands.map(l => l.id));
  expect(bands.map(l => [l.name, l.band, l.box, l.timing])).toEqual([
    ['Side band 1', 'vertical', { x: 600, y: 0, width: 400, height: 300, h: 'scale', v: 'scale' }, { event: 'shrink-1' }],
    ['Bottom band 2', 'horizontal', { x: 0, y: 300, width: 600, height: 200, h: 'scale', v: 'scale' }, { event: 'shrink-1' }],
    ['Corner band 3', 'corner', { x: 600, y: 300, width: 400, height: 200, h: 'scale', v: 'scale' }, { event: 'shrink-1' }],
  ]);
  expect(bands.map(l => l.content.kind)).toEqual(['box', 'box', 'box']);
  expect(bands.every(l => l.enter === 'none' && l.exit === 'none')).toBe(true);
  expect(() => parseCreative(r.project.creative)).not.toThrow();
  expect(addSqueezeback(r.project, 5)).toMatchObject({ error: expect.stringMatching(/^Overlaps Squeezeback 1/) });
});

describe("a shrink's video eases back for its transition after it ends", () => {
  const withA = () => {
    const p0 = setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 });
    const a = addEvent(p0, 'shrink', 5);
    if ('error' in a) throw new Error(a.error);
    return updateEvent(a.project, a.id, e => ({ ...e, transition: 1 }));
  };
  const ok = (r: unknown) => { if (typeof r === 'object' && r && 'error' in r) throw new Error(String((r as any).error)); return r as Project; };

  test('a shrink or squeezeback starting where the tail still runs is refused', () => {
    const p = ok(withA());
    expect(addEvent(p, 'shrink', 8)).toMatchObject({ error: expect.stringMatching(/^Overlaps Shrink 1/) });
    expect(addSqueezeback(p, 8)).toMatchObject({ error: expect.stringMatching(/^Overlaps Shrink 1/) });
    expect(addEvent(p, 'shrink', 9)).not.toHaveProperty('error');
    expect(addEvent(p, 'pause', 8)).not.toHaveProperty('error');
  });

  test('lengthening a transition into a later shrink is refused', () => {
    const p0 = setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 });
    const a = addEvent(p0, 'shrink', 5) as { project: Project };
    const b = addEvent(a.project, 'shrink', 8) as { project: Project };
    expect(updateEvent(b.project, 'shrink-1', e => ({ ...e, transition: 1 }))).toMatchObject({ error: expect.stringMatching(/^Overlaps Shrink 2/) });
  });
});

test('switching layouts keeps the same three bands: the corner one waits, without size, for the corner layout', () => {
  const r = squeezeback();
  const v = setLayout(r.project, 'shrink-1', 'vertical');
  expect('layout' in event(v, 'shrink-1')).toBe(false);
  expect(v.creative.layers.map(l => [l.id, l.band])).toEqual(r.project.creative.layers.map(l => [l.id, l.band]));
  expect(v.creative.layers.find(l => l.band === 'vertical')!.box).toMatchObject({ x: 600, y: 0, width: 400, height: 500 });
  const h = setLayout(v, 'shrink-1', 'horizontal');
  const c = setLayout(h, 'shrink-1', 'corner');
  expect(c.creative.layers).toEqual(r.project.creative.layers); // back as it was: nothing added, nothing left behind
  for (const q of [v, h, c]) expect(() => parseCreative(q.creative)).not.toThrow();
});

test('setLayout to corner adds a corner band only when the shrink has none', () => {
  const r = squeezeback();
  const without = deleteLayers(r.project, [r.layers[2]]);
  const c = setLayout(setLayout(without, 'shrink-1', 'vertical'), 'shrink-1', 'corner');
  expect(c.creative.layers.filter(l => l.band === 'corner')).toHaveLength(1);
});

test('the squeezeback bands have a visible fill, one colour for them all', () => {
  expect(squeezeback().project.creative.layers.map(l => l.style.fill)).toEqual(['#334155', '#334155', '#334155']);
});

test("changing the shrink's scale or corner moves its bands", () => {
  const r = squeezeback();
  const q = ok(updateEvent(r.project, 'shrink-1', e => ({ ...e, scale: 0.5, corner: 'bottom-right' } as PlayerEvent)));
  expect(q.creative.layers[0].box).toEqual({ x: 0, y: 250, width: 500, height: 250, h: 'scale', v: 'scale' });
  expect(q.creative.layers[2].box).toMatchObject({ x: 0, y: 0, width: 500, height: 250 });
  const w = setLayout(q, 'shrink-1', 'vertical');
  expect(w.creative.layers[0].box).toEqual({ x: 0, y: 0, width: 500, height: 500, h: 'scale', v: 'scale' });
  const z = setReference(r.project, { name: 'v', width: 400, height: 200, duration: 30 });
  expect(z.creative.layers[0].box).toMatchObject({ x: 240, y: 0, width: 160, height: 120 });
  expect(() => parseCreative(q.creative)).not.toThrow();
});

test('deleting the squeezeback deletes its bands, and deleting all its bands deletes it', () => {
  const r = squeezeback();
  const q = deleteEvent(r.project, 'shrink-1');
  expect(q.creative.layers).toHaveLength(0);
  expect(q.creative.events).toHaveLength(0);
  expect(() => parseCreative(q.creative)).not.toThrow();
  const b = deleteLayers(r.project, r.layers);
  expect(b.creative.events).toHaveLength(0);
});

test("a squeezeback's bands stay under every other layer: added after it, moved to the bottom, or grouped", () => {
  const qr = addLayer(setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 }), 'qr');
  const r = addSqueezeback(qr.project, 4);
  if ('error' in r) throw new Error(r.error);
  const bands = (p: Project) => p.creative.layers.slice(0, r.layers.length).map(l => l.id);
  expect(bands(r.project)).toEqual(r.layers); // under the QR code that was there first
  const text = addLayer(r.project, 'text');
  const low = reorder(text.project, text.id, 'bottom');
  expect([bands(low), low.creative.layers[r.layers.length].id]).toEqual([r.layers, text.id]); // the bottom is just above them
  expect(groupLayers(low, [r.layers[0], qr.id])).toEqual({ error: 'Select two or more layers to group.' }); // a band is never grouped
});

test('unbinding a band, or binding it elsewhere, makes it an ordinary layer', () => {
  const r = squeezeback();
  const off = bindLayer(r.project, r.layers[0], null);
  const L = (p: typeof off) => p.creative.layers.find(l => l.id === r.layers[0])!;
  expect('band' in L(off)).toBe(false);
  const p = ok(addEvent(r.project, 'pause', 20));
  const to = bindLayer(p, r.layers[0], 'pause-2');
  expect(L(to)).toMatchObject({ timing: { event: 'pause-2' } });
  expect('band' in L(to)).toBe(false);
  expect(() => parseCreative(to.creative)).not.toThrow();
});

test('setTiming on a band makes it an ordinary layer that still parses', () => {
  const r = squeezeback();
  const q = setTiming(r.project, r.layers[0], { in: 1, out: 2 });
  const l = q.creative.layers.find(x => x.id === r.layers[0])!;
  expect('band' in l).toBe(false);
  expect(l.timing).toEqual({ in: 1, out: 2 });
  expect(() => parseCreative(q.creative)).not.toThrow();
});

test('moveLayers leaves a band where its shrink put it', () => {
  const r = squeezeback();
  const q = moveLayers(r.project, r.layers, 7, 9);
  expect(q.creative.layers.map(l => l.box)).toEqual(r.project.creative.layers.map(l => l.box));
});

test('addEvent near the end moves back to fit', () => {
  expect(event(ok(addEvent(three(), 'pause', 29)), 'pause-1')).toMatchObject({ at: 27, duration: 3 });
  const short = setReference(three(), { name: 'v', width: 640, height: 360, duration: 2 });
  expect(event(ok(addEvent(short, 'pause', 1)), 'pause-1')).toMatchObject({ at: 0, duration: 2 });
  const odd = setReference(three(), { name: 'v', width: 640, height: 360, duration: 29.97 });
  expect(event(ok(addEvent(odd, 'pause', 29)), 'pause-1')).toMatchObject({ at: 26.9, duration: 3 });
});

test('addEvent refuses an overlap and a second extend', () => {
  let p = ok(addEvent(three(), 'pause', 4));
  expect(error(addEvent(p, 'pause', 6))).toMatch(/Overlaps Pause 1 \(4\.0–7\.0 s\)/);
  expect(ok(addEvent(p, 'pause', 7)).creative.events).toHaveLength(2); // touching is not overlapping
  expect(ok(addEvent(p, 'mute', 6)).creative.events).toHaveLength(2); // another type may overlap
  p = ok(addEvent(p, 'extend', 0));
  expect(error(addEvent(p, 'extend', 0))).toMatch(/already has an extend/);
});

test('updateEvent refuses an overlap and an end past the video', () => {
  const p = ok(addEvent(ok(addEvent(three(), 'pause', 4)), 'pause', 10));
  const move = (at: number) => updateEvent(p, 'pause-2', e => ({ ...e, at } as PlayerEvent));
  expect(error(move(6.5))).toMatch(/Overlaps Pause 1 \(4\.0–7\.0 s\)/);
  expect(error(move(27.5))).toBe('Ends after the video (30 s)');
  expect(event(ok(move(27)), 'pause-2')).toMatchObject({ at: 27 });
  expect(event(ok(updateEvent(p, 'pause-1', e => ({ ...e, fallback: 'skip' }) as PlayerEvent)), 'pause-1')).toMatchObject({ fallback: 'skip' });
  expect(() => parseCreative(ok(move(7)).creative)).not.toThrow();
});

test('eventProblem lets an event that is already past the end keep its other fields editable only when it fits', () => {
  const p = setReference(ok(addEvent(three(), 'pause', 20)), { name: 'v', width: 640, height: 360, duration: 10 });
  expect(eventProblem(p, event(p, 'pause-1'))).toBe('Ends after the video (10 s)');
  expect(eventProblem(p, { ...event(p, 'pause-1'), at: 7 } as PlayerEvent)).toBeUndefined();
});

test('eventWindow', () => {
  const p = ok(addEvent(ok(addEvent(three(), 'pause', 4)), 'extend', 0));
  expect(eventWindow(p, event(p, 'pause-1'))).toEqual({ in: 4, out: 7 });
  expect(eventWindow(p, event(p, 'extend-2'))).toEqual({ in: 25, out: 30 });
  expect(eventWindow(p, { id: 'x', type: 'extend', by: 40, fallback: 'skip' })).toEqual({ in: 0, out: 30 });
});

const withQr = (): Project => addLayer(three(), 'qr').project; // qr-4
const scanOf = (p: Project, qr = 'qr-4'): Project => { const r = setMemberScan(p, qr, true); if ('error' in r) throw new Error(r.error); return r.project; };

test("a member scan's window is its QR code's: when the code can be scanned", () => {
  const scan = (p: Project) => eventWindow(p, p.creative.events.find(e => e.type === 'scanned')!);
  const p = scanOf(withQr());
  expect(scan(setTiming(p, 'qr-4', { in: 10, out: 20 }))).toEqual({ in: 10, out: 20 });
  expect(scan(setTiming(p, 'qr-4', { in: 20, out: 28 }))).toEqual({ in: 20, out: 28 });
  const paused = ok(addEvent(p, 'pause', 4)); // pause-2, 4–7 s
  expect(scan(bindLayer(paused, 'qr-4', 'pause-2'))).toEqual({ in: 4, out: 7 });
});

test('a QR code turns on the member scan: one per ad, and turning it off takes its reply layers', () => {
  let p = scanOf(withQr());
  expect(p.creative.events).toEqual([{ id: 'scanned-1', type: 'scanned', duration: 5, qr: 'qr-4' }]);
  expect(() => parseCreative(p.creative)).not.toThrow();
  const two = addLayer(p, 'qr').project;
  const name = p.creative.layers.find(l => l.id === 'qr-4')!.name;
  expect(setMemberScan(two, 'qr-5', true)).toEqual({ error: `${name} already replies to member scans` });
  expect(setMemberScan(p, 'qr-4', true)).toEqual({ project: p, id: 'scanned-1' }); // already on: unchanged
  p = bindLayer(p, 'box-2', 'scanned-1');
  const off = setMemberScan(deepFreeze(p), 'qr-4', false);
  if ('error' in off) throw new Error(off.error);
  expect(off.project.creative.events).toEqual([]);
  expect(ids(off.project)).toEqual(['text-1', 'box-3', 'qr-4']);
});

test('a QR code never waits for its own scan, nor does a box it is in: it would never show to be scanned', () => {
  const p = deepFreeze(scanOf(withQr()));
  expect(bindLayer(p, 'qr-4', 'scanned-1')).toEqual(p);
  const reply = bindLayer(p, 'box-2', 'scanned-1'); // any other layer may
  expect(reply.creative.layers.find(l => l.id === 'box-2')!.timing).toEqual({ event: 'scanned-1' });
  expect(putInBox(reply, 'qr-4', 'box-2')).toHaveProperty('error');
  const held = putInBox(p, 'qr-4', 'box-2');
  if ('error' in held) throw new Error(held.error);
  expect(bindLayer(held.project, 'box-2', 'scanned-1')).toEqual(held.project);
});

test('a scan message comes finished: a box with its words, clear of the QR code, shown on the scan; the last one gone, so is the scan', () => {
  for (const frame of [{ width: 640, height: 360 }, { width: 360, height: 640 }]) {
    const start = withQr();
    const made = addScanMessage(deepFreeze({ ...start, creative: { ...start.creative, frame } }), 'qr-4');
    if ('error' in made) throw new Error(made.error);
    const { creative } = made.project;
    expect(creative.events).toEqual([{ id: 'scanned-1', type: 'scanned', duration: 5, qr: 'qr-4' }]);
    const words = creative.layers.find(l => l.id === made.id)!;
    const box = creative.layers.find(l => l.id === words.inBox)!;
    if (words.content.kind !== 'text') throw new Error('not text');
    expect(words.content.text).toBe('Coupon sent ✓\nCheck your phone');
    expect(words.content.style.size * 1.2 * 2).toBeLessThanOrEqual(words.box.height); // both lines show whole
    expect([box.timing, words.timing]).toEqual([{ event: 'scanned-1' }, { event: 'scanned-1' }]);
    for (const b of [box.box, words.box]) {
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= frame.width && b.y + b.height <= frame.height).toBe(true);
    }
    expect(() => parseCreative(creative)).not.toThrow();
    expect(deleteLayers(made.project, [box.id, words.id]).creative.events).toEqual([]);
    expect(bindLayer(made.project, box.id, null).creative.events).toEqual([]);
  }
  const two = addLayer(scanOf(withQr()), 'qr').project; // refused as the scan itself is
  expect(addScanMessage(two, 'qr-5')).toHaveProperty('error');
});

test('deleting the QR code deletes its member scan and the reply layers', () => {
  const p = bindLayer(scanOf(withQr()), 'box-2', 'scanned-1');
  const q = deleteLayers(deepFreeze(p), ['qr-4']);
  expect(q.creative.events).toEqual([]);
  expect(ids(q)).toEqual(['text-1', 'box-3']);
  expect(() => parseCreative(q.creative)).not.toThrow();
});

test('a hidden QR code ships without its member scan or the reply layers', () => {
  const p = toggleHidden(bindLayer(scanOf(withQr()), 'box-2', 'scanned-1'), 'qr-4');
  const c = shippedCreative(p);
  expect(c.events).toEqual([]);
  expect(c.layers.map(l => l.id)).toEqual(['text-1', 'box-3']);
  expect(() => parseCreative(c)).not.toThrow();
});

test('deleting a scanned event deletes its reply layers, so they never show on every play', () => {
  let p = scanOf(withQr());
  p = bindLayer(p, 'box-2', 'scanned-1');
  p = deleteEvent(deepFreeze(p), 'scanned-1');
  expect(p.creative.events).toEqual([]);
  expect(p.creative.layers.map(l => l.id)).not.toContain('box-2');
  expect(() => parseCreative(p.creative)).not.toThrow();
});

test('deleteEvent rebinds its layers to its window', () => {
  let p = ok(addEvent(three(), 'pause', 4));
  p = bindLayer(bindLayer(p, 'box-2', 'pause-1'), 'box-3', 'pause-1');
  p = deleteEvent(deepFreeze(p), 'pause-1');
  expect(p.creative.events).toEqual([]);
  expect(p.creative.layers.map(l => l.timing)).toEqual([{ in: 0, out: 30 }, { in: 4, out: 7 }, { in: 4, out: 7 }]);
  expect(() => parseCreative(p.creative)).not.toThrow();
});

test('setTiming rounds and clamps', () => {
  const t = (v: { in: number; out: number }) => layer(setTiming(three(), 'box-2', v), 'box-2').timing;
  expect(t({ in: 1.26, out: 5.94 })).toEqual({ in: 1.3, out: 5.9 });
  expect(t({ in: -2, out: 40 })).toEqual({ in: 0, out: 30 });
  expect(t({ in: 5, out: 5 })).toEqual({ in: 5, out: 5.1 });
  expect(t({ in: 8, out: 3 })).toEqual({ in: 8, out: 8.1 });
  expect(t({ in: 35, out: 40 })).toEqual({ in: 29.9, out: 30 });
  expect(t({ in: 0.1, out: 0.3 })).toEqual({ in: 0.1, out: 0.3 }); // no 0.30000000000000004
  const odd = setReference(three(), { name: 'v', width: 640, height: 360, duration: 29.97 });
  expect(layer(setTiming(odd, 'box-2', { in: 35, out: 40 }), 'box-2').timing).toEqual({ in: 29.8, out: 29.97 });
  expect(() => parseCreative(setTiming(odd, 'box-2', { in: 35, out: 40 }).creative)).not.toThrow();
});

test('bindLayer to an event and back; a marquee stays on the timeline', () => {
  let p = ok(addEvent(addLayer(three(), 'marquee').project, 'pause', 4));
  p = bindLayer(p, 'box-2', 'pause-1');
  expect(layer(p, 'box-2').timing).toEqual({ event: 'pause-1' });
  expect(layer(bindLayer(p, 'marquee-4', 'pause-1'), 'marquee-4').timing).toEqual({ in: 0, out: 10 });
  expect(layer(bindLayer(p, 'box-3', 'nope'), 'box-3').timing).toEqual({ in: 0, out: 30 });
  expect(() => parseCreative(p.creative)).not.toThrow();
  p = bindLayer(p, 'box-2', null);
  expect(layer(p, 'box-2').timing).toEqual({ in: 4, out: 7 });
  expect(bindLayer(p, 'box-3', null)).toEqual(p); // already on the timeline
});

describe('tags', () => {
  /** A frozen project with tag-1 and tag-2. */
  const two = (): Project => deepFreeze(addTag(addTag(emptyProject(), plainSnapshot()).project, plainSnapshot()).project);
  const reopens = (p: Project) => expect(parseProject(serializeProject(p))).toEqual(p);
  const tagOk = (r: Project | { error: string }): Project => { if ('error' in r) throw new Error(r.error); return r; };

  test('addTag numbers tags; ids are never reused', () => {
    const a = addTag(emptyProject(), plainSnapshot());
    expect(a.project.tags).toEqual([{ id: 'tag-1', name: 'Tag 1', snapshot: plainSnapshot(), extraImpressions: [] }]);
    const b = addTag(a.project, plainSnapshot());
    expect([a.id, b.id]).toEqual(['tag-1', 'tag-2']);
    const c = addTag(deleteTag(b.project, 'tag-1'), plainSnapshot());
    expect(c.project.tags.map(t => [t.id, t.name])).toEqual([['tag-2', 'Tag 2'], ['tag-3', 'Tag 3']]);
  });

  test('updateTag refuses what the file could not hold', () => {
    const p = two();
    expect(updateTag(p, 'tag-1', t => ({ ...t, id: 'Bad Id' }))).toEqual({ error: 'must be lower-case letters, digits and dashes' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, id: 'tag-2' }))).toEqual({ error: 'Another tag already uses the file name vast/tag-2.xml' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, clickThrough: 'javascript:alert(1)' }))).toEqual({ error: 'must be an http(s) URL' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, variables: { 'a b': 'x' } }))).toEqual({ error: '"a b" is not a variable name' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, extraImpressions: [''] }))).toEqual({ error: 'must not be empty' });
    expect(updateTag(p, 'nope', t => ({ ...t, name: 'x' }))).toBe(p);
  });

  test('updateTag refuses a URL the export would refuse', () => {
    const p = two();
    expect(updateTag(p, 'tag-1', t => ({ ...t, extraImpressions: ['https://a.example/i', 'foo'] }))).toEqual({ error: 'Extra impression 2: must be an http(s) URL' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, clickThrough: 'https://' }))).toEqual({ error: 'Click-through: must be an http(s) URL' });
    expect(updateTag(p, 'tag-1', t => ({ ...t, clickThrough: 'https://brand .example/' }))).toEqual({ error: 'Click-through: must be an http(s) URL' });
    expect('error' in updateTag(p, 'tag-1', t => ({ ...t, extraImpressions: ['https://a.example/i?cb=[CACHEBUSTING]'] }))).toBe(false);
  });

  test('every tag action leaves a project that reopens', () => {
    let p = two();
    const other = p.tags[1];
    reopens(p);
    const edits: ((t: Project['tags'][0]) => Project['tags'][0])[] = [
      t => ({ ...t, name: 'News <site>' }),
      t => ({ ...t, id: 'news-site' }),
      t => ({ ...t, clickThrough: 'https://brand.example/a?cb=[CACHEBUSTING]' }),
      t => ({ ...t, extraImpressions: ['https://extra.example/imp?cb=[CACHEBUSTING]'] }),
      t => ({ ...t, variables: Object.fromEntries([['price', '<b>¥980</b> ]]>'], ['__proto__', 'x'], ['toString', 'y']]) }),
    ];
    for (const f of edits) {
      p = deepFreeze(tagOk(updateTag(p, p.tags[0].id, f)));
      reopens(p);
    }
    expect(p.tags[0]).toMatchObject({ id: 'news-site', name: 'News <site>', extraImpressions: ['https://extra.example/imp?cb=[CACHEBUSTING]'] });
    expect(Object.keys(p.tags[0].variables!)).toEqual(['price', '__proto__', 'toString']);
    expect(p.tags[1]).toBe(other); // the other tag is shared, not copied
    p = tagOk(setBaseUrl(p, 'https://cdn.example/c/'));
    reopens(p);
    p = deleteTag(deepFreeze(p), 'news-site');
    expect(p.tags.map(t => t.id)).toEqual(['tag-2']);
    reopens(p);
  });

  test('setBaseUrl', () => {
    const p = two();
    expect(setBaseUrl(p, 'http://cdn.example/c/')).toEqual({ error: 'must be https (http only for localhost)' });
    expect(setBaseUrl(p, 'https://cdn.example/c')).toEqual({ error: 'must end with "/" and have no query or hash' });
    expect((setBaseUrl(p, 'https://cdn.example/c/') as Project).baseUrl).toBe('https://cdn.example/c/');
    expect((setBaseUrl(p, '') as Project).baseUrl).toBe('');
  });
});

const withText = () => {
  const r = squeezeback();
  const t = addLayer(r.project, 'text');
  return { ...r, project: t.project, text: t.id };
};
test('placeInBand binds to the band\'s shrink and fits the box inside the band', () => {
  const r = withText();
  const side = r.project.creative.layers.find(l => l.id === r.layers[0])!.box;
  const q = setBox(r.project, r.text, { ...r.project.creative.layers.find(l => l.id === r.text)!.box, x: 20, y: 480, width: 900, height: 60 });
  const p = placeInBand(q, r.text, r.layers[0]);
  const l = p.creative.layers.find(x => x.id === r.text)!;
  expect([l.inBand, l.timing]).toEqual([r.layers[0], { event: 'shrink-1' }]);
  expect(l.box).toMatchObject({ x: side.x, width: side.width, y: side.y + side.height - 60, height: 60 });
  expect(() => parseCreative(p.creative)).not.toThrow();
});
test('placeInBand leaves a marquee, a band, or a non-band target alone', () => {
  const r = withText();
  const m = addLayer(r.project, 'marquee');
  expect(placeInBand(m.project, m.id, r.layers[0])).toBe(m.project);
  expect(placeInBand(r.project, r.layers[1], r.layers[0])).toBe(r.project);
  expect(placeInBand(r.project, r.text, r.text)).toBe(r.project);
});
test('placeInBand leaves a layer alone when the layout gives the band no place (a corner band outside the corner layout)', () => {
  const r = withText();
  const p = setLayout(r.project, 'shrink-1', 'vertical');
  expect(placeInBand(p, r.text, r.layers[2])).toBe(p);
  expect(placeInBand(r.project, r.text, r.layers[2])).not.toBe(r.project);
});
test('a layer leaves its band when the band is deleted, unbound or its shrink deleted; the file still parses', () => {
  const r = withText();
  const p = placeInBand(r.project, r.text, r.layers[0]);
  const box = p.creative.layers.find(x => x.id === r.text)!.box;
  for (const q of [deleteLayers(p, [r.layers[0]]), bindLayer(p, r.layers[0], null), setTiming(p, r.layers[0], { in: 1, out: 2 }), deleteEvent(p, 'shrink-1')]) {
    const l = q.creative.layers.find(x => x.id === r.text)!;
    expect('inBand' in l).toBe(false);
    expect(l.box).toEqual(box);
    expect(() => parseCreative(q.creative)).not.toThrow();
  }
  const own = bindLayer(p, r.text, null);
  expect('inBand' in own.creative.layers.find(x => x.id === r.text)!).toBe(false);
});
test('a hidden band hides what is in it from the shipped creative', () => {
  const r = withText();
  const p = toggleHidden(placeInBand(r.project, r.text, r.layers[0]), r.layers[0]);
  const shipped = shippedCreative(p);
  expect(shipped.layers.map(l => l.id)).not.toContain(r.text);
  expect(() => parseCreative(shipped)).not.toThrow();
});

describe('landscape and portrait', () => {
  const video = () => setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 });
  const made = <T,>(r: T | { error: string }): T => { if (r && typeof r === 'object' && 'error' in r) throw new Error(r.error); return r as T; };
  const ev = (p: Project, id: string) => p.creative.events.find(e => e.id === id)!;

  test('a new squeezeback is landscape only, and fits beside a portrait shrink at the same time', () => {
    const portrait = made(addEvent(video(), 'shrink', 5, 'portrait'));
    expect(ev(portrait.project, portrait.id)).toMatchObject({ orientation: 'portrait' });
    const sq = made(addSqueezeback(portrait.project, 5));
    expect(ev(sq.project, sq.id)).toMatchObject({ orientation: 'landscape' });
  });

  test('events of a type overlap only when they can play together', () => {
    const p = made(addEvent(video(), 'pause', 5, 'landscape')).project;
    const pause = (o?: 'landscape' | 'portrait'): PlayerEvent => ({ id: 'x', type: 'pause', at: 6, duration: 2, fallback: 'skip', ...(o && { orientation: o }) });
    expect(eventProblem(p, pause('portrait'))).toBeUndefined();
    expect(eventProblem(p, pause())).toMatch(/^Overlaps/);
  });

  test('one extend per shape', () => {
    const p = made(addEvent(video(), 'extend', 0, 'landscape')).project;
    expect(made(addEvent(p, 'extend', 0, 'portrait')).project.creative.events).toHaveLength(2);
    expect(addEvent(p, 'extend', 0)).toEqual({ error: 'The ad already has an extend' });
  });

  test('setOrientation refuses what would overlap, and leaves what follows something alone', () => {
    const portrait = made(addEvent(video(), 'shrink', 5, 'portrait'));
    const sq = made(addSqueezeback(portrait.project, 5));
    const both = setOrientation(sq.project, portrait.id, undefined);
    expect(both).toEqual({ error: expect.stringMatching(/^Overlaps/) });
    expect(setOrientation(sq.project, sq.layers[0], 'portrait')).toBe(sq.project); // a panel follows its shrink
    const t = addLayer(sq.project, 'text');
    const marked = made(setOrientation(t.project, t.id, 'portrait'));
    expect(marked.creative.layers.find(l => l.id === t.id)!.orientation).toBe('portrait');
    expect('orientation' in made(setOrientation(marked, t.id, undefined)).creative.layers.find(l => l.id === t.id)!).toBe(false);
  });

  test('one member scan per shape', () => {
    let p = addLayer(addLayer(video(), 'qr').project, 'qr').project;
    const [q1, q2] = p.creative.layers.map(l => l.id);
    p = made(setMemberScan(p, q1, true)).project;
    expect(setMemberScan(p, q2, true)).toEqual({ error: expect.stringMatching(/already replies to member scans$/) });
    p = made(setOrientation(made(setOrientation(p, q1, 'landscape')), q2, 'portrait'));
    expect(made(setMemberScan(p, q2, true)).project.creative.events.filter(e => e.type === 'scanned')).toHaveLength(2);
    expect(setOrientation(made(setMemberScan(p, q2, true)).project, q2, undefined)).toEqual({ error: expect.stringMatching(/already replies to member scans$/) });
  });
});

describe('Shown on', () => {
  const video = () => setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 });
  const made = <T,>(r: T | { error: string }): T => { if (r && typeof r === 'object' && 'error' in r) throw new Error(r.error); return r as T; };
  const L = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
  const E = (p: Project, id: string) => p.creative.events.find(e => e.id === id)!;

  test('setPlacement sets and clears a mark on a layer and an event; what follows is left alone', () => {
    const t = addLayer(video(), 'text');
    const marked = made(setPlacement(t.project, t.id, 'web'));
    expect(L(marked, t.id).placement).toBe('web');
    expect('placement' in L(made(setPlacement(marked, t.id, undefined)), t.id)).toBe(false);
    const pause = made(addEvent(video(), 'pause', 5));
    expect(E(made(setPlacement(pause.project, pause.id, 'screen')), pause.id)).toMatchObject({ placement: 'screen' });
    const sq = made(addSqueezeback(video(), 5));
    expect(setPlacement(sq.project, sq.layers[0], 'web')).toBe(sq.project);
    const q = addLayer(video(), 'qr');
    const scan = made(setMemberScan(q.project, q.id, true));
    expect(setPlacement(scan.project, scan.id, 'web')).toBe(scan.project);
  });

  test('a screen pause and a web pause may share a time; clearing one then overlaps', () => {
    const a = made(addEvent(video(), 'pause', 5));
    const b = made(addEvent(a.project, 'pause', 20));
    const s = made(setPlacement(made(setPlacement(b.project, a.id, 'screen')), b.id, 'web'));
    const both = made(updateEvent(s, b.id, e => ({ ...e, at: 5 })));
    expect(setPlacement(both, a.id, undefined)).toEqual({ error: expect.stringMatching(/^Overlaps/) });
  });

  test('two member scans may be screens-only and web-only', () => {
    let p = addLayer(addLayer(video(), 'qr').project, 'qr').project;
    const [q1, q2] = p.creative.layers.map(l => l.id);
    p = made(setPlacement(made(setPlacement(p, q1, 'screen')), q2, 'web'));
    p = made(setMemberScan(p, q1, true)).project;
    expect(made(setMemberScan(p, q2, true)).project.creative.events.filter(e => e.type === 'scanned')).toHaveLength(2);
  });

  test('freeing a layer from a screens-only shrink keeps its placement and shape; binding drops the placement', () => {
    const sq = made(addSqueezeback(video(), 5));
    const shrink = made(setPlacement(sq.project, sq.id, 'screen'));
    const t = addLayer(shrink, 'text');
    const bound = bindLayer(t.project, t.id, sq.id);
    expect(L(bound, t.id)).not.toHaveProperty('placement');
    const freed = setTiming(bound, t.id, { in: 0, out: 3 });
    expect(L(freed, t.id)).toMatchObject({ placement: 'screen', orientation: 'landscape' });
    const marked = made(setPlacement(t.project, t.id, 'web'));
    expect(L(bindLayer(marked, t.id, sq.id), t.id)).not.toHaveProperty('placement');
  });
});

describe('landscape and portrait: the file stays valid (final review)', () => {
  const video = () => setReference(emptyProject(), { name: 'v', width: 1000, height: 500, duration: 30 });
  const made = <T,>(r: T | { error: string }): T => { if (r && typeof r === 'object' && 'error' in r) throw new Error(r.error); return r as T; };
  const valid = (p: Project) => expect(() => parseCreative(JSON.parse(JSON.stringify(p.creative)))).not.toThrow();
  const L = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;

  test('a marked layer bound to an event, or put in a band, follows it and drops its own mark', () => {
    const sq = made(addSqueezeback(video(), 5));
    const t = addLayer(sq.project, 'text');
    const marked = made(setOrientation(t.project, t.id, 'portrait'));
    const bound = bindLayer(marked, t.id, sq.id);
    expect('orientation' in L(bound, t.id)).toBe(false);
    valid(bound);
    const inBand = placeInBand(marked, t.id, sq.layers[0]);
    expect('orientation' in L(inBand, t.id)).toBe(false);
    valid(inBand);
  });

  /** QR 1 bound to a landscape pause with a member scan; QR 2 portrait only with one. */
  function twoScans() {
    const pause = made(addEvent(video(), 'pause', 5, 'landscape'));
    let p = addLayer(addLayer(pause.project, 'qr').project, 'qr').project;
    const [q1, q2] = p.creative.layers.map(l => l.id);
    p = bindLayer(p, q1, pause.id);
    p = made(setOrientation(p, q2, 'portrait'));
    p = made(setMemberScan(made(setMemberScan(p, q1, true)).project, q2, true)).project;
    return { p, q1, q2, pause: pause.id };
  }

  test('deleting or hiding both QR codes takes both member scans', () => {
    const { p, q1, q2 } = twoScans();
    const gone = deleteLayers(p, [q1, q2]);
    expect(gone.creative.events.filter(e => e.type === 'scanned')).toHaveLength(0);
    valid(gone);
    const hidden = toggleHidden(toggleHidden(p, q1), q2);
    expect(shippedCreative(hidden).events.filter(e => e.type === 'scanned')).toHaveLength(0);
  });

  test('a layer freed from its event keeps the shape it showed in', () => {
    const { p, q1, pause } = twoScans();
    for (const q of [bindLayer(p, q1, null), setTiming(p, q1, { in: 1, out: 4 }), deleteEvent(p, pause)]) {
      expect(L(q, q1).orientation).toBe('landscape');
      valid(q);
    }
  });

  test('scanClash names a QR code bound into a clash', () => {
    const { p, q2 } = twoScans();
    const free = made(addEvent(p, 'mute', 20));
    expect(scanClash(bindLayer(free.project, q2, free.id))).toMatch(/already replies to member scans$/);
    expect(scanClash(p)).toBeUndefined();
  });
});

test('setAd sets, clears and refuses', () => {
  const p = setAd(emptyProject(), { clickThrough: 'https://b.example/' }) as Project;
  expect(p.clickThrough).toBe('https://b.example/');
  expect('clickThrough' in (setAd(p, { clickThrough: '' }) as Project)).toBe(false);
  expect(setAd(p, { clickThrough: 'ftp://x' })).toEqual({ error: 'Click-through: must be an http(s) URL' });
});

describe('a card (a box holding layers)', () => {
  /** box-1, and text-2 in it. */
  function card(): Project {
    let p = addLayer(emptyProject(), 'box').project;
    p = addLayer(p, 'text').project;
    return deepFreeze(updateLayer(p, 'text-2', l => ({ ...l, inBox: 'box-1' })));
  }
  const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;

  test('moving a box moves its card; moving both moves each once', () => {
    const p = card(), t = box(p, 'text-2');
    expect(box(moveLayers(p, ['box-1'], 10, 0), 'text-2').x).toBe(t.x + 10);
    expect(box(moveLayers(p, ['box-1', 'text-2'], 10, 0), 'text-2').x).toBe(t.x + 10);
    expect(box(setBox(p, 'box-1', { x: box(p, 'box-1').x - 5 }), 'text-2').x).toBe(t.x - 5);
  });

  test("what is in a box takes its timing as soon as it changes", () => {
    const q = setTiming(card(), 'box-1', { in: 2, out: 4 });
    expect(layer(q, 'text-2').timing).toEqual({ in: 2, out: 4 });
  });

  test("deleting a box frees its contents with the card's timing", () => {
    const p = setTiming(card(), 'box-1', { in: 2, out: 4 });
    const q = deleteLayers(p, ['box-1']);
    expect(ids(q)).toEqual(['text-2']);
    expect('inBox' in layer(q, 'text-2')).toBe(false);
    expect(layer(q, 'text-2').timing).toEqual({ in: 2, out: 4 });
  });

  test('duplicating a box copies it alone; a copy of what is in it stays in the card', () => {
    const d = duplicateLayers(card(), ['box-1']);
    expect(d.project.creative.layers.filter(l => l.inBox).map(l => [l.id, l.inBox])).toEqual([['text-2', 'box-1']]);
    const e = duplicateLayers(card(), ['text-2']);
    expect(e.project.creative.layers.filter(l => l.inBox).map(l => l.inBox)).toEqual(['box-1', 'box-1']);
    const both = duplicateLayers(card(), ['box-1', 'text-2']);
    const copyOfBox = both.ids.find(id => id.startsWith('box'))!;
    expect(both.project.creative.layers.filter(l => l.inBox === copyOfBox)).toHaveLength(1);
  });
});

describe('putInBox', () => {
  /** box-1 and text-2, free. */
  const two = (): Project => deepFreeze(addLayer(addLayer(emptyProject(), 'box').project, 'text').project);
  const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
  const ok = (r: ReturnType<typeof putInBox>) => { if ('error' in r) throw new Error(r.error); return r; };

  test("in, with the box's timing; its own orientation and placement gone", () => {
    const p = updateLayer(setTiming(two(), 'box-1', { in: 2, out: 4 }), 'text-2', l => ({ ...l, placement: 'web' as const }));
    const q = ok(putInBox(p, 'text-2', 'box-1')).project;
    expect(layer(q, 'text-2')).toMatchObject({ inBox: 'box-1', timing: { in: 2, out: 4 } });
    expect('placement' in layer(q, 'text-2')).toBe(false);
  });

  test('from wholly outside the box, to its middle: a box hides what is outside it; one it touches stays where it is', () => {
    const at = (x: number) => updateLayer(setBox(two(), 'box-1', { x: 0, y: 0, width: 100, height: 60 }), 'text-2', l => ({ ...l, box: { ...l.box, x, y: 10, width: 40, height: 20 } }));
    const box = (x: number) => layer(ok(putInBox(at(x), 'text-2', 'box-1')).project, 'text-2').box;
    expect(box(100)).toMatchObject({ x: 30, y: 20 });
    expect(box(90)).toMatchObject({ x: 90, y: 10 });
  });

  test("a text's link goes to a box with none; with one already, it is dropped and said", () => {
    const linked = updateLayer(two(), 'text-2', l => ({ ...l, click: { url: 'https://t.example/' } }));
    const a = ok(putInBox(linked, 'text-2', 'box-1'));
    expect([layer(a.project, 'box-1').click, 'click' in layer(a.project, 'text-2'), a.dropped]).toEqual([{ url: 'https://t.example/' }, false, undefined]);
    const b = ok(putInBox(updateLayer(linked, 'box-1', l => ({ ...l, click: { url: 'https://b.example/' } })), 'text-2', 'box-1'));
    expect([layer(b.project, 'box-1').click, b.dropped]).toEqual([{ url: 'https://b.example/' }, 'https://t.example/']);
  });

  test('a QR code keeps its click and its member scan', () => {
    let p = addLayer(addLayer(emptyProject(), 'box').project, 'qr').project;
    p = updateLayer(p, 'qr-2', l => ({ ...l, click: { url: 'https://q.example/' } }));
    const scan = setMemberScan(p, 'qr-2', true);
    if ('error' in scan) throw new Error(scan.error);
    const q = ok(putInBox(scan.project, 'qr-2', 'box-1')).project;
    expect(layer(q, 'qr-2').click).toEqual({ url: 'https://q.example/' });
    expect(scanClash(q)).toBeUndefined();
    expect(q.creative.events.find(e => e.type === 'scanned')).toMatchObject({ qr: 'qr-2' });
  });

  test("a scan whose only message goes into another box ends: it would show nothing, and refuse another code's", () => {
    const scan = setMemberScan(addLayer(two(), 'qr').project, 'qr-3', true);
    if ('error' in scan) throw new Error(scan.error);
    expect(ok(putInBox(bindLayer(scan.project, 'text-2', scan.id), 'text-2', 'box-1')).project.creative.events).toEqual([]);
  });

  test('refused: a box, a marquee, a question, into what is not a box, into a box in a box', () => {
    let p = two();
    for (const k of ['box', 'marquee', 'card'] as const) p = addLayer(p, k).project;
    const [box2, marquee, card] = p.creative.layers.slice(2).map(l => l.id);
    for (const [id, into] of [[box2, 'box-1'], [marquee, 'box-1'], [card, 'box-1'], ['text-2', 'text-2']]) expect(putInBox(p, id, into)).toHaveProperty('error');
  });

  test('Timeline takes a layer out, keeping the card\'s timing', () => {
    const q = ok(putInBox(setTiming(two(), 'box-1', { in: 2, out: 4 }), 'text-2', 'box-1')).project;
    const out = bindLayer(q, 'text-2', null);
    expect('inBox' in layer(out, 'text-2')).toBe(false);
    expect(layer(out, 'text-2').timing).toEqual({ in: 2, out: 4 });
  });
});

describe('a card hides and locks as one', () => {
  const card = (): Project => deepFreeze(updateLayer(addLayer(addLayer(emptyProject(), 'box').project, 'text').project, 'text-2', l => ({ ...l, inBox: 'box-1' })));

  test('a hidden box ships without its card', () => {
    const shipped = shippedCreative(toggleHidden(card(), 'box-1'));
    expect(shipped.layers.map(l => l.id)).toEqual([]);
    expect(() => parseCreative(shipped)).not.toThrow();
  });

  test("a locked box's contents do not move", () => {
    const p = toggleLocked(card(), 'box-1');
    expect(box(moveLayers(p, ['text-2'], 5, 5), 'text-2')).toEqual(box(p, 'text-2'));
  });
});

describe('cards: review fixes', () => {
  /** box-1 holding text-2; text-3 free on top. */
  const card = (): Project => deepFreeze(addLayer(updateLayer(addLayer(addLayer(emptyProject(), 'box').project, 'text').project, 'text-2', l => ({ ...l, inBox: 'box-1' })), 'text').project);
  const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
  const reopens = (p: Project) => expect(() => parseProject(serializeProject(p))).not.toThrow();

  test('C1: taking a layer out of a card bound to a portrait pause gives a file that reopens', () => {
    const p = bindLayer(ok(addEvent(card(), 'pause', 4, 'portrait')), 'box-1', 'pause-1');
    const q = bindLayer(p, 'text-2', null);
    expect('inBox' in layer(q, 'text-2')).toBe(false);
    expect('event' in layer(q, 'text-2').timing).toBe(false);
    reopens(q);
  });

  test("I3: deleting the event a card is bound to keeps the card whole", () => {
    const p = bindLayer(ok(addEvent(card(), 'pause', 4)), 'box-1', 'pause-1');
    const q = deleteEvent(p, 'pause-1');
    expect(layer(q, 'text-2').inBox).toBe('box-1');
    expect(layer(q, 'text-2').timing).toEqual(layer(q, 'box-1').timing);
    reopens(q);
  });

  test("I4: a content's timing changes its card's, keeping it in", () => {
    const q = setTiming(card(), 'text-2', { in: 2, out: 4 });
    expect(layer(q, 'text-2').inBox).toBe('box-1');
    expect([layer(q, 'box-1').timing, layer(q, 'text-2').timing]).toEqual([{ in: 2, out: 4 }, { in: 2, out: 4 }]);
  });

  test('I5: a hidden card holding a member-scan QR ships a creative that parses', () => {
    let p = addLayer(addLayer(emptyProject(), 'box').project, 'qr').project;
    p = ok(setMemberScan(p, 'qr-2', true));
    p = ok(putInBox(p, 'qr-2', 'box-1'));
    const shipped = shippedCreative(toggleHidden(p, 'box-1'));
    expect(shipped.events.filter(e => e.type === 'scanned')).toEqual([]);
    expect(() => parseCreative(shipped)).not.toThrow();
  });

  test('I6: a card steps up and down as one', () => {
    const p = card(); // box-1 text-2 text-3
    expect(ids(reorder(p, 'box-1', 'up'))).toEqual(['text-3', 'box-1', 'text-2']);
    expect(ids(reorder(p, 'text-3', 'down'))).toEqual(['text-3', 'box-1', 'text-2']);
  });

  test("I7: what goes in a box takes the box's group, and leaves its own", () => {
    let p = addLayer(addLayer(card(), 'text').project, 'box').project; // + text-4, box-5
    p = ok(groupLayers(p, ['box-1', 'text-3'])); // box-1, text-2 (its content), text-3
    const g = (q: Project) => q.groups.map(x => [...x.layers].sort());
    const into = ok(putInBox(p, 'text-4', 'box-1'));
    expect(g(into)).toEqual([['box-1', 'text-2', 'text-3', 'text-4']]);
    const out = ok(putInBox(p, 'text-3', 'box-5'));
    expect(g(out)).toEqual([['box-1', 'text-2']]);
  });

  test('deleting a box leaves its contents showing only where the card did', () => {
    const q = deleteLayers(ok(setPlacement(card(), 'box-1', 'screen')), ['box-1']);
    expect(layer(q, 'text-2').placement).toBe('screen');
    reopens(q);
    // bound to a portrait pause: the freed layer still follows the pause, with no shape of its own
    const bound = deleteLayers(bindLayer(ok(addEvent(card(), 'pause', 4, 'portrait')), 'box-1', 'pause-1'), ['box-1']);
    expect(layer(bound, 'text-2')).toMatchObject({ timing: { event: 'pause-1' } });
    expect('orientation' in layer(bound, 'text-2')).toBe(false);
    reopens(bound);
  });

  test('a card steps as one inside its group; a content restacks among its siblings', () => {
    const p = ok(putInBox(addLayer(card(), 'text').project, 'text-4', 'box-1')); // box-1 [text-2 text-4] text-3
    expect(ids(p)).toEqual(['box-1', 'text-2', 'text-4', 'text-3']);
    const g = ok(groupLayers(p, ['box-1', 'text-3']));
    expect(ids(reorder(g, 'box-1', 'up'))).toEqual(['text-3', 'box-1', 'text-2', 'text-4']);
    expect(ids(reorder(g, 'text-3', 'down'))).toEqual(['text-3', 'box-1', 'text-2', 'text-4']);
    expect(reorder(g, 'box-1', 'down')).toBe(g); // the group's edge
    for (const q of [p, g]) { // a content, grouped or not: among its siblings, stopping at the card's edges
      expect(ids(reorder(q, 'text-2', 'up'))).toEqual(['box-1', 'text-4', 'text-2', 'text-3']);
      expect(ids(reorder(q, 'text-4', 'down'))).toEqual(['box-1', 'text-4', 'text-2', 'text-3']);
      expect(reorder(q, 'text-4', 'up')).toBe(q);
      expect(reorder(q, 'text-2', 'down')).toBe(q);
    }
  });
});

describe('setImage', () => {
  const made = (fit: 'contain' | 'cover') => {
    const r = addLayer(emptyProject(), 'image', { src: 'assets/a.png', width: 200, height: 200 });
    const p = updateLayer(r.project, r.id, l => (l.content.kind === 'image' ? { ...l, content: { ...l.content, fit } } : l));
    return { p: setBox(p, r.id, { x: 100, y: 50, width: 200, height: 200 }), id: r.id };
  };
  const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
  test('a contained picture of another shape shrinks the rectangle to it, around the same centre', () => {
    const { p, id } = made('contain');
    const q = setImage(p, id, 'assets/b.png', { width: 400, height: 200 });
    expect(layer(q, id).content).toMatchObject({ src: 'assets/b.png' });
    expect(layer(q, id).box).toMatchObject({ x: 100, y: 100, width: 200, height: 100 });
  });
  test('covered, or with no size known, the rectangle stays', () => {
    const c = made('cover');
    expect(layer(setImage(c.p, c.id, 'assets/b.png', { width: 400, height: 200 }), c.id).box).toMatchObject({ width: 200, height: 200 });
    const d = made('contain');
    expect(layer(setImage(d.p, d.id, 'assets/b.svg', { width: 0, height: 0 }), d.id).box).toMatchObject({ width: 200, height: 200 });
  });
});

describe('in and out of a turned box', () => {
  /** box-1 (0,0 200×100) turned 90 about (100,50); text-2 (130,40 40×20), centre (150,50). */
  const made = () => {
    let p = addLayer(addLayer(emptyProject(), 'box').project, 'text').project;
    p = setBox(setBox(p, 'box-1', { x: 0, y: 0, width: 200, height: 100 }), 'text-2', { x: 130, y: 40, width: 40, height: 20 });
    return updateLayer(p, 'box-1', l => ({ ...l, rotate: 90 }));
  };
  const text = (p: Project) => p.creative.layers.find(l => l.id === 'text-2')!;
  test('put in, it stays where it is drawn: its centre and its turn', () => {
    const r = putInBox(made(), 'text-2', 'box-1');
    if ('error' in r) throw new Error(r.error);
    const t = text(r.project);
    // Drawn at (150,50) before; in the box turned 90 about (100,50), that is (100,0) in the box's frame.
    expect(t.box).toMatchObject({ x: 80, y: -10 });
    expect(t.rotate).toBe(-90);
  });
  test('taken out, it stays where it is drawn', () => {
    const r = putInBox(made(), 'text-2', 'box-1');
    if ('error' in r) throw new Error(r.error);
    const t = text(bindLayer(r.project, 'text-2', null));
    expect(t.inBox).toBeUndefined();
    expect(t.box).toMatchObject({ x: 130, y: 40 });
    expect('rotate' in t).toBe(false);
  });
});

describe('seen through the L', () => {
  /** text-1, text-2 and box-3, then a squeezeback at 5 s with its bands. */
  const made = () => {
    let p = emptyProject();
    for (const k of ['text', 'text', 'box', 'marquee'] as const) p = addLayer(p, k).project;
    const r = addSqueezeback(p, 5);
    if ('error' in r) throw new Error(r.error);
    return { p: deepFreeze(r.project), shrink: r.id, bands: r.layers };
  };
  const layer = (p: Project, id: string) => p.creative.layers.find(l => l.id === id)!;
  const seen = (p: Project, id: string, shrink: string) => ok(seeThroughL(p, id, shrink));
  const reopens = (p: Project) => expect(() => parseProject(serializeProject(p))).not.toThrow();

  test('seeThroughL binds and marks the layer; the file reopens', () => {
    const { p, shrink } = made();
    const q = seen(p, 'text-2', shrink);
    expect(layer(q, 'text-2')).toMatchObject({ timing: { event: shrink }, throughL: true });
    reopens(q);
  });

  test('refused for a marquee, a band, and a pause', () => {
    const { p, shrink, bands } = made();
    const paused = ok(addEvent(p, 'pause', 20));
    expect(seeThroughL(p, 'marquee-4', shrink)).toHaveProperty('error');
    expect(seeThroughL(p, bands[0], shrink)).toHaveProperty('error');
    expect(seeThroughL(paused, 'text-1', 'pause-2')).toHaveProperty('error');
  });

  test('such layers sit right above the bands, under every other layer', () => {
    const { p, shrink, bands } = made();
    const q = seen(p, 'text-2', shrink);
    expect(ids(q).slice(0, bands.length + 1)).toEqual([...bands, 'text-2']);
    expect(ids(reorder(q, 'text-2', 'top')).slice(0, bands.length + 1)).toEqual([...bands, 'text-2']);
  });

  test('choosing anything else takes it out', () => {
    const { p, shrink } = made();
    const q = seen(p, 'text-2', shrink);
    expect('throughL' in layer(bindLayer(q, 'text-2', null), 'text-2')).toBe(false);
    const paused = ok(addEvent(q, 'pause', 20));
    expect('throughL' in layer(bindLayer(paused, 'text-2', 'pause-2'), 'text-2')).toBe(false);
  });

  test('deleting the squeezeback leaves it a free timeline layer where the shrink was', () => {
    const { p, shrink } = made();
    const q = deleteEvent(seen(p, 'text-2', shrink), shrink);
    const l = layer(q, 'text-2');
    expect('throughL' in l).toBe(false);
    expect(l.timing).toEqual(eventWindow(p, p.creative.events.find(e => e.id === shrink)!));
    reopens(q);
  });

  test('a duplicate is seen through the same L', () => {
    const { p, shrink } = made();
    const d = duplicateLayers(seen(p, 'text-2', shrink), ['text-2']);
    expect(layer(d.project, d.ids[0])).toMatchObject({ throughL: true, timing: { event: shrink } });
  });

  test('a group may not mix layers seen through the L with others', () => {
    const { p, shrink } = made();
    const q = seen(seen(p, 'text-2', shrink), 'text-1', shrink);
    expect(groupLayers(q, ['text-2', 'box-3'])).toEqual({ error: 'A layer seen through the L can only be grouped with others seen through it.' });
    expect(groupLayers(q, ['text-1', 'text-2'])).not.toHaveProperty('error');
  });
});
