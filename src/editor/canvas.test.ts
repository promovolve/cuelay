// @vitest-environment happy-dom
import '../qr/main';
import { FRAME_SIZES, mountCanvas, shownCreative, viewShape } from './canvas';
import { plainSnapshot } from '../vast/fixtures';
import { CURATED, fontFile } from '../fonts/catalogue';
import { addEvent, addLayer, addTag, addSqueezeback, bindLayer, placeInBand, seeThroughL, setBox, setLayout, setMemberScan, setOrientation, setPlacement, toggleHidden, toggleLocked, updateLayer } from './actions';
import { Store } from './store';
import { videoFrac } from '../creative/bands';
import type { PlayerEvent } from '../creative/creative';
import type { Ui } from './app';
import { emptyProject, type Project } from '../project/project';
import { toFrame, turnCss } from './turn';

let host: HTMLElement;
let store: Store<Project>;
let ui: Ui;
let canvas: ReturnType<typeof mountCanvas>;
let video: string | null;

/** box-1 at 20,20 100×50 (below) and text-2 at 300,200 100×40 (above), in a 640×360 frame. */
function project(): Project {
  let p = addLayer(emptyProject(), 'box').project;
  p = addLayer(p, 'text').project;
  p = setBox(p, 'box-1', { x: 20, y: 20, width: 100, height: 50 });
  return setBox(p, 'text-2', { x: 300, y: 200, width: 100, height: 40 });
}
function mount(p = project(), over: Partial<Ui> = {}): void {
  host = document.body.appendChild(document.createElement('div'));
  store = new Store(p);
  ui = { selection: [], time: 0, frame: 'design', ...over };
  video = null;
  canvas = mountCanvas(host, {
    store, ui: () => ui, setUi: u => { ui = { ...ui, ...u }; canvas.update(); },
    assetUrl: path => `blob:test/${path}`, videoUrl: () => video,
  });
  store.subscribe(() => canvas.update());
}
afterEach(() => { canvas.destroy(); host.remove(); });

const frame = () => host.querySelector<HTMLElement>('.cuelay-frame')!;
const fire = (type: string, x: number, y: number, o: PointerEventInit = {}, target: Element = frame()) =>
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, ...o }));
const down = (x: number, y: number, o: PointerEventInit = {}) => fire('pointerdown', x, y, o);
const move = (x: number, y: number) => fire('pointermove', x, y);
const up = (x: number, y: number) => fire('pointerup', x, y);
const click = (x: number, y: number, o: PointerEventInit = {}) => { down(x, y, o); fire('pointerup', x, y, o); };
const box = (id: string) => store.state.creative.layers.find(l => l.id === id)!.box;
const handle = (name: string) => host.querySelector<HTMLElement>(`[data-handle="${name}"]`)!;
const guides = () => [...host.querySelectorAll<HTMLElement>('.cuelay-guide')].map(g => `${g.dataset.axis}@${g.dataset.at}`);

describe('a QR layer', () => {
  const tagged = (): Project => {
    let p = addLayer(emptyProject(), 'qr').project;
    for (const c of ['tokyo', 'osaka']) {
      const s = plainSnapshot();
      p = addTag(p, { ...s, linear: { ...s.linear, clickThrough: `https://brand.example/?c=${c}` } }).project;
    }
    return p;
  };
  const path = () => host.querySelector('[data-layer="qr-1"] .cuelay-inner svg path')?.getAttribute('d');
  test('draws the code for the tag in view, and redraws when another tag is in view', () => {
    mount(tagged());
    const tokyo = path();
    expect(tokyo).toBeTruthy();
    ui = { ...ui, tag: store.state.tags[1].id };
    canvas.update();
    expect(path()).toBeTruthy();
    expect(path()).not.toBe(tokyo);
  });
  test('draws nothing with no tags', () => {
    mount(addLayer(emptyProject(), 'qr').project);
    expect(host.querySelector('[data-layer="qr-1"] .cuelay-inner svg')).toBeNull();
  });
});

test('renders the layers through Stage, over a backdrop video, at the playhead', () => {
  let p = project();
  p = updateLayer(p, 'box-1', l => ({ ...l, timing: { in: 5, out: 10 } }));
  p = updateLayer(p, 'text-2', l => ({ ...l, content: { ...l.content, text: '<img src=x onerror=alert(1)>' } as typeof l.content }));
  p = addLayer(p, 'image', { src: 'assets/abc.png', width: 10, height: 10 }).project;
  p = addLayer(p, 'image', { src: 'https://cdn.example/b.png', width: 10, height: 10 }).project;
  mount(p);
  const phase = (id: string) => host.querySelector<HTMLElement>(`.cuelay-stage .cuelay-layer[data-layer="${id}"]`)!.dataset.phase;
  expect([phase('box-1'), phase('text-2')]).toEqual(['before', 'on']);
  expect(host.querySelector('[data-layer="text-2"]')!.textContent).toBe('<img src=x onerror=alert(1)>');
  expect([...host.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual(['blob:test/assets/abc.png', 'https://cdn.example/b.png']);
  expect(store.state.creative.layers[2].content).toMatchObject({ src: 'assets/abc.png' }); // the project keeps the path

  ui = { ...ui, time: 7 };
  canvas.update();
  expect(phase('box-1')).toBe('on');
  expect(frame().style.width).toBe('640px');
  expect(frame().style.height).toBe('360px');

  const v = host.querySelector('video')!;
  expect(v.muted).toBe(true);
  expect(v.hasAttribute('src')).toBe(false);
  video = 'https://cdn.example/v.mp4';
  canvas.update();
  expect(v.getAttribute('src')).toBe('https://cdn.example/v.mp4');
  expect(v.currentTime).toBe(7);
  expect(host.querySelectorAll('.cuelay-stage').length).toBe(1);
});

test('a layer bound to a Player event shows while the event runs', () => {
  const p = project();
  const events = [{ id: 'p1', type: 'pause' as const, at: 5, duration: 2, fallback: 'skip' as const }];
  const bound = { ...p, creative: { ...p.creative, events, layers: p.creative.layers.map(l => ({ ...l, timing: { event: 'p1' } })) } };
  mount(bound, { time: 5 });
  expect(host.querySelector<HTMLElement>('[data-layer="box-1"]')!.dataset.phase).toBe('on');
});

test('click selects, shift-click toggles, empty click clears', () => {
  mount();
  click(30, 30);
  expect(ui.selection).toEqual(['box-1']);
  expect(host.querySelectorAll('.cuelay-outline').length).toBe(1);
  expect(host.querySelectorAll('[data-handle]:not([data-handle=turn])').length).toBe(8);
  click(310, 210, { shiftKey: true });
  expect(ui.selection).toEqual(['box-1', 'text-2']);
  expect(host.querySelectorAll('.cuelay-outline').length).toBe(2);
  expect(host.querySelectorAll('[data-handle]').length).toBe(0); // handles for a single selection only
  click(30, 30, { shiftKey: true });
  expect(ui.selection).toEqual(['text-2']);
  click(310, 210);
  expect(ui.selection).toEqual(['text-2']);
  click(600, 340);
  expect(ui.selection).toEqual([]);
  expect(store.canUndo).toBe(false); // selecting is not an edit
  expect(store.version).toBe(0);
});

test('a drag from empty space draws a band and selects every layer it touches; Shift adds to the selection', () => {
  mount();
  const band = () => host.querySelector<HTMLElement>('.cuelay-band');
  down(5, 5);
  move(150, 100); // over box-1 (20–120, 20–70)
  expect(ui.selection).toEqual(['box-1']);
  expect([band()!.style.left, band()!.style.top, band()!.style.width, band()!.style.height]).toEqual(['5px', '5px', '145px', '95px']);
  move(350, 230); // and text-2 (300–400, 200–240)
  expect(ui.selection).toEqual(['box-1', 'text-2']);
  move(100, 50); // back: box-1 only
  expect(ui.selection).toEqual(['box-1']);
  up(100, 50);
  expect(band()).toBeNull();
  expect(store.version).toBe(0); // selecting is not an edit

  click(310, 210); // text-2
  down(600, 340, { shiftKey: true });
  move(10, 10); // up and left, over box-1
  expect(ui.selection).toEqual(['text-2', 'box-1']);
  up(10, 10);
});

test('a hidden layer is not drawn and not picked; a locked one is drawn but not picked, dragged or banded', () => {
  mount(toggleLocked(toggleHidden(project(), 'text-2'), 'box-1'));
  expect(host.querySelector('.cuelay-stage [data-layer="text-2"]')).toBeNull();
  expect(host.querySelector('.cuelay-stage [data-layer="box-1"]')).not.toBeNull();
  click(310, 210); // where text-2 is
  click(30, 30); // box-1
  expect(ui.selection).toEqual([]);
  down(5, 5);
  move(600, 340); // over both
  expect(ui.selection).toEqual([]);
  up(600, 340);
  ui = { ...ui, selection: ['box-1'] }; // picked in the panel: still not moved on the canvas
  canvas.update();
  expect(host.querySelectorAll('[data-handle]').length).toBe(0); // no handles to resize it by
  expect(host.querySelector('.cuelay-outline')!.hasAttribute('data-locked')).toBe(true);
  down(30, 30);
  move(80, 80);
  up(80, 80);
  expect(box('box-1')).toMatchObject({ x: 20, y: 20 });
  expect(store.version).toBe(0);
});

test('words typed in place survive a drag that starts straight after them', () => {
  mount();
  frame().dispatchEvent(new MouseEvent('dblclick', { clientX: 310, clientY: 210, bubbles: true }));
  const t = host.querySelector<HTMLTextAreaElement>('textarea.cuelay-text-edit')!;
  t.value = 'Typed';
  t.dispatchEvent(new Event('input', { bubbles: true }));
  down(30, 30); // box-1: the browser would blur the editor only after this press
  move(60, 60);
  up(60, 60);
  expect((store.state.creative.layers.find(l => l.id === 'text-2')!.content as { text: string }).text).toBe('Typed');
  expect(box('box-1')).toMatchObject({ x: 50, y: 50 });
});

test('a locked layer stays put when dragged along with others', () => {
  mount(toggleLocked(project(), 'box-1'));
  ui = { ...ui, selection: ['text-2', 'box-1'] };
  canvas.update();
  down(310, 210);
  move(340, 230);
  up(340, 230);
  expect([box('text-2'), box('box-1')]).toMatchObject([{ x: 330, y: 220 }, { x: 20, y: 20 }]);
});

test('Space on a focused button in the canvas is the button’s, not a pan', () => {
  mount();
  const b = host.querySelector<HTMLButtonElement>('.zoom-control [data-zoom="in"]')!;
  b.focus();
  expect(b.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))).toBe(true);
  expect(host.hasAttribute('data-pan')).toBe(false);
});

test('double-click a text layer to edit its words in place: blur commits, Esc cancels', () => {
  mount();
  const dbl = (x: number, y: number) => frame().dispatchEvent(new MouseEvent('dblclick', { clientX: x, clientY: y, bubbles: true }));
  const editor = () => host.querySelector<HTMLTextAreaElement>('textarea.cuelay-text-edit');
  const text = () => (store.state.creative.layers.find(l => l.id === 'text-2')!.content as { text: string }).text;
  const before = text();
  dbl(30, 30); // a box: nothing to type
  expect(editor()).toBeNull();
  dbl(310, 210);
  expect(ui.selection).toEqual(['text-2']);
  const t = editor()!;
  expect(t.value).toBe(before);
  expect(document.activeElement).toBe(t);
  expect([t.style.left, t.style.top, t.style.width, t.style.height]).toEqual(['300px', '200px', '100px', '40px']);
  expect(host.querySelector('.cuelay-stage [data-layer="text-2"]')!.hasAttribute('data-editing')).toBe(true);
  t.value = 'Shop\nnow';
  t.dispatchEvent(new Event('input', { bubbles: true }));
  expect(store.version).toBe(0); // typing is not a commit
  t.blur();
  expect(text()).toBe('Shop\nnow');
  expect(store.version).toBe(1);
  expect(editor()).toBeNull();
  expect(host.querySelector('.cuelay-stage [data-layer="text-2"]')!.hasAttribute('data-editing')).toBe(false);

  dbl(310, 210);
  editor()!.value = 'zzz';
  editor()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(editor()).toBeNull();
  expect(text()).toBe('Shop\nnow');
  expect(store.version).toBe(1);
});

test('the top layer under the pointer is the one selected; a layer outside its time is not', () => {
  let p = setBox(project(), 'text-2', { x: 20, y: 20 }); // over box-1
  mount(p);
  click(30, 30);
  expect(ui.selection).toEqual(['text-2']);
  canvas.destroy(); host.remove();
  p = updateLayer(p, 'text-2', l => ({ ...l, timing: { in: 5, out: 10 } }));
  mount(p);
  click(30, 30);
  expect(ui.selection).toEqual(['box-1']);
});

test('a drag is one undo step', () => {
  mount();
  down(30, 30);
  for (let i = 1; i <= 20; i++) move(30 + i, 30);
  up(50, 30);
  expect(box('box-1')).toMatchObject({ x: 40, y: 20 });
  expect(ui.selection).toEqual(['box-1']);
  store.undo();
  expect(box('box-1')).toMatchObject({ x: 20, y: 20 });
  expect(store.canUndo).toBe(false);
});

test('a drag moves every selected layer', () => {
  mount();
  click(30, 30);
  click(310, 210, { shiftKey: true });
  down(310, 210);
  move(321, 223);
  up(321, 223);
  expect(box('box-1')).toMatchObject({ x: 31, y: 33 });
  expect(box('text-2')).toMatchObject({ x: 311, y: 213 });
  store.undo();
  expect(box('text-2')).toMatchObject({ x: 300, y: 200 });
});

describe('groups', () => {
  /** project() with box-3 at 500,300 50×30 on top, and box-1 and text-2 grouped. */
  function grouped(): Project {
    const p = setBox(addLayer(project(), 'box').project, 'box-3', { x: 500, y: 300, width: 50, height: 30 });
    return { ...p, groups: [{ id: 'group-1', name: 'Group 1', layers: ['box-1', 'text-2'] }] };
  }

  test('pressing a grouped layer drags its group, one undo step', () => {
    mount(grouped());
    down(30, 30);
    expect(ui.selection).toEqual(['text-2', 'box-1']);
    move(40, 35);
    move(50, 40);
    up(50, 40);
    expect(ui.selection).toEqual(['text-2', 'box-1']);
    expect(box('box-1')).toMatchObject({ x: 40, y: 30 });
    expect(box('text-2')).toMatchObject({ x: 320, y: 210 });
    expect(box('box-3')).toMatchObject({ x: 500, y: 300 });
    store.undo();
    expect(box('box-1')).toMatchObject({ x: 20, y: 20 });
    expect(box('text-2')).toMatchObject({ x: 300, y: 200 });
    expect(store.canUndo).toBe(false);
  });

  test('a member picked in the panel drags alone', () => {
    mount(grouped(), { selection: ['box-1'] });
    down(30, 30);
    move(50, 40);
    up(50, 40);
    expect(ui.selection).toEqual(['box-1']);
    expect(box('box-1')).toMatchObject({ x: 40, y: 30 });
    expect(box('text-2')).toMatchObject({ x: 300, y: 200 });
  });

  test('shift-pressing a grouped layer adds or removes its whole group', () => {
    mount(grouped(), { selection: ['box-3'] });
    click(30, 30, { shiftKey: true });
    expect(ui.selection).toEqual(['box-3', 'text-2', 'box-1']);
    click(310, 210, { shiftKey: true });
    expect(ui.selection).toEqual(['box-3']);
    ui = { ...ui, selection: ['box-1'] }; // one member, picked in the panel
    click(310, 210, { shiftKey: true });
    expect(ui.selection).toEqual(['box-1', 'text-2']);
    expect(store.version).toBe(0);
  });
});

test('drag snaps to the frame centre', () => {
  mount();
  down(30, 30);
  move(30 + 247, 30); // centre x 70 → 317: within 4 of 320
  expect(box('box-1').x).toBe(270);
  expect(guides()).toEqual(['x@320']);
  expect(host.querySelector<HTMLElement>('.cuelay-guide')!.style.left).toBe('320px');
  move(30 + 240, 30); // 310: out of reach again
  expect(box('box-1').x).toBe(260);
  expect(guides()).toEqual([]);
  move(30 + 247, 30);
  up(277, 30);
  expect(guides()).toEqual([]); // guides only while dragging
  expect(box('box-1').x).toBe(270);
});

test('drag snaps to another layer', () => {
  mount();
  down(30, 30);
  move(30 + 182, 30 + 100); // box-1 x 202..302: right edge 2 from text-2's left edge (300)
  expect(box('box-1')).toMatchObject({ x: 200, y: 120 });
  expect(guides()).toEqual(['x@300']);
  up(212, 130);
});

test('pointercancel ends the gesture', () => {
  mount();
  down(30, 30);
  move(40, 30);
  fire('pointercancel', 40, 30);
  move(70, 30);
  expect(box('box-1').x).toBe(30);
  store.undo();
  expect(box('box-1').x).toBe(20);
  expect(store.canUndo).toBe(false);

  down(30, 30);
  move(45, 30);
  fire('lostpointercapture', 45, 30);
  move(90, 30);
  up(90, 30);
  expect(box('box-1').x).toBe(35);
  expect(guides()).toEqual([]);
});

test('a sliding layer’s dot sets where it comes from; dragged off the frame, the layer starts wholly hidden', () => {
  mount(updateLayer(project(), 'box-1', l => ({ ...l, enter: 'slide', exit: 'fade' })));
  click(30, 30);
  expect(host.querySelector('[data-handle="to"]')).toBeNull(); // a fade leaves where it is
  expect(host.querySelector('.cuelay-path')).not.toBeNull(); // the line from the layer to its dot
  // box-1 is 20,20 100×50: its center 70,45, and the dot 20 below that by default
  fire('pointerdown', 70, 65, {}, handle('from'));
  move(-20, 65);
  up(-20, 65);
  // the center at -20 is off the frame, but the right edge (120 − 90) would still show: out along the line until it doesn't
  expect(store.state.creative.layers.find(l => l.id === 'box-1')!.from).toEqual({ x: -120, y: 27 });
  store.undo();
  expect(store.state.creative.layers.find(l => l.id === 'box-1')!.from).toBeUndefined();
});

test('Shift keeps a slide’s line straight across or straight up and down', () => {
  mount(updateLayer(project(), 'box-1', l => ({ ...l, enter: 'slide', exit: 'slide' })));
  click(30, 30);
  const at = (k: 'from' | 'to') => store.state.creative.layers.find(l => l.id === 'box-1')![k];
  fire('pointerdown', 70, 65, {}, handle('from')); // box-1's center 70,45; the dot 20 below
  fire('pointermove', -20, 70, { shiftKey: true });
  up(-20, 70);
  expect(at('from')).toEqual({ x: -120, y: 0 }); // mostly sideways: straight across, then out until hidden
  fire('pointerdown', 70, 25, {}, handle('to')); // 20 above
  fire('pointermove', 80, -5, { shiftKey: true });
  up(80, -5);
  expect(at('to')).toEqual({ x: 0, y: -70 }); // mostly up: straight up, out until hidden
});

test('resize from the bottom-right handle', () => {
  mount();
  click(30, 30);
  const v = store.version;
  fire('pointerdown', 120, 70, {}, handle('se'));
  for (let i = 1; i <= 10; i++) move(120 + 3 * i, 70 + 2 * i);
  up(150, 90);
  expect(box('box-1')).toEqual({ x: 20, y: 20, width: 130, height: 70, h: 'start', v: 'start' });
  store.undo();
  expect(box('box-1')).toMatchObject({ width: 100, height: 50 });
  expect(store.version).toBe(v + 11); // one commit, nine replaces, one undo
  expect(store.canUndo).toBe(false);
});

test('resize from the top-left handle keeps the opposite corner', () => {
  mount();
  click(30, 30);
  fire('pointerdown', 20, 20, {}, handle('nw'));
  move(10, 5);
  up(10, 5);
  expect(box('box-1')).toMatchObject({ x: 10, y: 5, width: 110, height: 65 });
  fire('pointerdown', 65, 5, {}, handle('n'));
  move(300, 15);
  up(300, 15);
  expect(box('box-1')).toMatchObject({ x: 10, y: 15, width: 110, height: 55 }); // an edge handle moves one axis
});

test('resize clamps to 8 px', () => {
  mount();
  click(30, 30);
  fire('pointerdown', 120, 70, {}, handle('se'));
  move(-900, -900);
  up(-900, -900);
  expect(box('box-1')).toMatchObject({ x: 20, y: 20, width: 8, height: 8 });
  fire('pointerdown', 20, 20, {}, handle('nw'));
  move(900, 900);
  up(900, 900);
  expect(box('box-1')).toMatchObject({ x: 20, y: 20, width: 8, height: 8 }); // the far corner stays put
});

test('preview sizes disable editing, and a press there says why', () => {
  mount(project(), { frame: 'vertical', selection: ['box-1'] });
  expect(FRAME_SIZES.vertical).toMatchObject({ width: 360, height: 640 });
  expect([frame().style.width, frame().style.height]).toEqual(['360px', '640px']);
  expect(host.querySelectorAll('.cuelay-outline, [data-handle]').length).toBe(0);
  down(30, 30);
  move(80, 80);
  up(80, 80);
  click(310, 210);
  expect(store.version).toBe(0);
  expect(ui.selection).toEqual(['box-1']);
  expect(ui.hint).toBe('This size is for checking only. To move layers, choose Design in View.');
  // The stage is laid out by the pins, as the runtime does it.
  expect(host.querySelector<HTMLElement>('[data-layer="box-1"]')!.style.left).toBe('calc(20 * var(--u, 1px))');
  ui = { ...ui, frame: 'design' };
  canvas.update();
  expect(frame().style.width).toBe('640px');
  expect(host.querySelectorAll('[data-handle]:not([data-handle=turn])').length).toBe(8);
});

test('pointer deltas are divided by the scale', () => {
  mount();
  Object.defineProperty(host, 'clientWidth', { value: 1280 + 48 });
  Object.defineProperty(host, 'clientHeight', { value: 720 + 48 });
  canvas.update();
  expect(frame().style.transform).toBe('scale(2)');
  down(60, 60); // 30,30 in the design frame
  move(100, 60);
  up(100, 60);
  expect(ui.selection).toEqual(['box-1']);
  expect(box('box-1').x).toBe(40);
});

test('a press that moves under 3 screen px is a click, not an edit', () => {
  mount();
  down(30, 30);
  move(32, 31);
  up(32, 31);
  expect(ui.selection).toEqual(['box-1']);
  expect(box('box-1')).toMatchObject({ x: 20, y: 20 });
  expect(store.canUndo).toBe(false);
});

test('the snap reach is 4 screen px at any scale', () => {
  mount();
  Object.defineProperty(host, 'clientWidth', { value: 1280 + 48 });
  Object.defineProperty(host, 'clientHeight', { value: 720 + 48 });
  canvas.update(); // scale 2
  down(60, 60);
  move(60 + 2 * 247, 60); // centre 317: 3 design px = 6 screen px from 320, out of reach
  expect(box('box-1').x).toBe(267);
  expect(guides()).toEqual([]);
  move(60 + 2 * 249, 60); // centre 319: 2 screen px away
  expect(box('box-1').x).toBe(270);
  expect(guides()).toEqual(['x@320']);
  up(60 + 2 * 249, 60);
});

test('a second pointer and a right button do not start a gesture', () => {
  mount();
  down(30, 30, { button: 2 });
  expect(ui.selection).toEqual([]);
  down(30, 30);
  fire('pointermove', 60, 30, { pointerId: 2 });
  expect(box('box-1').x).toBe(20);
  up(30, 30);
});

test('destroy removes the canvas and its stage styles', () => {
  mount();
  const sheets = document.head.querySelectorAll('style').length;
  canvas.destroy();
  expect(host.children.length).toBe(0);
  expect(document.head.querySelectorAll('style').length).toBe(sheets - 1);
  mount(); // afterEach destroys this one
});

test("the canvas shows a curated font from the editor's files", () => {
  const inter = CURATED.find(f => f.id === 'inter')!;
  const p = updateLayer(project(), 'text-2', l => (l.content.kind === 'text' ? { ...l, content: { ...l.content, style: { ...l.content.style, family: inter.stack } } } : l));
  const face = { family: 'Inter', src: fontFile(inter).href, weights: [100, 900] };
  expect(shownCreative(p.creative, x => x).fonts).toEqual([face]);
  expect(shownCreative(p.creative, x => x, f => `fonts/${f.id}`).fonts).toEqual([{ ...face, src: 'fonts/inter' }]);
  expect(shownCreative(project().creative, x => x).fonts).toEqual([]);
  // A family the creative already declares is the user's: no second face.
  const own = { ...p.creative, fonts: [{ family: 'Inter', src: 'assets/own.woff2' }] };
  expect(shownCreative(own, x => `blob:${x}`).fonts).toEqual([{ family: 'Inter', src: 'blob:assets/own.woff2' }]);
  // And it reaches the canvas's stylesheet.
  mount(p);
  const css = [...document.head.querySelectorAll('style')].map(s => s.textContent).join('');
  expect(css).toContain(`@font-face{font-family:"Inter";src:url(${JSON.stringify(fontFile(inter).href)});font-weight:100 900}`);
});

test('a reply layer shows only while its QR code, its scan or a reply layer is selected: a scan has no time', () => {
  const made = setMemberScan(addLayer(project(), 'qr').project, 'qr-3', true);
  if ('error' in made) throw new Error(made.error);
  mount(bindLayer(made.project, 'box-1', made.id), { time: 1 });
  const phase = () => host.querySelector<HTMLElement>('.cuelay-stage [data-layer="box-1"]')!.dataset.phase;
  expect(phase()).toBe('before');
  for (const u of [{ selection: ['qr-3'] }, { event: made.id }, { selection: ['box-1'] }]) {
    ui = { ...ui, selection: [], event: undefined, ...u };
    canvas.update();
    expect(phase()).toBe('on');
  }
  ui = { ...ui, selection: ['text-2'], event: undefined };
  canvas.update();
  expect(phase()).toBe('before');
});

test('a layer bound to a Player event shows, and can be pressed, only during the event', () => {
  const made = addEvent(project(), 'pause', 4);
  if ('error' in made) throw new Error(made.error);
  mount(bindLayer(made.project, 'box-1', 'pause-1'));
  const phase = () => host.querySelector<HTMLElement>('.cuelay-stage [data-layer="box-1"]')!.dataset.phase;
  expect(phase()).toBe('before');
  click(50, 40); // where box-1 would be
  expect(ui.selection).toEqual([]);
  ui = { ...ui, time: 5 };
  canvas.update();
  expect(phase()).toBe('on');
  click(50, 40);
  expect(ui.selection).toEqual(['box-1']);
  ui = { ...ui, time: 7 };
  canvas.update();
  expect(phase()).toBe('after');
});

describe('player events at the playhead', () => {
  /** shrink-1 at 5 s for 3 s, 60 % top right; pause-2 at 10 s for 3 s. */
  function withEvents(): Project {
    let p = project();
    for (const [type, at] of [['shrink', 5], ['pause', 10]] as const) {
      const r = addEvent(p, type, at);
      if ('error' in r) throw new Error(r.error);
      p = r.project;
    }
    return { ...p, creative: { ...p.creative, events: p.creative.events.map(e => (e.type === 'shrink' ? { ...e, corner: 'top-right' } : e)) } };
  }
  const backdrop = () => host.querySelector<HTMLVideoElement>('.cuelay-backdrop')!;
  const rect = () => { const s = backdrop().style; return [s.left, s.top, s.width, s.height]; };
  const note = () => host.querySelector('.cuelay-player')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  const at = (time: number, over: Partial<Ui> = {}) => { ui = { ...ui, time, ...over }; canvas.update(); };

  test('inside a shrink the video is drawn where the player puts it, and the canvas says so', () => {
    mount(withEvents());
    expect([rect(), note()]).toEqual([['', '', '', ''], null]);
    at(6);
    expect(rect()).toEqual(['256px', '0px', '384px', '216px']);
    expect(note()).toBe('Shrink 1: the video at 60%, top right');
    at(8.5);
    expect([rect(), note()]).toEqual([['', '', '', ''], null]);
    at(11);
    expect(note()).toBe('Pause 2: the video paused');
  });

  test('inside a shrink a drag snaps to the shrunk video’s edges, to lay out the L around it', () => {
    mount(withEvents());
    at(6); // the video at x 256..640, y 0..216
    down(30, 30);
    move(30 + 134, 30); // right edge 120 → 254: within 4 of the video's left edge
    expect(box('box-1').x).toBe(156);
    expect(guides()).toEqual(['x@256']);
    up(164, 30);
    at(0);
    down(170, 30); // the box, now at x 156
    move(170 + 101, 30); // left edge 257: 1 from where the shrunk video was, but no shrink here
    expect([box('box-1').x, guides()]).toEqual([257, []]);
  });

  test('mid-transition the video and the bands are drawn at the scale for that instant', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    mount(made.project);
    const side = () => host.querySelector<HTMLElement>(`.cuelay-stage [data-layer="${made.layers[0]}"]`)!;
    at(5.5);
    expect([rect()[2], side().style.width, side().dataset.phase]).toEqual(['512px', '20%', 'on']);
    at(8.5); // way back: the same scale, the window long over
    expect([rect()[2], side().style.width, side().dataset.phase]).toEqual(['512px', '20%', 'on']);
    at(9);
    expect([rect()[2], side().dataset.phase]).toEqual(['', 'after']);
  });

  test('on the way back the bands are shown, the note is there and a drag snaps; whole again, the bands are outside their time', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    const id = made.layers[0];
    mount(made.project, { selection: [id] });
    const ghosted = () => host.querySelector(`.cuelay-stage [data-layer="${id}"]`)!.hasAttribute('data-ghost');
    const label = () => host.querySelector('.cuelay-when')?.textContent ?? null;
    at(8.5);
    expect([ghosted(), label(), host.querySelector('[data-ghost]'), note()]).toEqual([false, null, null, expect.stringMatching(/^Squeezeback \d+: the video at 60%/)]);
    ui = { ...ui, selection: [] };
    down(30, 30);
    move(30 + 362, 30); // this shrink is top-left: the video spans x 0..384; left edge 382 is within 4 of its right edge
    expect([box('box-1').x, guides()]).toEqual([384, ['x@384']]);
    up(392, 30);
    at(9, { selection: [id] });
    expect([ghosted(), label()]).toEqual([true, expect.stringMatching(/^Shown /)]);
  });

  test('selected, the bands are one L outline: the outer edge and the video\'s, no cross between panels', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    mount(made.project);
    at(6, { selection: made.layers });
    expect([host.querySelectorAll('.cuelay-outline').length, host.querySelectorAll('.cuelay-outline[data-l]').length]).toEqual([1, 1]);
    const { width, height } = made.project.creative.frame;
    const v = { x: 0, y: 0, w: Math.round(width * 0.6), h: Math.round(height * 0.6) }; // 60%, top left
    expect(host.querySelector('.cuelay-outline[data-l] path')!.getAttribute('d')).toMatch(new RegExp(`^M0 0h${width}v${height}h-${width}ZM0 0h${v.w}v${v.h}h-${v.w}Z$`));
  });

  test('the bands are one L: no band is named on the canvas', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    mount(made.project);
    at(6);
    expect(host.querySelectorAll('.cuelay-band-name')).toHaveLength(0);
  });

  test('a press inside a band picks the layer in it, and nothing in the corner band shows outside its layout', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    const text = 'text-2';
    let p = placeInBand(made.project, text, made.layers[1]);
    mount(p);
    at(6);
    const b = box(text);
    down(b.x + 2, b.y + 2);
    up(b.x + 2, b.y + 2);
    expect(ui.selection).toEqual([text]);
    p = setLayout(placeInBand(p, text, made.layers[2]), made.id, 'vertical');
    mount(p);
    at(6);
    const c = box(text);
    down(c.x + 2, c.y + 2);
    up(c.x + 2, c.y + 2);
    expect(ui.selection).not.toContain(text);
  });

  test('a plain layer above a band is picked over what is in the band under it', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    const text = 'text-2';
    const q = placeInBand(made.project, text, made.layers[1]);
    const b = q.creative.layers.find(l => l.id === text)!.box;
    const over = addLayer(q, 'box'); // appended: listed above the bands
    mount(setBox(over.project, over.id, { x: b.x, y: b.y, width: b.width, height: b.height }));
    at(6);
    down(b.x + 2, b.y + 2);
    up(b.x + 2, b.y + 2);
    expect(ui.selection).toEqual([over.id]);
  });

  test('a corner band the layout leaves out is not pressable', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    const corner = made.layers[2];
    const p = setLayout(made.project, made.id, 'vertical');
    const r = p.creative.layers.find(l => l.id === corner)!.box;
    mount(p);
    at(6);
    down(r.x, r.y);
    up(r.x, r.y);
    expect(ui.selection).not.toContain(corner);
  });

  test('the shrunk video\'s edge is drawn only on the design frame', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    mount(made.project);
    at(6);
    expect(host.querySelector('.cuelay-backdrop[data-shrunk]')).not.toBeNull();
    at(6, { frame: 'large' });
    expect(host.querySelector('.cuelay-backdrop[data-shrunk]')).toBeNull();
  });

  test('a layer in a hidden band is not on the canvas to press', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    const text = 'text-2';
    const p = toggleHidden(placeInBand(made.project, text, made.layers[1]), made.layers[1]);
    mount(p);
    at(6);
    const b = box(text);
    down(b.x + 2, b.y + 2);
    up(b.x + 2, b.y + 2);
    expect(ui.selection).not.toContain(text);
  });

  test('a band has no handles and does not move', () => {
    const made = addSqueezeback(project(), 5);
    if ('error' in made) throw new Error(made.error);
    mount(made.project);
    at(5.5);
    const id = made.layers[0];
    const before = { ...box(id) };
    const x = before.x + before.width / 2, y = before.y + before.height / 2;
    down(x, y);
    move(x + 30, y + 20);
    up(x + 30, y + 20);
    expect(ui.selection).toEqual([...made.layers].reverse()); // a press on one panel selects them all
    expect(box(id)).toEqual(before);
    expect(host.querySelector('[data-handle]')).toBeNull();
  });

  test('a frame size shrinks the video within that frame; the preview leaves the canvas alone', () => {
    mount(withEvents(), { frame: 'vertical' });
    at(6);
    const f = FRAME_SIZES.vertical;
    expect(rect()).toEqual([`${f.width - Math.round(f.width * 0.6)}px`, '0px', `${Math.round(f.width * 0.6)}px`, `${Math.round(f.height * 0.6)}px`]);
    at(6, { preview: true });
    expect([rect(), note()]).toEqual([['', '', '', ''], null]);
  });
});

test('a selected card shows its thank-you while ui.thanks is on', () => {
  let p = addLayer(project(), 'card').project;
  p = updateLayer(p, 'card-3', l => ({ ...l, content: { ...l.content, thanks: 'Thank you!' } as typeof l.content }));
  mount(p, { selection: ['card-3'] });
  const thanking = () => host.querySelector('.cuelay-stage [data-layer="card-3"] .cuelay-card')!.hasAttribute('data-thanks');
  expect(thanking()).toBe(false);
  ui = { ...ui, thanks: true };
  canvas.update();
  expect(thanking()).toBe(true);
  ui = { ...ui, selection: [] };
  canvas.update();
  expect(thanking()).toBe(false);
});

describe('a selected layer outside its time', () => {
  /** text-2 (at 300,200 100×40) shows from 5 s to 10 s; the playhead is at 0. */
  const later = () => updateLayer(project(), 'text-2', l => ({ ...l, timing: { in: 5, out: 10 } }));
  const ghost = (id: string) => host.querySelector(`.cuelay-stage [data-layer="${id}"]`)!.hasAttribute('data-ghost');
  const when = () => host.querySelector('.cuelay-when')?.textContent ?? null;
  const show = (u: Partial<Ui>) => { ui = { ...ui, ...u }; canvas.update(); };

  test('shows dimmed, saying when it is shown', () => {
    mount(later());
    expect([ghost('text-2'), when()]).toEqual([false, null]);
    show({ selection: ['text-2'] });
    expect([ghost('text-2'), when()]).toEqual([true, 'Shown 5–10 s']);
    show({ time: 7 }); // in its time: shown as it is
    expect([ghost('text-2'), when()]).toEqual([false, null]);
    show({ time: 0, selection: ['box-1'] });
    expect([ghost('text-2'), ghost('box-1'), when()]).toEqual([false, false, null]);
  });

  test('can be dragged, one undo step', () => {
    mount(later(), { selection: ['text-2'] });
    down(310, 210);
    move(330, 210);
    up(330, 210);
    expect(box('text-2')).toMatchObject({ x: 320, y: 200 });
    expect(ui.selection).toEqual(['text-2']);
    store.undo();
    expect(box('text-2')).toMatchObject({ x: 300, y: 200 });
  });

  test('bound to a Player event, says when the event runs', () => {
    const made = addEvent(project(), 'pause', 4);
    if ('error' in made) throw new Error(made.error);
    mount(bindLayer(made.project, 'box-1', 'pause-1'), { selection: ['box-1'] });
    expect(ghost('box-1')).toBe(true);
    expect(when()).toMatch(/^Shown 4–\d+(\.\d)? s$/);
  });

  test('is not shown while previewing or in another frame size', () => {
    mount(later(), { selection: ['text-2'], frame: 'small' });
    expect([ghost('text-2'), when()]).toEqual([false, null]);
    show({ frame: 'design', preview: true });
    expect([ghost('text-2'), when()]).toEqual([false, null]);
  });
});

test('toFrame maps a client point to frame coordinates', () => {
  mount();
  // A host that fits the 640×360 frame at twice its size, inside the 24px margin.
  Object.defineProperties(host, { clientWidth: { value: 640 * 2 + 48 }, clientHeight: { value: 360 * 2 + 48 } });
  canvas.update();
  frame().getBoundingClientRect = () => ({ left: 100, top: 50, width: 1280, height: 720, right: 1380, bottom: 770, x: 100, y: 50, toJSON: () => ({}) });
  expect(canvas.toFrame(300, 250)).toEqual({ x: 100, y: 100 });
});

describe('zoom and pan', () => {
  const view = () => ({ k: Number(frame().style.getPropertyValue('--k')), left: parseFloat(frame().style.left), top: parseFloat(frame().style.top) });
  const zoomBtn = (z: string) => host.querySelector<HTMLButtonElement>(`.zoom-control [data-zoom="${z}"]`)!;
  const wheel = (o: WheelEventInit) => {
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...o });
    // happy-dom's WheelEvent is not a MouseEvent: no keys or point. A browser's is.
    for (const k of ['ctrlKey', 'metaKey', 'clientX', 'clientY'] as const) Object.defineProperty(e, k, { value: o[k] ?? (k.endsWith('Key') ? false : 0) });
    return frame().dispatchEvent(e);
  };
  const space = (type: 'keydown' | 'keyup') => document.body.dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true }));

  test('the control steps through the zoom levels and its percentage fits again', () => {
    mount(); // a host with no size fits at 100%
    expect([zoomBtn('fit').textContent, zoomBtn('fit').hasAttribute('data-fit')]).toEqual(['100%', true]);
    zoomBtn('in').click();
    expect([view().k, zoomBtn('fit').textContent, zoomBtn('fit').hasAttribute('data-fit')]).toEqual([1.5, '150%', false]);
    expect(frame().style.transform).toBe('scale(1.5)');
    expect(canvas.toFrame(150, 75)).toEqual({ x: 100, y: 50 }); // pointer maths follows the zoom
    zoomBtn('out').click();
    zoomBtn('out').click();
    expect(view().k).toBe(0.75);
    canvas.zoom(8);
    zoomBtn('in').click();
    expect(view().k).toBe(8); // the top step
    zoomBtn('fit').click();
    expect([view().k, view().left, zoomBtn('fit').hasAttribute('data-fit')]).toEqual([1, 24, true]);
    expect(store.version).toBe(0); // the view is not the project
  });

  test('Ctrl or Cmd with the wheel (a pinch) zooms about the pointer; the wheel alone pans', () => {
    mount();
    const before = view();
    expect(wheel({ ctrlKey: true, deltaY: -50, clientX: 200, clientY: 100 })).toBe(false); // not the page's zoom
    const after = view();
    expect(after.k).toBeCloseTo(Math.exp(0.5));
    // The frame point under the pointer stays under it.
    expect((200 - after.left) / after.k).toBeCloseTo((200 - before.left) / before.k);
    expect((100 - after.top) / after.k).toBeCloseTo((100 - before.top) / before.k);
    wheel({ deltaX: 30, deltaY: 40 });
    expect(view()).toEqual({ k: after.k, left: after.left - 30, top: after.top - 40 });
  });

  test('Space-drag and middle-drag pan, and neither selects nor moves a layer', () => {
    mount();
    space('keydown');
    expect(host.hasAttribute('data-pan')).toBe(true);
    down(30, 30); // over box-1
    move(80, 90);
    up(80, 90);
    expect([view().left, view().top]).toEqual([24 + 50, 24 + 60]);
    space('keyup');
    expect(host.hasAttribute('data-pan')).toBe(false);
    down(30, 30, { button: 1 });
    fire('pointermove', 20, 30, { button: 1 });
    fire('pointerup', 20, 30, { button: 1 });
    expect([view().left, view().top]).toEqual([24 + 40, 24 + 60]);
    expect([ui.selection, store.version]).toEqual([[], 0]);
    expect(box('box-1')).toMatchObject({ x: 20, y: 20 });
  });

  test('a new frame size fits again', () => {
    mount();
    canvas.zoom(2);
    ui = { ...ui, frame: Object.keys(FRAME_SIZES)[0] as Ui['frame'] };
    canvas.update();
    expect(zoomBtn('fit').hasAttribute('data-fit')).toBe(true);
  });
});

describe('landscape and portrait', () => {
  const at = (time: number, over: Partial<Ui> = {}) => { ui = { ...ui, time, ...over }; canvas.update(); };
  const backdrop = () => host.querySelector<HTMLVideoElement>('.cuelay-backdrop')!;
  const squeezeback = () => { const r = addSqueezeback(project(), 5); if ('error' in r) throw new Error(r.error); return r; };

  test('the frame size says which viewer the canvas shows; Design shows everything', () => {
    expect(viewShape('design')).toBeUndefined();
    expect(viewShape('vertical')).toBe('portrait');
    for (const f of ['small', 'large', 'fullscreen'] as const) expect(viewShape(f)).toBe('landscape');
  });

  test('Vertical leaves a landscape squeezeback out: no panels, the video stays whole', () => {
    mount(squeezeback().project);
    at(6, { frame: 'vertical' });
    expect(host.querySelectorAll('.cuelay-layer[data-band]')).toHaveLength(0);
    expect([backdrop().style.left, backdrop().style.width]).toEqual(['', '']);
    expect(host.querySelector('.cuelay-player')).toBeNull();
    at(6, { frame: 'large' });
    expect(host.querySelectorAll('.cuelay-layer[data-band]').length).toBeGreaterThan(0);
  });

  const placed = (p: Project, id: string, pl: 'screen' | 'web'): Project => { const r = setPlacement(p, id, pl); if ('error' in r) throw new Error(r.error); return r; };
  test('the place switch draws only what is for it; absent, both', () => {
    const p = placed(placed(project(), 'box-1', 'web'), 'text-2', 'screen');
    const ids = () => [...host.querySelectorAll('.cuelay-layer')].map(e => e.getAttribute('data-layer'));
    mount(p);
    at(6, { frame: 'large' });
    expect(ids()).toEqual(['box-1', 'text-2']);
    at(6, { place: 'screen' });
    expect(ids()).toEqual(['text-2']);
    at(6, { place: 'web' });
    expect(ids()).toEqual(['box-1']);
    const q = setOrientation(placed(project(), 'box-1', 'web'), 'box-1', 'landscape') as Project;
    mount(q);
    at(6, { frame: 'vertical', place: 'screen' });
    expect(ids()).toEqual(['text-2']);
    // Both axes: a landscape, screens-only layer is dropped by the frame's shape alone, and drawn when both fit.
    const r = setOrientation(placed(project(), 'text-2', 'screen'), 'text-2', 'landscape') as Project;
    mount(r);
    at(6, { frame: 'vertical', place: 'screen' });
    expect(ids()).not.toContain('text-2');
    at(6, { frame: 'large', place: 'screen' });
    expect(ids()).toContain('text-2');
  });

  test('a selected layer for screens or the web only says so on the canvas', () => {
    mount(placed(project(), 'text-2', 'screen'), { selection: ['text-2'] });
    expect(host.querySelector('[data-selected="text-2"] .cuelay-when')?.textContent).toContain('Screens only');
  });

  test('on Design, a selected layer for one shape says so', () => {
    const p = updateLayer(project(), 'text-2', l => ({ ...l, orientation: 'portrait' }));
    mount(p, { selection: ['text-2'] });
    expect(host.querySelector('[data-selected="text-2"] .cuelay-when')?.textContent).toContain('Portrait only');
  });
});

describe('cropping an image on the canvas', () => {
  const shown = { x: 0, y: 0, width: 100, height: 60 };
  test('a crop blocks the canvas\'s own gestures', () => {
    mount();
    void canvas.cropImage('blob:x', shown);
    expect(canvas.cropping()).toBe(true);
    down(30, 30); // box-1's spot
    expect(ui.selection).toEqual([]);
  });
  test('a second crop is refused and leaves the open one alone', async () => {
    mount();
    const first = canvas.cropImage('blob:x', shown);
    expect(await canvas.cropImage('blob:y', shown)).toBeNull();
    expect(canvas.cropping()).toBe(true);
    expect(host.querySelectorAll('.cuelay-crop').length).toBe(1);
    host.querySelector<HTMLElement>('[data-action="crop-whole"]')!.click();
    expect(await first).toBe('whole');
  });
  test.each([[{ frame: 'small' as const }], [{ preview: true }]])('leaving Design cancels the crop (%j)', async away => {
    mount();
    const r = canvas.cropImage('blob:x', shown);
    ui = { ...ui, ...away };
    canvas.update();
    expect(await r).toBeNull();
    expect(host.querySelector('.cuelay-crop')).toBeNull();
    expect(canvas.cropping()).toBe(false);
  });
  test('cropImage while not editing resolves null', async () => {
    mount();
    ui = { ...ui, frame: 'small' };
    canvas.update();
    expect(await canvas.cropImage('blob:x', shown)).toBeNull();
    expect(host.querySelector('.cuelay-crop')).toBeNull();
  });
  test('a new frame size cancels the crop', async () => {
    mount();
    const r = canvas.cropImage('blob:x', shown);
    store.commit(p => ({ ...p, creative: { ...p.creative, frame: { width: 300, height: 200 } } }));
    expect(await r).toBeNull();
    expect(canvas.cropping()).toBe(false);
  });
  test('destroy ends an open crop', async () => {
    mount();
    const r = canvas.cropImage('blob:x', shown);
    canvas.destroy();
    expect(await r).toBeNull();
  });
  test('the wheel still zooms during a crop', () => {
    mount();
    void canvas.cropImage('blob:x', shown);
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -50, clientX: 200, clientY: 100 });
    host.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});

describe('a card on the canvas', () => {
  /** box-1 at 20,20 shown 0–3 s, text-2 in it at 30,30. */
  const card = (): Project => updateLayer(updateLayer(setBox(project(), 'text-2', { x: 30, y: 30, width: 40, height: 20 }), 'box-1',
    l => ({ ...l, timing: { in: 0, out: 3 } })), 'text-2', l => ({ ...l, inBox: 'box-1' }));
  const at = (time: number) => { ui = { ...ui, time }; canvas.update(); };
  const press = (id: string): void => { const b = box(id); down(b.x + 2, b.y + 2); up(b.x + 2, b.y + 2); };

  test('a content shows and presses exactly when its box does', () => {
    mount(card());
    at(1);
    press('text-2');
    expect(ui.selection).toEqual(['text-2']);
    canvas.destroy(); host.remove();
    mount(card());
    at(5);
    press('text-2');
    expect(ui.selection).not.toContain('text-2');
  });

  test('what is in a hidden box is not on the canvas to press', () => {
    mount(toggleHidden(card(), 'box-1'));
    at(1);
    press('text-2');
    expect(ui.selection).not.toContain('text-2');
  });
});

test('a contained image resizes at its picture shape: no space between the picture and its rectangle', () => {
  const r = addLayer(emptyProject(), 'image', { src: 'assets/pack-1.png', width: 100, height: 100 });
  mount(setBox(r.project, r.id, { x: 20, y: 20, width: 100, height: 100 }));
  const img = host.querySelector<HTMLImageElement>('.cuelay-stage img')!;
  Object.defineProperties(img, { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } });
  img.dispatchEvent(new Event('load'));
  click(70, 70);
  fire('pointerdown', 120, 70, {}, handle('e'));
  move(160, 70);
  up(160, 70);
  expect(box(r.id)).toMatchObject({ x: 20, width: 140, height: 70, y: 35 }); // 2:1, centred on the edge's middle
  fire('pointerdown', 20, 35, {}, handle('nw'));
  move(0, 30);
  up(0, 30);
  expect(box(r.id)).toMatchObject({ x: 0, width: 160, height: 80 }); // the opposite corner stays
  expect(box(r.id).y + box(r.id).height).toBe(105);
});

describe('turned layers on the canvas', () => {
  /** box-1 (20,20 100×50) turned 90 about its centre (70,45): drawn over 45..95 × −5..95. */
  const turned = (): Project => updateLayer(project(), 'box-1', l => ({ ...l, rotate: 90 }));

  test('the outline is turned with the layer', () => {
    const p = turned();
    mount(p, { selection: ['box-1'] });
    const o = host.querySelector<HTMLElement>('[data-selected="box-1"]')!;
    expect(o.style.transform).toBe(turnCss(p.creative.layers[0], p.creative.layers));
  });

  test('a press hits the turned shape, not the unturned rectangle', () => {
    mount(turned());
    click(110, 25); // in the unturned rectangle only
    expect(ui.selection).toEqual([]);
    click(70, 80); // in the turned shape only
    expect(ui.selection).toEqual(['box-1']);
  });

  test('inside a turned box, a press hits what is in it where it is drawn', () => {
    // text-2 (30,30 40×20) in box-1: its centre (50,40) is drawn at (75,25).
    mount(updateLayer(setBox(turned(), 'text-2', { x: 30, y: 30, width: 40, height: 20 }), 'text-2', l => ({ ...l, inBox: 'box-1' })));
    click(75, 25);
    expect(ui.selection).toEqual(['text-2']);
    click(50, 40); // where it would be unturned: the box there
    expect(ui.selection).toEqual(['box-1']);
  });

  test('drag-select takes the turned shape', () => {
    mount(turned());
    down(100, 75); // outside both; the band 90..100 × 75..85 meets the turned shape (45..95 × −5..95), not the unturned (y 20..70)
    move(95, 80);
    move(90, 85);
    up(90, 85);
    expect(ui.selection).toEqual(['box-1']);
  });
});

describe('turning and resizing turned layers', () => {
  const zone = (corner: string) => host.querySelector<HTMLElement>(`[data-handle="turn"][data-corner="${corner}"]`)!;
  const layer = (id: string) => store.state.creative.layers.find(l => l.id === id)!;
  /** From (125,15), round box-1's centre (70,45) by `deg`. */
  const round = (deg: number) => {
    const a = Math.atan2(15 - 45, 125 - 70) + (deg * Math.PI) / 180;
    return { x: 70 + 50 * Math.cos(a), y: 45 + 50 * Math.sin(a) };
  };

  test('a single selection has a turn zone outside each corner; several have none', () => {
    mount(project(), { selection: ['box-1'] });
    expect([...host.querySelectorAll<HTMLElement>('[data-handle="turn"][data-corner]')].map(e => e.dataset.corner)).toEqual(['nw', 'ne', 'se', 'sw']);
    expect(host.querySelectorAll('[data-handle="turn"][data-knob]').length).toBe(1); // and a knob above the top edge
    canvas.destroy(); host.remove();
    mount(project(), { selection: ['box-1', 'text-2'] });
    expect(host.querySelectorAll('[data-handle="turn"]').length).toBe(0);
  });

  test('dragging a turn zone turns the layer round its centre; one undo puts it back', () => {
    mount(project(), { selection: ['box-1'] });
    fire('pointerdown', 125, 15, {}, zone('ne'));
    for (const d of [30, 60, 90]) { const q = round(d); move(q.x, q.y); }
    up(round(90).x, round(90).y);
    expect(layer('box-1').rotate).toBeCloseTo(90, 1);
    store.undo();
    expect('rotate' in layer('box-1')).toBe(false);
    expect(store.canUndo).toBe(false);
  });

  test('dragging the knob turns the layer too', () => {
    mount(project(), { selection: ['box-1'] });
    const knob = host.querySelector<HTMLElement>('[data-handle="turn"][data-knob]')!;
    fire('pointerdown', 70, -10, {}, knob); // above box-1's centre (70,45)
    move(100, 20);
    move(130, 45); // right of the centre: a quarter turn
    up(130, 45);
    expect(layer('box-1').rotate).toBeCloseTo(90, 1);
  });

  test('Shift turns by 15°', () => {
    mount(project(), { selection: ['box-1'] });
    fire('pointerdown', 125, 15, {}, zone('ne'));
    const q = round(52);
    fire('pointermove', q.x, q.y, { shiftKey: true });
    up(q.x, q.y);
    expect(layer('box-1').rotate).toBe(45);
  });

  test('a turned layer resizes along its own sides, the opposite edge staying put', () => {
    const p = updateLayer(project(), 'box-1', l => ({ ...l, rotate: 90 }));
    mount(p, { selection: ['box-1'] });
    const westMiddle = () => { const l = layer('box-1'); return toFrame(l, [l], { x: l.box.x, y: l.box.y + l.box.height / 2 }); };
    const was = westMiddle();
    fire('pointerdown', 70, 95, {}, handle('e')); // its east edge is drawn at the bottom
    move(70, 105);
    move(70, 115);
    up(70, 115);
    expect(layer('box-1').box).toMatchObject({ width: 120, height: 50 });
    expect(westMiddle().x).toBeCloseTo(was.x, 0);
    expect(westMiddle().y).toBeCloseTo(was.y, 0);
  });

  test('a turned contained image keeps its picture shape', () => {
    const r = addLayer(emptyProject(), 'image', { src: 'assets/turn-1.png', width: 100, height: 100 });
    mount(updateLayer(setBox(r.project, r.id, { x: 20, y: 20, width: 100, height: 50 }), r.id, l => ({ ...l, rotate: 30 })), { selection: [r.id] });
    const img = host.querySelector<HTMLImageElement>('.cuelay-stage img')!;
    Object.defineProperties(img, { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } });
    img.dispatchEvent(new Event('load'));
    fire('pointerdown', 0, 0, {}, handle('se'));
    move(15, 5);
    up(30, 10);
    const b = layer(r.id).box;
    expect(b.width / b.height).toBeCloseTo(2, 1);
  });

  test('moving a layer alone inside a turned box moves it along the box', () => {
    const p = updateLayer(updateLayer(setBox(project(), 'text-2', { x: 30, y: 30, width: 40, height: 20 }), 'text-2', l => ({ ...l, inBox: 'box-1' })), 'box-1', l => ({ ...l, rotate: 90 }));
    mount(p, { selection: ['text-2'] });
    down(75, 25); // text-2's centre, as drawn
    move(75, 30);
    move(75, 35);
    up(75, 35);
    expect(layer('text-2').box).toMatchObject({ x: 40, y: 30 }); // screen down is the box's own +x
    expect(layer('box-1').box).toMatchObject({ x: 20, y: 20 });
  });
});

test('a turned layer’s slide path is drawn in the frame’s direction', () => {
  // box-1 (100×50) turned 90 and sliding in from 100 to the left: in its turned outline, that is 100 down.
  mount(updateLayer(project(), 'box-1', l => ({ ...l, rotate: 90, enter: 'slide', from: { x: -100, y: 0 } })), { selection: ['box-1'] });
  const dot = host.querySelector<HTMLElement>('[data-handle="from"]')!;
  expect([parseFloat(dot.style.left), parseFloat(dot.style.top)].map(v => Math.round(v))).toEqual([50, 125]);
});

describe('the turn cursor faces the way it turns', () => {
  const cursor = (el: Element) => (el as HTMLElement).style.getPropertyValue('--cuelay-turn');
  test('each corner and the knob have their own arrow, turned with the layer', () => {
    mount(updateLayer(project(), 'box-1', l => ({ ...l, rotate: 90 })), { selection: ['box-1'] });
    const at = (sel: string) => cursor(host.querySelector(`[data-handle="turn"]${sel}`)!);
    // The arrow is drawn for the top-left corner (0); the others step by 90, the knob (top middle) is 45. Plus the layer's 90.
    expect(at('[data-corner="nw"]')).toContain('rotate(90');
    expect(at('[data-corner="ne"]')).toContain('rotate(180');
    expect(at('[data-corner="se"]')).toContain('rotate(270');
    expect(at('[data-corner="sw"]')).toContain('rotate(0');
    expect(at('[data-knob]')).toContain('rotate(135');
  });
  test('while turning, the arrow turns with the layer', () => {
    mount(project(), { selection: ['box-1'] });
    const knob = host.querySelector<HTMLElement>('[data-handle="turn"][data-knob]')!;
    fire('pointerdown', 70, -10, {}, knob);
    move(100, 20);
    move(130, 45); // a quarter turn
    expect(frame().hasAttribute('data-turning')).toBe(true);
    expect(cursor(frame())).toContain('rotate(135'); // the knob's 45, plus 90
    up(130, 45);
    expect(frame().hasAttribute('data-turning')).toBe(false);
  });
});

describe('seen through the L on the canvas', () => {
  /** A squeezeback at 5 s, and text-2 over the whole frame, seen through its L. */
  const made = () => {
    const r = addSqueezeback(project(), 5);
    if ('error' in r) throw new Error(r.error);
    const { width, height } = r.project.creative.frame;
    const q = seeThroughL(setBox(r.project, 'text-2', { x: 0, y: 0, width, height }), 'text-2', r.id);
    if ('error' in q) throw new Error(q.error);
    const e = q.creative.events.find(x => x.id === r.id) as Extract<PlayerEvent, { type: 'shrink' }>;
    const v = videoFrac(e.corner, e.scale);
    return {
      p: q, shrunk: e.at + (e.transition ?? 0) + 0.1,
      inL: { x: v.x === 0 ? width - 5 : 5, y: v.y === 0 ? height - 5 : 5 },
      inVideo: { x: (v.x + v.w / 2) * width, y: (v.y + v.h / 2) * height },
    };
  };
  const at = (time: number) => { ui = { ...ui, time }; canvas.update(); };

  test('a press in the L selects it', () => {
    const m = made();
    mount(m.p);
    at(m.shrunk);
    click(m.inL.x, m.inL.y);
    expect(ui.selection).toEqual(['text-2']);
  });

  test('a press on the video area does not', () => {
    const m = made();
    mount(m.p);
    at(m.shrunk);
    click(m.inVideo.x, m.inVideo.y);
    expect(ui.selection).not.toContain('text-2');
  });

  test('a drag-select over the video area leaves it out', () => {
    const m = made();
    mount(m.p);
    at(m.shrunk);
    down(m.inVideo.x, m.inVideo.y);
    move(m.inVideo.x + 20, m.inVideo.y + 20);
    expect(ui.selection).not.toContain('text-2');
    up(m.inVideo.x + 20, m.inVideo.y + 20);
  });

  test('I3: selected outside the shrink, it shows whole and dimmed, and can be dragged by its body', () => {
    const m = made();
    mount(m.p, { selection: ['text-2'] });
    at(1);
    expect(host.querySelector<HTMLElement>('.cuelay-l')!.style.clipPath).toBe('none');
    const before = box('text-2').x;
    down(m.inL.x, m.inL.y);
    move(m.inL.x - 10, m.inL.y);
    up(m.inL.x - 10, m.inL.y);
    expect(box('text-2').x).toBe(before - 10);
  });

  test("outside the shrink it can't be pressed", () => {
    const m = made();
    mount(m.p);
    at(1);
    click(m.inL.x, m.inL.y);
    expect(ui.selection).not.toContain('text-2');
  });
});

test('I2: a layer bound to a squeezeback is not pressable while the video is still shrinking', () => {
  const r = addSqueezeback(project(), 5);
  if ('error' in r) throw new Error(r.error);
  mount(bindLayer(r.project, 'text-2', r.id));
  ui = { ...ui, time: 5.3 }; // inside the 1 s transition in
  canvas.update();
  const b = box('text-2');
  click(b.x + 2, b.y + 2);
  expect(ui.selection).not.toContain('text-2');
});
