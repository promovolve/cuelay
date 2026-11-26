// @vitest-environment happy-dom
import { mountTimeline } from './timeline';
import { addEvent, addLayer, addSqueezeback, bindLayer, setMemberScan, setReference, setTiming } from './actions';
import { Store } from './store';
import type { Ui } from './app';
import { emptyProject, type Project } from '../project/project';

let host: HTMLElement;
let store: Store<Project>;
let ui: Ui;
let timeline: ReturnType<typeof mountTimeline>;

/** box-1 at 5–10 s (below) and text-2 for the whole 30 s (above); pause-1 at 4–7 s and pause-2 at 10–13 s. */
function project(): Project {
  let p = addLayer(addLayer(emptyProject(), 'box').project, 'text').project;
  p = setTiming(p, 'box-1', { in: 5, out: 10 });
  for (const at of [4, 10]) {
    const r = addEvent(p, 'pause', at);
    if ('error' in r) throw new Error(r.error);
    p = r.project;
  }
  return p;
}
/** 720 px wide: 120 for the labels, and 600 for 30 s is 20 px a second. */
function mount(p = project(), over: Partial<Ui> = {}): void {
  host = document.body.appendChild(document.createElement('div'));
  Object.defineProperty(host, 'clientWidth', { value: 720 });
  store = new Store(p);
  ui = { selection: [], time: 0, frame: 'design', ...over };
  timeline = mountTimeline(host, { store, ui: () => ui, setUi: u => { ui = { ...ui, ...u }; timeline.update(); } });
  store.subscribe(() => timeline.update());
  // happy-dom lays nothing out: the track starts after the 120 px of labels.
  $('[data-ruler]').getBoundingClientRect = () => ({ left: 120 }) as DOMRect;
}
afterEach(() => { timeline.destroy(); host.remove(); });

const $ = (sel: string) => host.querySelector<HTMLElement>(sel)!;
/** The clientX of a time. */
const X = (t: number) => 120 + t * 20;
const fire = (type: string, target: Element, x: number, o: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 5, bubbles: true, cancelable: true, pointerId: 1, button: 0, ...o }));
const down = (sel: string, x: number, o: PointerEventInit = {}) => fire('pointerdown', $(sel), x, o);
const move = (x: number) => fire('pointermove', $('.timeline'), x);
const up = (x = 0) => fire('pointerup', $('.timeline'), x);
const click = (sel: string, o: PointerEventInit = {}) => { down(sel, 300, o); up(300); };
const timing = (id: string) => store.state.creative.layers.find(l => l.id === id)!.timing;
const at = (id: string) => (store.state.creative.events.find(e => e.id === id) as { at: number }).at;
const bar = (id: string) => `[data-bar="${id}"]`;
const ev = (id: string) => `[data-event="${id}"]`;
const place = (sel: string) => [$(sel).style.left, $(sel).style.width];

test("a member scan and its reply layers follow its QR code on the timeline", () => {
  const r = setMemberScan(addLayer(project(), 'qr').project, 'qr-3', true);
  if ('error' in r) throw new Error(r.error);
  mount(bindLayer(setTiming(r.project, 'qr-3', { in: 10, out: 20 }), 'text-2', r.id));
  expect($(ev(r.id)).textContent!.trim()).toBe('On scan · 5 s');
  expect(place(ev(r.id))).toEqual(['200px', '300px']); // 10–25 s: the QR code's 10–20 s, and 5 s for a late scan's reply
  expect(place(bar('text-2'))).toEqual(['200px', '300px']);
  expect($(ev(r.id)).querySelectorAll('[data-edge]')).toHaveLength(0);
  expect($(bar('text-2')).querySelectorAll('[data-edge]')).toHaveLength(0);
});

test("a shrink's panels are one row, named for the shrink; pressing it selects them all", () => {
  const made = addSqueezeback(project(), 15);
  if ('error' in made) throw new Error(made.error);
  mount(made.project);
  const rows = [...host.querySelectorAll<HTMLElement>('[data-row]')].filter(r => r.dataset.row !== 'player');
  expect(rows.map(r => r.querySelector('.tl-label')!.getAttribute('title'))).toEqual(['Shrink 3 panels', 'Text 2', 'Box 1']);
  const panel = rows[0].dataset.row!;
  click(bar(panel));
  expect([...ui.selection].sort()).toEqual([...made.layers].sort());
  click(bar(panel), { shiftKey: true }); // and Shift takes them all off again
  expect(ui.selection).toEqual([]);
});

test('rows: player track first, then layers top first', () => {
  const r = addEvent(project(), 'extend', 0);
  if ('error' in r) throw new Error(r.error);
  mount(r.project, { time: 2 });
  expect([...host.querySelectorAll<HTMLElement>('[data-ruler], [data-row]')].map(e => e.dataset.row ?? 'ruler')).toEqual(['ruler', 'player', 'text-2', 'box-1']);
  expect(place(bar('box-1'))).toEqual(['100px', '100px']);
  expect(place(bar('text-2'))).toEqual(['0px', '600px']);
  expect($(bar('box-1')).querySelectorAll('[data-edge="in"], [data-edge="out"]')).toHaveLength(2);
  expect($('[data-row="player"]').contains($(ev('pause-1')))).toBe(true);
  expect(place(ev('pause-1'))).toEqual(['80px', '60px']);
  expect($(ev('extend-3')).textContent!.trim()).toBe('+5 s');
  expect($(ev('extend-3')).style.right).toBe('0px');
  expect($('[data-playhead]').style.left).toBe('160px');
  const ticks = [...$('[data-ruler]').children] as HTMLElement[];
  expect(ticks).toHaveLength(31);
  expect(ticks.map(t => t.textContent!.trim()).filter(Boolean)).toEqual(['0', '5', '10', '15', '20', '25', '30']);
  expect(ticks[7].style.left).toBe('140px');
  expect($('[data-row="box-1"]').textContent).toContain('Box 1');
});

test("the Player row's name is a menu that adds an event at the playhead", () => {
  const added: string[] = [];
  mount();
  timeline.destroy();
  host.remove();
  host = document.body.appendChild(document.createElement('div'));
  timeline = mountTimeline(host, { store, ui: () => ui, setUi: u => { ui = { ...ui, ...u }; }, addEvent: type => { added.push(type); } });
  const add = host.querySelector<HTMLButtonElement>('[data-row="player"] .tl-label button[data-menu="add-event"]')!;
  expect([add.textContent!.trim(), add.title]).toEqual(['＋ Player event', 'Add a Player event at the playhead']);
  const items = [...host.querySelectorAll<HTMLButtonElement>(`#${add.getAttribute('popovertarget')} [data-add-event]`)];
  expect(items.every(b => b.querySelector('small')!.textContent)).toBe(true); // each says what it asks of the player
  expect(items.map(b => [b.dataset.addEvent, b.querySelector('span')!.textContent])).toEqual([
    ['shrink', 'Shrink'], ['pause', 'Pause'], ['mute', 'Mute'], ['fullscreen', 'Fullscreen'], ['extend', 'Extend'],
    ['squeezeback', 'Squeezeback: shrink + bands'],
  ]);
  items[2].click();
  expect(added).toEqual(['mute']);
});

test('the ruler is the playhead slider: arrow keys a tenth, Shift a second, Home and End; it reads the time', () => {
  mount(project(), { time: 2 });
  const ruler = $('[data-ruler]');
  const key = (key: string, shiftKey = false) => ruler.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
  expect([ruler.getAttribute('role'), ruler.tabIndex, ruler.getAttribute('aria-label')]).toEqual(['slider', 0, 'Playhead']);
  expect([ruler.getAttribute('aria-valuemin'), ruler.getAttribute('aria-valuemax'), ruler.getAttribute('aria-valuenow')]).toEqual(['0', '30', '2']);
  expect(ruler.getAttribute('aria-valuetext')).toBe('2.0 of 30.0 s');
  expect($('.tl-time').textContent).toBe('2.0 / 30.0 s'); // in the ruler's label cell
  key('ArrowRight');
  expect(ui.time).toBe(2.1);
  key('ArrowLeft', true);
  expect(ui.time).toBe(1.1);
  key('ArrowLeft', true);
  expect(ui.time).toBe(0.1);
  key('ArrowLeft', true);
  expect(ui.time).toBe(0); // not past the start
  key('End');
  expect(ui.time).toBe(30);
  key('ArrowRight');
  expect(ui.time).toBe(30);
  key('Home');
  expect(ui.time).toBe(0);
  expect(store.canUndo).toBe(false);
});

test('click the ruler moves the playhead; drag scrubs; not an undo step', () => {
  mount();
  down('[data-ruler]', X(10));
  expect(ui.time).toBe(10);
  move(X(15.3));
  expect(ui.time).toBe(15.3);
  move(5000);
  expect(ui.time).toBe(30);
  move(-50);
  expect(ui.time).toBe(0);
  up();
  move(X(3));
  expect(ui.time).toBe(0);
  expect($('[data-playhead]').style.left).toBe('120px');
  expect(store.canUndo).toBe(false);
});

test('drag a bar moves in and out together, one undo step, 0.1 s steps', () => {
  mount(project(), { selection: ['text-2'] });
  down(bar('box-1'), X(6));
  move(X(6) + 2); // under 3 px: still a click
  expect(store.canUndo).toBe(false);
  move(X(6) + 42); // 2.1 s
  expect(timing('box-1')).toEqual({ in: 7.1, out: 12.1 });
  move(X(6) + 43); // 2.15 s
  expect(timing('box-1')).toEqual({ in: 7.2, out: 12.2 });
  move(5000);
  expect(timing('box-1')).toEqual({ in: 25, out: 30 });
  move(-5000);
  expect(timing('box-1')).toEqual({ in: 0, out: 5 });
  move(X(6) + 20);
  up();
  expect(timing('box-1')).toEqual({ in: 6, out: 11 });
  expect(place(bar('box-1'))).toEqual(['120px', '100px']);
  expect(ui.selection).toEqual(['text-2']); // a drag is not a click
  store.undo();
  expect(timing('box-1')).toEqual({ in: 5, out: 10 });
  expect(store.canUndo).toBe(false);
});

test('drag an edge changes in or out; never past the other edge or the video', () => {
  mount();
  const drag = (edge: 'in' | 'out', from: number, to: number) => {
    down(`${bar('box-1')} [data-edge="${edge}"]`, X(from));
    move(to);
    up();
    return timing('box-1');
  };
  expect(drag('out', 10, X(12.5))).toEqual({ in: 5, out: 12.5 });
  expect(drag('out', 12.5, X(2))).toEqual({ in: 5, out: 5.1 });
  expect(drag('out', 5.1, 5000)).toEqual({ in: 5, out: 30 });
  expect(drag('in', 5, X(8))).toEqual({ in: 8, out: 30 });
  expect(drag('in', 8, 5000)).toEqual({ in: 29.9, out: 30 });
  expect(drag('in', 29.9, -5000)).toEqual({ in: 0, out: 30 });
  for (let i = 0; i < 6; i++) store.undo();
  expect(timing('box-1')).toEqual({ in: 5, out: 10 });
  expect(store.canUndo).toBe(false);
});

test('an edge snaps to the playhead within 6 px', () => {
  mount(project(), { time: 7 });
  down(`${bar('box-1')} [data-edge="in"]`, X(5));
  move(X(6.6)); // 8 px short of the playhead
  expect(timing('box-1')).toEqual({ in: 6.6, out: 10 });
  move(X(6.8)); // 4 px
  expect(timing('box-1')).toEqual({ in: 7, out: 10 });
  move(X(7.3)); // 6 px past
  expect(timing('box-1')).toEqual({ in: 7, out: 10 });
  up();
  down(bar('box-1'), X(8)); // the body: its out edge reaches the playhead
  ui = { ...ui, time: 13.2 };
  move(X(8) + 62); // 3.1 s: out at 13.1
  expect(timing('box-1')).toEqual({ in: 10.2, out: 13.2 });
  up();
});

test('drag an event; an overlap stops it at the last valid place', () => {
  mount();
  down(ev('pause-2'), X(11));
  move(X(11) - 70); // 6.5–9.5 overlaps pause-1 (4–7)
  expect(at('pause-2')).toBe(10);
  expect(store.canUndo).toBe(false);
  move(X(11) - 40);
  expect(at('pause-2')).toBe(8);
  move(X(11) - 80);
  expect(at('pause-2')).toBe(8);
  move(X(11) - 60);
  expect(at('pause-2')).toBe(7);
  move(5000); // past the end of the video
  expect(at('pause-2')).toBe(7);
  up();
  expect(place(ev('pause-2'))).toEqual(['140px', '60px']);
  store.undo();
  expect(at('pause-2')).toBe(10);
  expect(store.canUndo).toBe(false);
});

/** An event's [start, length]. */
const span = (id: string) => { const e = store.state.creative.events.find(x => x.id === id) as { at: number; duration: number }; return [e.at, e.duration]; };

test('drag an event edge changes its start or its length, one undo step each', () => {
  mount();
  const drag = (id: string, edge: 'in' | 'out', from: number, to: number) => {
    down(`${ev(id)} [data-edge="${edge}"]`, X(from));
    move(to);
    up();
    return span(id);
  };
  expect(drag('pause-1', 'out', 7, X(9))).toEqual([4, 5]);
  expect(drag('pause-1', 'out', 9, X(2))).toEqual([4, 0.1]); // never before its start
  expect(drag('pause-2', 'in', 10, X(12))).toEqual([12, 1]); // its end stays
  expect(drag('pause-2', 'in', 12, 5000)).toEqual([12.9, 0.1]);
  expect(drag('pause-2', 'in', 12.9, X(5))).toEqual([5, 8]);
  expect(ui.selection).toEqual([]);
  for (let i = 0; i < 5; i++) store.undo();
  expect([span('pause-1'), span('pause-2')]).toEqual([[4, 3], [10, 3]]);
  expect(store.canUndo).toBe(false);
});

test('events that overlap in time stack in lanes, and the Player row grows to hold them', () => {
  const r = addEvent(project(), 'mute', 5); // over pause-1 (4–7 s), not pause-2 (10–13 s)
  if ('error' in r) throw new Error(r.error);
  mount(r.project);
  const lane = (id: string) => $(ev(id)).style.getPropertyValue('--lane');
  expect([lane('pause-1'), lane(r.id), lane('pause-2')]).toEqual(['0', '1', '0']);
  expect($('[data-row="player"]').style.getPropertyValue('--lanes')).toBe('2');
  timeline.destroy();
  host.remove();
  mount(); // apart: one lane
  expect($('[data-row="player"]').style.getPropertyValue('--lanes')).toBe('1');
});

test('an extend has no edges; the other events have both', () => {
  const r = addEvent(project(), 'extend', 0);
  if ('error' in r) throw new Error(r.error);
  mount(r.project);
  expect($(ev(r.id)).querySelector('[data-edge]')).toBeNull();
  expect([...$(ev('pause-1')).querySelectorAll('[data-edge]')].map(i => (i as HTMLElement).dataset.edge)).toEqual(['in', 'out']);
  expect($(ev('pause-1')).textContent!.trim()).toBe('Pause 1');
});

test('an event edge snaps to the playhead within 6 px', () => {
  mount(project(), { time: 20 });
  down(`${ev('pause-2')} [data-edge="out"]`, X(13));
  move(X(20) - 4);
  up();
  expect(span('pause-2')).toEqual([10, 10]);
});

test('a refused drag says why on the event, and the event stays at the last valid place', () => {
  mount();
  const refusal = () => host.querySelector('.tl-refusal')?.textContent;
  down(ev('pause-2'), X(11));
  move(X(11) - 70); // 6.5–9.5 overlaps pause-1 (4–7)
  expect(at('pause-2')).toBe(10);
  expect(refusal()).toBe('Overlaps Pause 1 (4.0–7.0 s)');
  expect($(ev('pause-2')).hasAttribute('data-refused')).toBe(true);
  expect(ui.error).toBeUndefined(); // not a banner over the whole editor
  up();
  expect(refusal()).toBe('Overlaps Pause 1 (4.0–7.0 s)'); // still there to be read
  move(X(11) - 70);
  down(ev('pause-1'), X(5)); // the next press clears it
  expect(refusal()).toBeUndefined();
  up();
  down(`${ev('pause-2')} [data-edge="out"]`, X(13));
  move(5000);
  up();
  expect(span('pause-2')).toEqual([10, 20]); // as far as the video goes
  down(`${ev('pause-1')} [data-edge="out"]`, X(7));
  move(X(11));
  expect(span('pause-1')).toEqual([4, 3]);
  expect(refusal()).toBe('Overlaps Pause 2 (10.0–30.0 s)');
  up();
});

test('an event start snaps to the playhead within 6 px', () => {
  mount(project(), { time: 20 });
  down(ev('pause-2'), X(11));
  move(X(11) + 196); // 19.8
  expect(at('pause-2')).toBe(20);
  up();
});

test('click selects a layer or an event; shift toggles; empty clears', () => {
  mount();
  click(bar('box-1'));
  expect(ui.selection).toEqual(['box-1']);
  expect($(bar('box-1')).classList.contains('selected')).toBe(true);
  click(bar('text-2'), { shiftKey: true });
  expect(ui.selection).toEqual(['box-1', 'text-2']);
  click(bar('box-1'), { shiftKey: true });
  expect(ui.selection).toEqual(['text-2']);
  click(ev('pause-1'));
  expect([ui.selection, ui.event]).toEqual([[], 'pause-1']);
  expect($(ev('pause-1')).classList.contains('selected')).toBe(true);
  click(bar('box-1'));
  expect([ui.selection, ui.event]).toEqual([['box-1'], undefined]);
  click('[data-row="player"]');
  expect([ui.selection, ui.event]).toEqual([[], undefined]);
  $(ev('pause-2')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(ui.event).toBe('pause-2');
  click('[data-row="box-1"]');
  expect(ui.event).toBeUndefined();
  expect(store.canUndo).toBe(false);
});

test('a layer bound to an event shows under the event, without handles', () => {
  mount(bindLayer(project(), 'box-1', 'pause-1'));
  expect(place(bar('box-1'))).toEqual(['80px', '60px']);
  expect($(bar('box-1')).hasAttribute('data-bound')).toBe(true);
  expect($(bar('box-1')).querySelector('[data-edge]')).toBeNull();
  expect($(bar('text-2')).hasAttribute('data-bound')).toBe(false);
  down(bar('box-1'), X(5));
  move(X(9));
  up();
  expect(store.canUndo).toBe(false);
  expect(timing('box-1')).toEqual({ event: 'pause-1' });
  click(bar('box-1'));
  expect(ui.selection).toEqual(['box-1']);
});

test('an event past the end of the video is flagged', () => {
  mount(setReference(project(), { name: 'v', width: 640, height: 360, duration: 8 }));
  expect($(ev('pause-1')).hasAttribute('data-beyond')).toBe(false);
  expect($(ev('pause-2')).hasAttribute('data-beyond')).toBe(true);
  expect($(ev('pause-2')).title).toBe('Pause 2: past the end of the video');
});

test('what lies past the end of a shorter video is still drawn on the track', () => {
  const bound = bindLayer(project(), 'box-1', 'pause-2');
  mount(setReference(bound, { name: 'v', width: 640, height: 360, duration: 8 })); // 75 px a second, 600 px of track
  for (const sel of [ev('pause-2'), bar('box-1')]) {
    const [left, width] = place(sel).map(parseFloat);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(width).toBeGreaterThanOrEqual(6);
    expect(left + width).toBeLessThanOrEqual(600);
    expect($(sel).hasAttribute('data-beyond')).toBe(true);
  }
  click(ev('pause-2'));
  expect(ui.event).toBe('pause-2');
  expect(place(ev('pause-1'))).toEqual(['300px', '225px']); // inside the video: unchanged
});

test("the end of an event that starts after a shorter video's end can't be pulled into it", () => {
  mount(setReference(project(), { name: 'v', width: 640, height: 360, duration: 8 })); // pause-2 is 10–13
  down(`${ev('pause-2')} [data-edge="out"]`, 600);
  move(560);
  up();
  expect(span('pause-2')).toEqual([10, 3]);
  expect(host.querySelector('.tl-refusal')?.textContent).toBe('Ends after the video (8 s)');
});

test('pointercancel ends the gesture', () => {
  mount();
  down(bar('box-1'), X(6));
  move(X(7));
  expect(timing('box-1')).toEqual({ in: 6, out: 11 });
  fire('pointercancel', $('.timeline'), X(7));
  move(X(9));
  expect(timing('box-1')).toEqual({ in: 6, out: 11 });
  down('[data-ruler]', X(3));
  fire('lostpointercapture', $('.timeline'), X(3));
  move(X(9));
  expect(ui.time).toBe(3);
});

test('a track with no width yet is 600 px; destroy empties the host', () => {
  host = document.body.appendChild(document.createElement('div'));
  store = new Store(project());
  ui = { selection: [], time: 0, frame: 'design' };
  timeline = mountTimeline(host, { store, ui: () => ui, setUi: () => {} });
  expect(place(bar('box-1'))).toEqual(['100px', '100px']);
  timeline.destroy();
  expect(host.childElementCount).toBe(0);
});

test('a squeezeback is landscape only: it says so, and greys out in the portrait view', () => {
  const made = addSqueezeback(project(), 15);
  if ('error' in made) throw new Error(made.error);
  const badge = (sel: string) => $(sel).querySelector<HTMLElement>('.shape-badge')?.getAttribute('title');
  const panels = `[data-row="${made.layers[2]}"]`;
  mount(made.project);
  expect([badge(`${panels} .tl-label`), badge(ev(made.id))]).toEqual(['Landscape only', 'Landscape only']);
  expect(badge('[data-row="text-2"] .tl-label')).toBeUndefined();
  expect(host.querySelectorAll('[data-other-shape]')).toHaveLength(0);
  timeline.destroy(); host.remove();
  mount(made.project, { frame: 'vertical' });
  expect([$(panels).hasAttribute('data-other-shape'), $(ev(made.id)).hasAttribute('data-other-shape'), $('[data-row="text-2"]').hasAttribute('data-other-shape')]).toEqual([true, true, false]);
});
