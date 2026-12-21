// @vitest-environment happy-dom
import { html, render } from 'lit-html';
import { layersPanel, type PanelEvents } from './layers-panel';
import { properties } from './properties';
import '../qr/main'; // the encoder the editor installs in app.ts, for the QR panel
import { qrFor } from '../qr/draw';
import { plainSnapshot } from '../vast/fixtures';
import { addEvent, addLayer, addSqueezeback, addTag, eventName, bindLayer, placeInBand, putInBox, setMemberScan, setBox, setOrientation, setPlacement, setReference, updateLayer, seeThroughL } from './actions';
import { mountApp } from './app';
import { Store } from './store';
import type { Ui } from './app';
import { parseCreative, type Layer, type PlayerEvent, type TextStyle } from '../creative/creative';
import { CURATED } from '../fonts/catalogue';
import { emptyProject, serializeProject, type Project } from '../project/project';

const EVIL = '<img src=x onerror=alert(1)>';
// A 1×1 transparent PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

let root: HTMLElement;
let store: Store<Project>;
let ui: Ui;
let replaced: string[];
let refused: string[];

/** text-1, box-2, image-3 (bottom to top). */
function three(): Project {
  let p = addLayer(emptyProject(), 'text').project;
  p = addLayer(p, 'box').project;
  return addLayer(p, 'image', { src: 'assets/aaaaaaaa.png', width: 100, height: 50 }).project;
}
let show: (u: Partial<Ui>) => void;
let shapes: Record<string, number> = {};
function mount(p = three(), selection: string[] = [], event?: string): void {
  root = document.body.appendChild(document.createElement('div'));
  store = new Store(p);
  ui = { selection, time: 0, frame: 'design', event };
  replaced = [];
  show = u => { ui = { ...ui, ...u }; draw(); };
  const on: PanelEvents = {
    scans: true, // the member scan's panel is under test here; without it, app.test.ts
    select: ids => { ui = { ...ui, selection: ids }; draw(); },
    commit: f => store.commit(f),
    amend: f => store.replace(f),
    replaceImage: id => { replaced.push(id); },
    shapeOf: src => shapes[src],
    refuse: message => { refused.push(message); },
    showThanks: on => show({ thanks: on }),
  };
  refused = [];
  const draw = () => render(html`
    <div class="layers">${layersPanel(store.state, ui, on)}</div>
    <div class="properties">${properties(store.state, ui, on)}</div>`, root);
  store.subscribe(draw);
  draw();
}
afterEach(() => { root.remove(); });

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const rows = () => [...root.querySelectorAll<HTMLElement>('.layers [data-layer]')];
const row = (id: string) => $(`.layers [data-layer="${id}"]`);
const nameOf = (id: string) => row(id).querySelector<HTMLInputElement>('.row-name')!;
const act = (id: string, action: string) => row(id).querySelector<HTMLElement>(`[data-action="${action}"]`)!.click();
const field = <T extends HTMLElement = HTMLInputElement>(name: string) => $<T>(`.properties [data-field="${name}"]`);
const errorOf = (name: string) => field(name).closest<HTMLElement>('label')!.dataset.error;
function change(name: string, value: string | boolean): void {
  const el = field(name);
  if (typeof value === 'boolean') el.checked = value; else el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
const layer = (id: string): Layer => store.state.creative.layers.find(l => l.id === id)!;
const ids = () => store.state.creative.layers.map(l => l.id);

test('panel lists top layer first and selects', () => {
  mount();
  expect(rows().map(r => r.dataset.layer)).toEqual(['image-3', 'box-2', 'text-1']);
  expect(rows().map(r => r.querySelector<HTMLInputElement>('.row-name')!.value)).toEqual(['Image 1', 'Box 1', 'Text 1']); // numbered within each kind
  row('box-2').click();
  expect(ui.selection).toEqual(['box-2']);
  expect(row('box-2').getAttribute('aria-selected')).toBe('true');
  expect(row('text-1').getAttribute('aria-selected')).toBe('false');
  row('text-1').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  expect(ui.selection).toEqual(['box-2', 'text-1']);
  row('box-2').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  expect(ui.selection).toEqual(['text-1']);
  row('image-3').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(ui.selection).toEqual(['image-3']);
  expect(store.version).toBe(0);
});

test('arrow keys go through the rows, selecting each; Enter on the selected row renames it', () => {
  mount();
  const press = (id: string, key: string) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    row(id).dispatchEvent(e);
    return e;
  };
  row('image-3').click();
  const down = press('image-3', 'ArrowDown');
  expect(down.defaultPrevented).toBe(true); // not a nudge, not a scroll
  expect(ui.selection).toEqual(['box-2']);
  expect(document.activeElement).toBe(row('box-2'));
  press('box-2', 'ArrowDown');
  expect(ui.selection).toEqual(['text-1']);
  press('text-1', 'ArrowDown'); // the last row: stays
  expect(ui.selection).toEqual(['text-1']);
  press('text-1', 'ArrowUp');
  expect(ui.selection).toEqual(['box-2']);
  expect(nameOf('box-2').readOnly).toBe(true);
  press('box-2', 'Enter');
  expect(nameOf('box-2').readOnly).toBe(false);
  expect(document.activeElement).toBe(nameOf('box-2'));
  expect(store.version).toBe(0);
});

test("each row hides and locks its layer, one undo step each, and says when it is", () => {
  mount();
  const btn = (id: string, action: string) => row(id).querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
  expect([btn('box-2', 'hide').getAttribute('aria-pressed'), btn('box-2', 'hide').getAttribute('aria-label')]).toEqual(['false', 'Hide Box 1']);
  btn('box-2', 'hide').click();
  expect(store.state.hidden).toEqual(['box-2']);
  expect(store.version).toBe(1);
  expect(row('box-2').hasAttribute('data-hidden')).toBe(true);
  expect([btn('box-2', 'hide').getAttribute('aria-pressed'), btn('box-2', 'hide').getAttribute('aria-label')]).toEqual(['true', 'Show Box 1']);
  expect(btn('box-2', 'hide').title).toBe('Hidden: not in the ad. Show');
  expect(ui.selection).toEqual([]); // a press on the button is not a press on the row
  expect(row('text-1').querySelector('[data-action="lock"]')).toBeNull(); // nothing offers a lock
  btn('box-2', 'hide').click();
  expect('hidden' in store.state).toBe(false);
  expect(store.version).toBe(2);
  store.commit(q => ({ ...q, locked: ['text-1'] })); // a lock a file came with can be undone
  expect(row('text-1').hasAttribute('data-locked')).toBe(true);
  expect(btn('text-1', 'lock').getAttribute('aria-label')).toBe('Unlock Text 1');
  btn('text-1', 'lock').click();
  expect('locked' in store.state).toBe(false);
});

test('a properties section folds by its heading, and stays as left for the next layer', () => {
  mount(three(), ['box-2']);
  const sec = (title: string) => [...root.querySelectorAll<HTMLDetailsElement>('.properties details.props')].find(d => d.querySelector('summary')!.textContent!.trim() === title)!;
  // the main ones open, the less used ones folded: a box's own style is open on a box only
  expect([sec('Position').open, sec('Timing').open, sec('Box').open, sec('At other player sizes').open]).toEqual([true, true, true, false]);
  expect(sec('Enter and exit').open).toBe(false); // the animations: less used, folded
  sec('Position').querySelector('summary')!.click();
  sec('At other player sizes').querySelector('summary')!.click();
  expect([sec('Position').open, sec('At other player sizes').open]).toEqual([false, true]);
  show({ selection: ['image-3'] });
  expect([sec('Position').open, sec('At other player sizes').open, sec('Box').open]).toEqual([false, true, false]);
  sec('Position').querySelector('summary')!.click();
  sec('At other player sizes').querySelector('summary')!.click();
  expect([sec('Position').open, sec('At other player sizes').open]).toEqual([true, false]);
  expect(store.version).toBe(0);
});

test("a question card opens on what it asks: its look is folded", () => {
  mount(addLayer(three(), 'card').project, ['card-4']);
  const open = [...root.querySelectorAll<HTMLDetailsElement>('.properties details.props')].map(d => `${d.querySelector('summary')!.textContent!.trim()}${d.open ? '' : ' (folded)'}`);
  expect(open).toEqual(expect.arrayContaining(['Question', 'Choices', 'After an answer', 'Look (folded)', 'Enter and exit (folded)']));
  expect(root.querySelector('details.props:not([open]) [data-field="choice-fill"]')).not.toBeNull();
  expect(open.slice(0, 3).map(x => x.replace(' (folded)', ''))).toEqual(['Question', 'Choices', 'After an answer']); // what it asks first
  expect(open.slice(-2)).toEqual(['Ad settings (folded)', 'Text variables (folded)']); // the ad's own, last; its variables inside
});

test('an empty project says so', () => {
  mount(emptyProject());
  expect(rows().length).toBe(0);
  expect($('.layers').textContent).toMatch(/No layers/);
  expect($('.properties h2').textContent).toBe('Ad settings');
});

test('rename commits once on change, Escape cancels', () => {
  mount();
  const input = nameOf('box-2');
  expect(input.readOnly).toBe(true);
  row('box-2').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  expect(input.readOnly).toBe(false);
  input.value = 'CT';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.value = 'CTA';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  expect(store.version).toBe(0); // typing is not a commit
  input.dispatchEvent(new Event('change', { bubbles: true }));
  expect(layer('box-2').name).toBe('CTA');
  expect(store.version).toBe(1);
  expect(nameOf('box-2').readOnly).toBe(true);
  expect(nameOf('box-2').value).toBe('CTA');

  row('box-2').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  nameOf('box-2').value = 'zzz';
  nameOf('box-2').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(nameOf('box-2').value).toBe('CTA');
  expect(nameOf('box-2').readOnly).toBe(true);
  expect(store.version).toBe(1);

  row('box-2').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  nameOf('box-2').value = '   ';
  nameOf('box-2').dispatchEvent(new Event('change', { bubbles: true }));
  expect(layer('box-2').name).toBe('CTA'); // a layer keeps a name
  expect(nameOf('box-2').value).toBe('CTA');
  expect(store.version).toBe(1);
});

test('Alt+Up/Down move a row, and it keeps the focus; no duplicate or delete on the row', () => {
  mount(three(), ['text-1']);
  expect(row('text-1').querySelector('[data-action="up"], [data-action="down"]')).toBeNull(); // dragged, or by keys: room for the name
  expect(row('text-1').getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown');
  const alt = (id: string, key: string) => row(id).dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }));
  row('text-1').focus();
  expect(alt('text-1', 'ArrowUp')).toBe(false);
  expect(ids()).toEqual(['box-2', 'text-1', 'image-3']);
  expect(document.activeElement).toBe(row('text-1'));
  alt('image-3', 'ArrowDown');
  expect(ids()).toEqual(['box-2', 'image-3', 'text-1']);
  alt('box-2', 'ArrowDown'); // already at the bottom
  expect(store.version).toBe(2);
  expect(ui.selection).toEqual(['text-1']); // moving a row does not select it
  expect(row('text-1').querySelector('[data-action="duplicate"], [data-action="delete"]')).toBeNull(); // the name keeps its room: ⌘D, Delete, the panel's 削除
  for (const b of row('text-1').querySelectorAll('button')) expect(b.getAttribute('aria-label') || b.textContent!.trim()).toBeTruthy();
});

test('several selected layers are counted, not edited, and nothing else', () => {
  mount(three(), ['text-1', 'box-2']);
  expect($('.properties').textContent!.trim()).toBe('2 layers selected');
  expect(root.querySelector('.properties [data-field], .properties button')).toBeNull();
});

test("a shrink's panels show the shrink and one colour for them all", () => {
  const p = three();
  p.creative.events.push({ id: 'shrink-1', type: 'shrink', at: 0, duration: 5, scale: 0.6, corner: 'top-left', fallback: 'skip', layout: 'corner' });
  p.creative.layers = p.creative.layers.map(l => (l.id === 'box-2' ? { ...l, band: 'vertical' as const, timing: { event: 'shrink-1' } }
    : l.id === 'image-3' ? { ...l, band: 'horizontal' as const, timing: { event: 'shrink-1' }, style: { fill: '#475569' } } : l));
  const title = () => $('.properties .props-title').textContent!.trim();
  mount(p, ['box-2', 'image-3']);
  expect(title()).toBe('Squeezeback 1'); // its bands are the squeezeback: the same panel
  expect(field('scale').value).toBe('60'); // the shrink's own fields
  const colours = [...root.querySelectorAll<HTMLInputElement>('.properties input[type=color]')];
  expect(colours.map(c => [c.closest('label')!.textContent!.trim(), c.dataset.field, c.value])).toEqual([
    ['Colour', 'panels-fill', hex(p.creative.layers.find(l => l.id === 'box-2')!.style.fill)],
  ]);
  change('panels-fill', '#ff0000');
  expect(['box-2', 'image-3'].map(id => layer(id).style.fill)).toEqual(['#ff0000', '#ff0000']); // every panel
  expect(store.version).toBe(1); // one undo step
});
const hex = (c?: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#000000');

test('X change commits one step', () => {
  mount(three(), ['box-2']);
  expect([field('x').value, field('y').value, field('width').value, field('height').value]).toEqual(['220', '120', '200', '120']);
  const x = field('x');
  x.value = '33.6';
  x.dispatchEvent(new Event('input', { bubbles: true }));
  expect(store.version).toBe(0); // never on input
  x.dispatchEvent(new Event('change', { bubbles: true }));
  expect(layer('box-2').box.x).toBe(34);
  expect(store.version).toBe(1);
  expect(field('x').value).toBe('34');
  store.undo();
  expect(layer('box-2').box.x).toBe(220);
  expect(field('x').value).toBe('220');

  change('x', 'abc');
  expect(store.canRedo).toBe(true); // nothing committed
  expect(field('x').value).toBe('220');
  expect(errorOf('x')).toMatch(/number/);
  change('width', '3');
  expect(layer('box-2').box.width).toBe(8);
  change('y', '-15');
  change('height', '50');
  expect(layer('box-2').box).toMatchObject({ x: 220, y: -15, width: 8, height: 50 });
  expect(errorOf('x')).toMatch(/number/); // each field keeps its own message until it is edited again
  change('x', '1');
  expect(errorOf('x')).toBeUndefined();
});

test('constraints and presets', () => {
  mount(three(), ['box-2']);
  expect([...field<HTMLSelectElement>('h').options].map(o => o.value)).toEqual(['start', 'end', 'both', 'center', 'scale']);
  change('h', 'end');
  change('v', 'scale');
  change('enter', 'slide');
  change('exit', 'none');
  expect(layer('box-2')).toMatchObject({ box: { h: 'end', v: 'scale' }, enter: 'slide', exit: 'none' });
  expect(field<HTMLSelectElement>('h').value).toBe('end');
  expect(store.version).toBe(4);
  store.undo(); store.undo(); store.undo();
  expect(field<HTMLSelectElement>('h').value).toBe('end');
  store.undo();
  expect(field<HTMLSelectElement>('h').value).toBe('start'); // a select follows undo
});

test('in/out validation keeps the old value on in ≥ out', () => {
  mount(three(), ['box-2']);
  expect([field('in').value, field('out').value, field('in').step]).toEqual(['0', '30', '0.1']);
  change('in', '30');
  expect(layer('box-2').timing).toEqual({ in: 0, out: 30 });
  expect(field('in').value).toBe('0');
  expect(errorOf('in')).toMatch(/before/);
  change('in', '40');
  change('in', '-1');
  change('out', '31'); // past the end of the video
  expect(errorOf('out')).toMatch(/30/);
  change('out', '0');
  expect(layer('box-2').timing).toEqual({ in: 0, out: 30 });
  expect(store.version).toBe(0);
  change('in', '2.5');
  change('out', '12');
  expect(layer('box-2').timing).toEqual({ in: 2.5, out: 12 });
  expect(errorOf('in')).toBeUndefined();
  change('out', '2.5');
  expect(layer('box-2').timing).toEqual({ in: 2.5, out: 12 });
  expect(store.version).toBe(2);
});

test('a layer shown by a Player event has no in/out fields', () => {
  const p = three();
  const events = [{ id: 'p1', type: 'pause' as const, at: 5, duration: 2, fallback: 'skip' as const }];
  mount(updateLayer({ ...p, creative: { ...p.creative, events } }, 'box-2', l => ({ ...l, timing: { event: 'p1' } })), ['box-2']);
  expect(root.querySelector('.properties [data-field="in"]')).toBeNull();
  expect(field<HTMLSelectElement>('timing').value).toBe('p1');
});

test('box style', () => {
  mount(three(), ['box-2']);
  expect(field('fill-on').checked).toBe(true);
  expect(field('fill').value).toBe('#2563eb');
  change('fill', '#ff0000');
  change('radius', '12');
  change('border-width', '2');
  change('border-color', '#00ff00');
  change('opacity', '50');
  expect(layer('box-2').style).toEqual({ fill: '#ff0000', radius: 12, borderWidth: 2, borderColor: '#00ff00', opacity: 0.5 });
  change('opacity', '150');
  change('radius', '-1');
  expect(layer('box-2').style).toMatchObject({ radius: 12, opacity: 0.5 });
  change('fill-on', false);
  expect(layer('box-2').style.fill).toBeUndefined();
  expect('fill' in layer('box-2').style).toBe(false);
  change('fill-on', true);
  expect(layer('box-2').style.fill).toMatch(/^#[0-9a-f]{6}$/);
  change('pill', true);
  expect(layer('box-2').style.radius).toBe('pill');
  expect(has('radius')).toBe(false); // a pill has no radius to type
  change('pill', false);
  expect(layer('box-2').style.radius).toBe(0);
  expect(has('radius')).toBe(true);
});

test('a colour shows as it is picked, and one pick is one undo step', () => {
  mount(three(), ['box-2']);
  const el = field('fill');
  for (const c of ['#110000', '#220000', '#330000']) { el.value = c; el.dispatchEvent(new Event('input', { bubbles: true })); }
  expect(layer('box-2').style.fill).toBe('#330000'); // before the picker closes
  el.dispatchEvent(new Event('change', { bubbles: true }));
  expect(layer('box-2').style.fill).toBe('#330000');
  store.undo();
  expect(layer('box-2').style.fill).toBe('#2563eb');
  expect(store.canUndo).toBe(false);
});

test('text', () => {
  mount(three(), ['text-1']);
  expect(field<HTMLTextAreaElement>('text').tagName).toBe('TEXTAREA');
  expect([...field<HTMLSelectElement>('family').options].map(o => o.value)).toEqual(['system-ui, sans-serif', 'Georgia, serif', 'ui-monospace, monospace', ...CURATED.map(f => f.stack)]);
  change('text', 'Hello\nworld');
  change('family', 'Georgia, serif');
  change('size', '48');
  change('weight', '400');
  change('color', '#112233');
  change('align', 'right');
  change('line-height', '1.5');
  expect(layer('text-1').content).toEqual({
    kind: 'text', text: 'Hello\nworld',
    style: { family: 'Georgia, serif', size: 48, weight: 400, color: '#112233', align: 'right', lineHeight: 1.5 },
  });
  change('size', '0');
  expect(layer('text-1').content).toMatchObject({ style: { size: 48 } });
  expect(root.querySelector('.properties [data-field="fit"]')).toBeNull();
});

test('a font the editor does not offer is kept, not replaced', () => {
  const p = updateLayer(three(), 'text-1', l => (l.content.kind === 'text' ? { ...l, content: { ...l.content, style: { ...l.content.style, family: 'Brand Sans' } } } : l));
  mount(p, ['text-1']);
  // happy-dom 21 loses the selection of an option that was selected before it was appended, so the
  // select's own value can't be asserted here; the option marked selected can. (Checked in Chrome: docs/editor-e2e.md.)
  const marked = [...field<HTMLSelectElement>('family').options].filter(o => o.hasAttribute('selected')).map(o => o.value);
  expect(marked).toEqual(['Brand Sans']);
  expect(field<HTMLSelectElement>('family').options.length).toBe(4 + CURATED.length);
  change('size', '20');
  expect(layer('text-1').content).toMatchObject({ style: { family: 'Brand Sans', size: 20 } });
});

test('image: fit and replace', () => {
  mount(three(), ['image-3']);
  change('fit', 'cover');
  expect(layer('image-3').content).toEqual({ kind: 'image', src: 'assets/aaaaaaaa.png', fit: 'cover' });
  $('.properties [data-action="replace-image"]').click();
  expect(replaced).toEqual(['image-3']);
  expect(root.querySelector('.properties [data-field="text"]')).toBeNull();
});

test('click url must be http(s)', () => {
  mount(three(), ['box-2']);
  expect(field('click').checked).toBe(false);
  expect(root.querySelector('.properties [data-field="click-url"]')).toBeNull();
  change('click', true);
  expect(layer('box-2').click).toEqual({});
  expect(field('click-url').value).toBe('');
  const v = store.version;
  change('click-url', 'javascript:alert(1)');
  expect(layer('box-2').click).toEqual({});
  expect(store.version).toBe(v);
  expect(errorOf('click-url')).toMatch(/http/);
  change('click-url', 'not a url');
  expect(store.version).toBe(v);
  expect(field('click-url').value).toBe('not a url'); // kept as typed, to fix
  change('click-url', 'brand.example'); // a bare domain: https:// is meant
  expect(layer('box-2').click).toEqual({ url: 'https://brand.example' });
  change('click-url', ' https://brand.example/landing ');
  expect(layer('box-2').click).toEqual({ url: 'https://brand.example/landing' });
  expect(errorOf('click-url')).toBeUndefined();
  change('click-url', '');
  expect(layer('box-2').click).toEqual({}); // empty: the VAST click-through
  change('click', false);
  expect('click' in layer('box-2')).toBe(false);
});

test('markup stays text', () => {
  let p = updateLayer(three(), 'text-1', l => ({ ...l, name: EVIL, content: { ...l.content, text: EVIL } as Layer['content'] }));
  p = { ...p, name: EVIL };
  mount(p, ['text-1']);
  expect(root.querySelector('img')).toBeNull();
  expect(root.querySelectorAll('[onerror]').length).toBe(0);
  expect(nameOf('text-1').value).toBe(EVIL);
  expect(field<HTMLTextAreaElement>('text').value).toBe(EVIL);
  expect($('.properties').textContent).toContain(EVIL); // the heading names the layer, literally
});

describe('add image', () => {
  let app: ReturnType<typeof mountApp>;
  let file: File | null;
  let size = { width: 1, height: 1 };
  const start = () => {
    root = document.body.appendChild(document.createElement('div'));
    app = mountApp(root, { pickFile: async () => file, imageSize: async () => size });
  };
  afterEach(() => { app.destroy(); });
  const png = (bytes = PNG) => new File([bytes as BlobPart], 'logo.png', { type: 'image/png' });
  const layers = () => app.store.state.creative.layers;
  /** Finishes the crop an added raster image opens, keeping the whole image. */
  const whole = () => vi.waitFor(() => { const b = root.querySelector<HTMLElement>('[data-action="crop-whole"]'); if (!b) throw new Error('no crop'); return b; }).then(b => b.click());

  test('add image stores the asset and sizes the layer', async () => {
    file = png();
    size = { width: 2000, height: 1000 };
    start();
    $('[data-action="add-image"]').click();
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    const keys = Object.keys(app.store.state.assets);
    expect(keys.length).toBe(1);
    expect(keys[0]).toMatch(/^assets\/[0-9a-f]{8}\.png$/);
    expect(app.store.state.assets[keys[0]]).toEqual(PNG);
    expect(layers()[0]).toMatchObject({ id: 'image-1', content: { kind: 'image', src: keys[0], fit: 'contain' } });
    expect(layers()[0].box).toMatchObject({ x: 0, y: 20, width: 640, height: 320 }); // fitted inside 640×360, centred
    expect(app.ui().selection).toEqual(['image-1']);
    expect(row('image-1')).not.toBeNull();
    expect($('.canvas img').getAttribute('src')).toMatch(/^blob:/);
    app.store.undo(); // the asset and the layer are one step
    expect(layers().length).toBe(0);
    expect(app.store.state.assets).toEqual({});
  });

  test('a small image keeps its natural size; the same image twice is one asset', async () => {
    file = png();
    size = { width: 120, height: 40 };
    start();
    $('[data-action="add-image"]').click();
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    expect(layers()[0].box).toMatchObject({ x: 260, y: 160, width: 120, height: 40 });
    $('[data-action="add-image"]').click();
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(2));
    expect(Object.keys(app.store.state.assets).length).toBe(1);
  });

  test('a file that is not an image is refused', async () => {
    file = new File(['<html>'], 'page.html', { type: 'text/html' });
    start();
    $('[data-action="add-image"]').click();
    await vi.waitFor(() => expect(app.ui().error).toMatch(/page\.html/));
    expect(app.store.version).toBe(0);
  });

  test('replace swaps the image; contained, the rectangle shrinks to its shape around the same centre', async () => {
    file = png();
    size = { width: 120, height: 40 };
    start();
    $('[data-action="add-image"]').click();
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    const before = layers()[0];
    file = new File(['RIFF\0\0\0\0WEBPVP8 '], 'other.webp', { type: 'image/webp' });
    size = { width: 900, height: 900 };
    $('.properties [data-action="replace-image"]').click();
    await whole();
    await vi.waitFor(() => expect(layers()[0].content).not.toEqual(before.content));
    expect(layers()[0].content).toMatchObject({ kind: 'image', src: expect.stringMatching(/^assets\/[0-9a-f]{8}\.webp$/), fit: 'contain' });
    expect(layers()[0].box).toEqual({ ...before.box, x: before.box.x + 40, width: 40 });
    expect(Object.keys(app.store.state.assets).length).toBe(2);
    app.store.undo();
    expect(layers()[0]).toBe(before);
  });

  test('the panels drive the app: select in the panel, edit in properties, undo', () => {
    file = null;
    start();
    $('[data-action="add-box"]').click();
    $('[data-action="add-text"]').click();
    row('box-1').click();
    expect(app.ui().selection).toEqual(['box-1']);
    const x = $<HTMLInputElement>('.properties [data-field="x"]');
    x.value = '5';
    x.dispatchEvent(new Event('change', { bubbles: true }));
    expect(layers()[0].box.x).toBe(5);
    expect($('.canvas [data-layer="box-1"]').style.left).toBe('calc(5 * var(--u, 1px))');
    app.store.undo();
    expect(layers()[0].box.x).toBe(220);
    // A key pressed in a row's read-only name is a shortcut, not typing.
    nameOf('box-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    expect(layers().map(l => l.id)).toEqual(['text-2']);
  });
});

/** three() plus pause-1 at 4 s, pause-2 at 10 s, shrink-3 at 8 s and extend-4. */
function withEvents(): Project {
  let p = three();
  for (const [type, at] of [['pause', 4], ['pause', 10], ['shrink', 8], ['extend', 0]] as const) {
    const r = addEvent(p, type, at);
    if ('error' in r) throw new Error(r.error);
    p = r.project;
  }
  return p;
}
const event = (id: string) => store.state.creative.events.find(e => e.id === id) as PlayerEvent & { at?: number; duration?: number; by?: number };
const has = (name: string) => root.querySelector(`.properties [data-field="${name}"]`) !== null;
const press = (action: string) => $<HTMLButtonElement>(`.properties [data-action="${action}"]`).click();
const options = (name: string) => [...field<HTMLSelectElement>(name).options].map(o => o.textContent!.trim());

test("a squeezeback's panels are one row: it selects them, and hides and deletes every one", () => {
  const made = addSqueezeback(three(), 4);
  if ('error' in made) throw new Error(made.error);
  mount(made.project);
  const name = `${eventName(made.project.creative.events.find(e => e.id === made.id)!)} bands`;
  expect(rows().map(r => r.querySelector<HTMLInputElement>('.row-name')!.value)).toEqual(['Image 1', 'Box 1', 'Text 1', name]); // under everything: last
  const panels = rows().at(-1)!;
  expect(panels.querySelector('[data-action="duplicate"]')).toBeNull();
  panels.click();
  expect(ui.selection).toEqual([...made.layers].reverse());
  panels.querySelector<HTMLElement>('[data-action="hide"]')!.click();
  expect(made.layers.every(id => store.state.hidden?.includes(id))).toBe(true);
  expect(root.querySelector('.properties [data-action="delete-layer"]')).toBeNull();
  press('delete-event'); // one delete: the squeezeback and every band
  expect(store.state.creative.layers.some(l => l.band)).toBe(false);
  expect(store.state.creative.events.some(e => e.id === made.id)).toBe(false);
});

test('one band shows the panels as one', () => {
  const made = addSqueezeback(three(), 4);
  if ('error' in made) throw new Error(made.error);
  mount(made.project, [], made.id);
  mount(made.project, [made.layers[0]]);
  expect($('.properties .props-title').textContent!.trim()).toBe(eventName(made.project.creative.events.find(e => e.id === made.id)!));
  expect([has('panels-fill'), has('panels-opacity'), has('layout'), has('x'), has('h'), has('radius')]).toEqual([true, true, false, false, false, false]); // no layout: a squeezeback is always three pieces
  field('panels-opacity').value = '80';
  field('panels-opacity').dispatchEvent(new Event('change', { bubbles: true }));
  expect(made.layers.map(id => layer(id).style.opacity)).toEqual([0.8, 0.8, 0.8]); // every panel, from one
  expect(store.version).toBe(1);
});

test('Shown offers no bands (an L is placed on freely with its shrink); a layer an older ad put in one shows that band', () => {
  const made = addSqueezeback(three(), 2);
  if ('error' in made) throw new Error(made.error);
  const id = made.project.creative.layers.find(l => !l.band)!.id;
  mount(made.project, [id]);
  expect(options('timing').filter(o => o.startsWith('In ') && !/^In Box \d+$/.test(o))).toEqual([]); // boxes are offered; bands are not
  const band = made.project.creative.layers.find(l => l.id === made.layers[1])!;
  mount(placeInBand(made.project, id, band.id), [id]);
  expect(options('timing').filter(o => o.startsWith('In ') && !/^In Box \d+$/.test(o))).toEqual([`In ${band.name}`]);
  expect($('.properties').textContent).toContain('revealed and clipped with it');
  mount(store.state, [made.layers[0]]);
  expect(has('timing')).toBe(false); // a band shows its shrink: it follows it, and is not put in a band
});

test('event properties: at, duration, scale, corner, fallback; an overlap is refused on the field', () => {
  mount(bindLayer(withEvents(), 'box-2', 'pause-2'), [], 'shrink-3');
  expect($('.props-title').textContent!.trim()).toBe('Shrink 3'); // its name, not its id
  expect(['at', 'duration', 'scale', 'corner', 'fallback'].map(f => field(f).value)).toEqual(['8', '3', '60', 'top-left', 'showAnyway']);
  expect([field('at').step, field('duration').step]).toEqual(['0.1', '0.1']);
  expect(has('by')).toBe(false);
  expect(options('fallback')).toEqual(['Show layers anyway over the full video', 'Skip this part']);
  change('at', '12');
  change('duration', '4.5');
  change('scale', '50');
  change('corner', 'bottom-right');
  change('fallback', 'skip');
  expect(event('shrink-3')).toEqual({ id: 'shrink-3', type: 'shrink', at: 12, duration: 4.5, scale: 0.5, corner: 'bottom-right', fallback: 'skip' });
  expect(store.version).toBe(5);
  change('scale', '95');
  expect(errorOf('scale')).toMatch(/at most 90/);
  change('scale', '5');
  change('duration', '0');
  expect(errorOf('duration')).toMatch(/at least 0.1/);
  change('at', '-1');
  expect(store.version).toBe(5);

  show({ event: 'pause-2' });
  expect(['scale', 'corner', 'by'].map(has)).toEqual([false, false, false]);
  expect(field('at').value).toBe('10');
  expect($('.properties').textContent).toContain('Box 1'); // the layer bound to it
  expect($('.properties').textContent).not.toContain('Text 1');
  change('at', '5');
  expect(errorOf('at')).toMatch(/Overlaps Pause 1 \(4\.0–7\.0 s\)/);
  expect(field('at').value).toBe('10');
  expect(field('at').getAttribute('aria-invalid')).toBe('true');
  change('duration', '25');
  expect(errorOf('duration')).toBe('Ends after the video (30 s)');
  expect(event('pause-2')).toMatchObject({ at: 10, duration: 3 });
  expect(store.version).toBe(5);
  change('at', '7');
  expect(event('pause-2').at).toBe(7);
  expect(errorOf('at')).toBeUndefined();
  expect(() => parseCreative(store.state.creative)).not.toThrow();
});

test('shrink transition: 0 to 2 s, 0 leaves none in the file', () => {
  mount(withEvents(), [], 'shrink-3');
  expect([field('transition').value, field('transition').step]).toEqual(['0', '0.1']);
  change('transition', '0.6');
  expect(event('shrink-3')).toMatchObject({ transition: 0.6 });
  change('transition', '2.5');
  expect(errorOf('transition')).toMatch(/at most 2/);
  change('transition', '0');
  expect(event('shrink-3')).not.toHaveProperty('transition');
  expect(store.version).toBe(2);
  show({ event: 'pause-2' });
  expect(has('transition')).toBe(false);
});

test('extend: adds', () => {
  mount(withEvents(), [], 'extend-4');
  expect(['at', 'duration', 'scale', 'corner'].map(has)).toEqual([false, false, false, false]);
  expect(field('by').value).toBe('5');
  change('by', '8');
  expect(event('extend-4').by).toBe(8);
  change('by', '31');
  expect(errorOf('by')).toMatch(/at most 30/);
  change('by', '0');
  expect(errorOf('by')).toMatch(/at least 0.1/);
  expect(event('extend-4').by).toBe(8);
  change('fallback', 'skip');
  expect(event('extend-4')).toMatchObject({ fallback: 'skip' });
});

test("an event with no layers opens on how to show one; with layers, the list is folded", () => {
  const shown = () => [...root.querySelectorAll<HTMLDetailsElement>('.properties details.props')].find(d => d.querySelector('summary')!.textContent!.trim() === 'Layers shown with it')!.open;
  mount(withEvents(), [], 'pause-1');
  expect(shown()).toBe(true);
  mount(bindLayer(withEvents(), 'box-2', 'pause-1'), [], 'pause-1');
  expect(shown()).toBe(false);
});

test('delete event', () => {
  mount(bindLayer(withEvents(), 'box-2', 'pause-1'), [], 'pause-1');
  press('delete-event');
  expect(store.state.creative.events.map(e => e.id)).toEqual(['pause-2', 'shrink-3', 'extend-4']);
  expect(layer('box-2').timing).toEqual({ in: 4, out: 7 });
  expect(store.version).toBe(1);
  expect(ui.selection).toEqual(['box-2']); // the layer it showed stays, and is shown selected
});

test('timing select binds a layer to an event and back', () => {
  mount(withEvents(), ['box-2']);
  // By the event's name, which stays put when the event moves.
  expect(options('timing')).toEqual(['Timeline', 'With Pause 1', 'With Pause 2', 'With Shrink 3', 'Through the L (Shrink 3)', 'With Extend 4']);
  expect(field('timing').value).toBe('');
  change('timing', 'pause-1');
  expect(layer('box-2').timing).toEqual({ event: 'pause-1' });
  expect([has('in'), has('out')]).toEqual([false, false]);
  expect(field('timing').value).toBe('pause-1');
  change('timing', 'extend-4');
  expect(layer('box-2').timing).toEqual({ event: 'extend-4' });
  change('timing', '');
  expect(layer('box-2').timing).toEqual({ in: 25, out: 30 });
  expect([field('in').value, field('out').value]).toEqual(['25', '30']);
  expect(store.version).toBe(3);
  store.undo();
  expect(field('timing').value).toBe('extend-4');
});

test('card: question, choices 2–6, empty choice refused, skip on/off, empty skip refused, choice colours', () => {
  mount(addLayer(three(), 'card').project, ['card-4']);
  const card = () => layer('card-4').content as Extract<Layer['content'], { kind: 'card' }>;
  expect($('.properties').textContent).not.toMatch(/later version/);
  expect(field<HTMLTextAreaElement>('question').value).toBe('Have you heard of this brand?');
  change('question', 'Which one?');
  expect(card().question).toBe('Which one?');

  expect([field('choice-0').value, field('choice-1').value, has('choice-2')]).toEqual(['Yes', 'No', false]);
  expect($<HTMLButtonElement>('.properties [data-action="remove-choice-0"]').disabled).toBe(true);
  change('choice-1', 'Never');
  change('choice-0', '   ');
  expect(errorOf('choice-0')).toBe('A choice needs a label');
  expect(field('choice-0').value).toBe('Yes');
  expect(card().choices).toEqual(['Yes', 'Never']);
  for (let i = 0; i < 4; i++) press('add-choice');
  expect(card().choices).toHaveLength(6);
  expect(card().choices.every(Boolean)).toBe(true);
  expect($<HTMLButtonElement>('.properties [data-action="add-choice"]').disabled).toBe(true);
  press('remove-choice-0');
  expect(card().choices[0]).toBe('Never');
  expect(card().choices).toHaveLength(5);
  expect(field('choice-0').value).toBe('Never');
  expect($<HTMLButtonElement>('.properties [data-action="add-choice"]').disabled).toBe(false);

  expect([field('skip-on').checked, field('skip').value]).toEqual([true, 'Skip']);
  change('skip', '');
  expect(errorOf('skip')).toMatch(/needs a label/);
  expect(card().skip).toBe('Skip');
  change('skip', 'Not now');
  expect(card().skip).toBe('Not now');
  change('skip-on', false);
  expect('skip' in card()).toBe(false);
  expect(has('skip')).toBe(false);
  change('skip-on', true);
  expect(card().skip).toBe('Skip');

  change('size', '22');
  change('color', '#ff0000');
  change('align', 'center');
  expect(card().text).toMatchObject({ size: 22, color: '#ff0000', align: 'center' });
  expect([field('choice-fill').value, field('choice-color').value, field('choice-radius').value]).toEqual(['#2563eb', '#ffffff', '6']);
  change('choice-fill', '#00ff00');
  change('choice-color', '#000000');
  change('choice-radius', '0');
  expect(card().choice).toEqual({ fill: '#00ff00', color: '#000000', radius: 0 });
  expect(has('click')).toBe(false); // a card is never a link
  expect(() => parseCreative(store.state.creative)).not.toThrow();
});

test('card thank-you: on/off, its text, an empty one refused, shown on the canvas on request', () => {
  mount(addLayer(three(), 'card').project, ['card-4']);
  const card = () => layer('card-4').content as Extract<Layer['content'], { kind: 'card' }>;
  expect([field('thanks-on').checked, has('thanks'), has('thanks-show')]).toEqual([false, false, false]);
  change('thanks-on', true);
  expect(card().thanks).toBe('Thank you!');
  change('thanks', '');
  expect(errorOf('thanks')).toMatch(/needs a message/);
  expect(card().thanks).toBe('Thank you!');
  change('thanks', 'Thanks for telling us');
  expect(card().thanks).toBe('Thanks for telling us');
  expect(ui.thanks).toBeFalsy();
  change('thanks-show', true);
  expect(ui.thanks).toBe(true);
  change('thanks-on', false);
  expect('thanks' in card()).toBe(false);
  expect(has('thanks')).toBe(false);
  expect(() => parseCreative(store.state.creative)).not.toThrow();
});

test('marquee: text and style, no timing select', () => {
  mount(addLayer(withEvents(), 'marquee').project, ['marquee-4']);
  const marquee = () => layer('marquee-4').content as Extract<Layer['content'], { kind: 'marquee' }>;
  expect(field<HTMLTextAreaElement>('text').value).toBe('Your message here');
  change('text', 'Sale ends Sunday');
  change('size', '30');
  change('weight', '400');
  change('color', '#ffff00');
  change('family', 'Georgia, serif');
  expect(marquee()).toEqual({ kind: 'marquee', text: 'Sale ends Sunday', style: { family: 'Georgia, serif', size: 30, weight: 400, color: '#ffff00', align: 'left', lineHeight: 1.2 } });
  expect([has('align'), has('timing')]).toEqual([false, false]);
  expect([field('in').value, field('out').value]).toEqual(['0', '10']);
  expect(() => parseCreative(store.state.creative)).not.toThrow();
});

test('type too small for a store screen says so; a web-only layer is read up close', () => {
  const p = setReference(emptyProject(), { name: 'v', width: 1920, height: 1080, duration: 30 });
  const { project } = addLayer(p, 'text');
  mount(project, ['text-1']);
  expect(root.querySelector('[data-field="type-small"]')).toBeNull(); // the default, drawn for the frame
  change('size', '20');
  expect(root.querySelector('[data-field="type-small"]')!.textContent).toMatch(/^Small for a screen: people/);
  document.body.innerHTML = '';
  mount(updateLayer(project, 'text-1', l => ({ ...l, placement: 'web', content: { ...l.content, style: { ...(l.content as { style: TextStyle }).style, size: 20 } } as Layer['content'] })), ['text-1']);
  expect(root.querySelector('[data-field="type-small"]')).toBeNull();
});

describe('a layer in a box', () => {
  const two = (): Project => addLayer(addLayer(emptyProject(), 'box').project, 'text').project;

  test('the Shown select offers In <box>; choosing it puts the layer in', () => {
    mount(two(), ['text-2']);
    const options = [...field<HTMLSelectElement>('timing').options].map(o => [o.value, o.textContent]);
    expect(options).toContainEqual(['box:box-1', 'In Box 1']);
    change('timing', 'box:box-1');
    expect(layer('text-2').inBox).toBe('box-1');
  });

  test('in a box: only Shown is left of Timing, and Where it shows, Enter and exit and Click are gone', () => {
    mount(updateLayer(two(), 'text-2', l => ({ ...l, inBox: 'box-1' })), ['text-2']);
    expect(field('in-box').textContent).toBe('Shown with Box 1: moves and is clipped with it');
    for (const f of ['in', 'out', 'enter', 'exit', 'click', 'placement', 'h']) expect(root.querySelector(`.properties [data-field="${f}"]`)).toBeNull();
  });

  test("the Layers panel lists a box's contents right under it, indented", () => {
    let p = updateLayer(two(), 'text-2', l => ({ ...l, inBox: 'box-1' }));
    p = addLayer(p, 'text').project; // text-3, free, on top
    mount(p);
    expect(rows().map(r => r.dataset.layer)).toEqual(['text-3', 'box-1', 'text-2']);
    expect(row('text-2').hasAttribute('data-in-box')).toBe(true);
    expect(row('box-1').hasAttribute('data-in-box')).toBe(false);
  });

  test('a dropped link is said', () => {
    const p = updateLayer(updateLayer(two(), 'text-2', l => ({ ...l, click: { url: 'https://t.example/' } })), 'box-1', l => ({ ...l, click: { url: 'https://b.example/' } }));
    mount(p, ['text-2']);
    change('timing', 'box:box-1');
    expect(layer('text-2').inBox).toBe('box-1');
    expect(refused).toEqual(['Its link (https://t.example/) was dropped: Box 1 already opens a page.']); // after the commit: in the banner
  });

  test("a hidden or locked box's content rows show as hidden and locked, and their toggles say whose it is", () => {
    mount({ ...updateLayer(two(), 'text-2', l => ({ ...l, inBox: 'box-1' })), hidden: ['box-1'], locked: ['box-1'] });
    const btn = (action: string) => row('text-2').querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
    expect([row('text-2').hasAttribute('data-hidden'), row('text-2').hasAttribute('data-locked')]).toEqual([true, true]);
    expect([btn('hide').getAttribute('aria-pressed'), btn('hide').disabled, btn('hide').title]).toEqual(['true', true, 'Hidden with Box 1']);
    expect([btn('lock').disabled, btn('lock').title]).toEqual([true, 'Locked with Box 1']);
    btn('hide').click();
    btn('lock').click();
    expect([store.state.hidden, store.state.locked, store.version]).toEqual([['box-1'], ['box-1'], 0]);
    act('box-1', 'hide'); // shown again: the content's own toggle is its own
    expect([row('text-2').hasAttribute('data-hidden'), btn('hide').disabled, btn('hide').getAttribute('aria-label')]).toEqual([false, false, 'Hide Text 1']);
  });
});

describe('seen through the L', () => {
  const made = () => {
    const r = addSqueezeback(addLayer(addLayer(emptyProject(), 'text').project, 'marquee').project, 4);
    if ('error' in r) throw new Error(r.error);
    return { p: r.project, shrink: r.id, name: eventName(r.project.creative.events.find(e => e.id === r.id)!) };
  };

  test('Shown offers Through the L for each squeezeback, right after its entry', () => {
    const { p, shrink, name } = made();
    mount(p, ['text-1']);
    const options = [...field<HTMLSelectElement>('timing').options].map(o => [o.value, o.textContent]);
    const at = options.findIndex(([v]) => v === shrink);
    expect(options[at + 1]).toEqual([`through:${shrink}`, `Through the L (${name})`]);
    mount(p, ['marquee-2']);
    expect(root.querySelector('.properties [data-field="timing"]')).toBeNull(); // a marquee has no Shown at all
  });

  test('choosing it sees the layer through the L', () => {
    const { p, shrink } = made();
    mount(p, ['text-1']);
    change('timing', `through:${shrink}`);
    expect(layer('text-1').throughL).toBe(true);
  });

  test('with it chosen: the hint, and no Start/End, Where it shows or Enter and exit', () => {
    const { p, shrink } = made();
    const q = seeThroughL(p, 'text-1', shrink);
    if ('error' in q) throw new Error(q.error);
    mount(q, ['text-1']);
    expect(field('through-l').textContent).toBe('Seen only through the L: uncovered as the video shrinks');
    // happy-dom misreports a select's value past its second option: the selected attribute is what lit sets.
    expect(root.querySelector(`.properties [data-field="timing"] option[selected]`)!.getAttribute('value')).toBe(`through:${shrink}`);
    for (const f of ['in', 'out', 'enter', 'exit', 'placement']) expect(root.querySelector(`.properties [data-field="${f}"]`)).toBeNull();
  });
});

describe('qr layer panel', () => {
  const qr = () => layer('qr-1').content as Extract<Layer['content'], { kind: 'qr' }>;
  const status = () => field<HTMLElement>('qr-status').textContent;
  const withUrl = (url: string, size = 200): Project =>
    updateLayer(addLayer(emptyProject(), 'qr', { width: size, height: size }).project, 'qr-1', l => ({ ...l, click: { url } }));

  test('colours commit', () => {
    mount(addLayer(emptyProject(), 'qr').project, ['qr-1']);
    change('qr-color', '#112233');
    change('qr-background', '#eeeeee');
    expect(qr()).toEqual({ kind: 'qr', color: '#112233', background: '#eeeeee' });
  });

  test("the ad's QR URL: the code is drawn from it, and the panel says so", () => {
    mount({ ...addLayer(emptyProject(), 'qr').project, qr: 'https://q.example/scan' }, ['qr-1']);
    expect(field('qr-from-ad').textContent).toBe('The code shows the QR URL in Ad settings: https://q.example/scan');
    expect(status()).not.toMatch(/No URL/);
  });

  test("a clickable layer under the ad's click URL: the panel says so", () => {
    const box = addLayer(emptyProject(), 'box');
    mount({ ...updateLayer(box.project, box.id, l => ({ ...l, click: { url: 'https://own.example/' } })), click: 'https://c.example/tap' }, [box.id]);
    expect(field('click-from-ad').textContent).toBe('Taps go to the click URL in Ad settings: https://c.example/tap');
  });

  test('a transparent fill: no fill picker while it is on; off again, the fill is white', () => {
    mount(addLayer(emptyProject(), 'qr').project, ['qr-1']);
    expect(field<HTMLInputElement>('qr-transparent').checked).toBe(false);
    change('qr-transparent', true);
    expect(qr().background).toBe('transparent');
    expect(root.querySelector('[data-field="qr-background"]')).toBeNull();
    change('qr-transparent', false);
    expect(qr().background).toBe('#ffffff');
    expect(root.querySelector('[data-field="qr-background"]')).not.toBeNull();
  });

  test('click: no checkbox, the URL field always shown', () => {
    mount(addLayer(emptyProject(), 'qr').project, ['qr-1']);
    expect($('.properties [data-field="click"]')).toBeNull();
    change('click-url', 'https://shop.example/x');
    expect(layer('qr-1').click).toEqual({ url: 'https://shop.example/x' });
  });

  test('no URL: a link opens the ad settings at the ad\'s click-through and focuses it; gone once the QR has one', () => {
    mount(addLayer(emptyProject(), 'qr').project, ['qr-1']);
    const ad = field('ad-click');
    expect(ad.closest('details')!.open).toBe(false);
    $('.properties [data-action="to-ad-click"]').click();
    expect(ad.closest('details')!.open).toBe(true);
    expect(document.activeElement).toBe(ad);
    change('click-url', 'https://shop.example/x');
    expect(root.querySelector('[data-action="to-ad-click"]')).toBeNull();
    ad.closest('details')!.querySelector('summary')!.click(); // folded again: the panels remember it
  });

  test('no URL: the hint names the tag in view, else the status says to set one', () => {
    mount(addTag(addLayer(emptyProject(), 'qr').project, plainSnapshot()).project, ['qr-1']);
    expect($('.properties').textContent).toContain("The code shows Tag 1's click-through");
    expect(field<HTMLElement>('qr-size').textContent).toMatch(/^\d+ squares wide/); // the tag's click-through is encoded
    document.body.innerHTML = '';
    mount(addLayer(emptyProject(), 'qr').project, ['qr-1']);
    expect(status()).toBe("No URL yet: set one here, or the ad's click-through");
  });

  test('the hint names a tag only when the code shows its click-through', () => {
    const s = plainSnapshot();
    mount(addTag(addLayer(emptyProject(), 'qr').project, { ...s, linear: { ...s.linear, clickThrough: undefined } }).project, ['qr-1']);
    expect($('.properties').textContent).not.toContain('The code shows');
    expect(status()).toBe('No URL yet: set a click URL, or select a tag with a click-through');
    document.body.innerHTML = '';
    mount(addTag(withUrl('https://shop.example/x'), plainSnapshot()).project, ['qr-1']);
    expect($('.properties').textContent).not.toContain('The code shows');
  });

  test('says whether it scans, relative to the frame, with the module count and size after', () => {
    const url = 'https://shop.example/x';
    const n = (qrFor(url) as { modules: boolean[][] }).modules.length;
    mount(withUrl(url, 100), ['qr-1']); // 3 px modules on a 360 px tall frame: big on a screen
    expect(status()).toBe('Big enough to scan on a screen');
    expect(field<HTMLElement>('qr-size').textContent).toBe(`${n} squares wide · ${(100 / (n + 8)).toFixed(1)} px each`);
    document.body.innerHTML = '';
    mount(withUrl(url, 40), ['qr-1']);
    expect(status()).toBe('Too small to scan from a step away: make the layer bigger or the URL shorter');
  });

  test('problems', () => {
    mount(withUrl('ftp://x.example/a'), ['qr-1']);
    expect(status()).toBe("Not an http(s) URL: the code can't be shown");
    document.body.innerHTML = '';
    mount(withUrl('https://x.example/' + 'a'.repeat(3000)), ['qr-1']);
    expect(status()).toBe('Too long for a QR code: use a shorter URL');
  });
});

test('markup stays text in a card and a marquee, in the properties and on the canvas', async () => {
  let p = addLayer(addLayer(emptyProject(), 'card').project, 'marquee').project;
  p = updateLayer(p, 'card-1', l => (l.content.kind === 'card' ? { ...l, content: { ...l.content, question: EVIL, choices: [EVIL, 'No'], skip: EVIL } } : l));
  p = updateLayer(p, 'marquee-2', l => (l.content.kind === 'marquee' ? { ...l, content: { ...l.content, text: EVIL } } : l));
  root = document.body.appendChild(document.createElement('div'));
  const app = mountApp(root, { pickFile: async () => new File([serializeProject(p)], 'p.cuelay'), known: { has: () => true, add: () => {} } });
  $<HTMLButtonElement>('[data-action="open"]').click();
  await vi.waitFor(() => expect(app.store.state.creative.layers).toHaveLength(2));

  $('.layers [data-layer="card-1"]').click();
  expect(field<HTMLTextAreaElement>('question').value).toBe(EVIL);
  expect([field('choice-0').value, field('skip').value]).toEqual([EVIL, EVIL]);
  $('.layers [data-layer="marquee-2"]').click();
  expect(field<HTMLTextAreaElement>('text').value).toBe(EVIL);

  expect(root.querySelector('img')).toBeNull();
  expect(root.querySelectorAll('[onerror]')).toHaveLength(0);
  expect($('.canvas [data-layer="card-1"] p').textContent).toBe(EVIL);
  expect($('.canvas [data-layer="card-1"] button').textContent).toBe(EVIL);
  expect($('.canvas [data-layer="marquee-2"] span').textContent).toBe(EVIL);
  app.destroy();
});

describe('groups', () => {
  /** Layers `a b c d` (bottom to top), with `b` and `c` in the group "Logo lockup". */
  function lockup(name = 'Logo lockup'): Project {
    const p = three();
    const layers = [...'abcd'].map(id => ({ ...p.creative.layers[1], id, name: id }));
    return { ...p, creative: { ...p.creative, layers }, groups: [{ id: 'group-1', name, layers: ['b', 'c'] }] };
  }
  const groupRow = (id = 'group-1') => $(`.layers [data-group="${id}"]`);
  const groupName = () => groupRow().querySelector<HTMLInputElement>('.row-name')!;
  const group = () => $<HTMLButtonElement>('.layers [data-action="group"]');
  const shiftClick = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));

  test('a group shows as a row with its layers under it', () => {
    mount(lockup());
    const list = [...root.querySelectorAll<HTMLElement>('.layers li')];
    expect(list.map(r => r.dataset.layer ?? `group:${r.dataset.group}`)).toEqual(['d', 'group:group-1', 'c', 'b', 'a']);
    expect(groupName().value).toBe('Logo lockup');
    expect(groupRow().querySelector('.row-kind')!.textContent).toBe('G');
    expect(list.map(r => r.classList.contains('in-group'))).toEqual([false, false, true, true, false]);
  });

  test('clicking a group row selects its layers; shift adds or removes them', () => {
    mount(lockup(), ['a']);
    expect(groupRow().getAttribute('aria-selected')).toBe('false');
    groupRow().click();
    expect(ui.selection).toEqual(['c', 'b']);
    expect(groupRow().getAttribute('aria-selected')).toBe('true');
    show({ selection: ['a', 'b'] });
    expect(groupRow().getAttribute('aria-selected')).toBe('false');
    shiftClick(groupRow());
    expect(ui.selection).toEqual(['a', 'b', 'c']);
    shiftClick(groupRow());
    expect(ui.selection).toEqual(['a']);
    groupRow().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(ui.selection).toEqual(['c', 'b']);
    expect(store.version).toBe(0);
  });

  test('clicking a member row selects that layer alone', () => {
    mount(lockup());
    row('b').click();
    expect(ui.selection).toEqual(['b']);
    expect(row('b').getAttribute('aria-selected')).toBe('true');
    expect(row('c').getAttribute('aria-selected')).toBe('false');
    expect(groupRow().getAttribute('aria-selected')).toBe('false');
  });

  test("a group row has no buttons (moved like a layer row, ungrouped from Layers) and renames on a double-click", () => {
    mount(lockup(), ['a']);
    expect(groupRow().querySelectorAll('button')).toHaveLength(0);
    groupRow().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(groupName().readOnly).toBe(false);
    groupName().value = 'Lockup';
    groupName().dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.state.groups[0].name).toBe('Lockup');
    expect(groupName().readOnly).toBe(true);
    expect(store.version).toBe(1);
    groupRow().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    groupName().value = '  ';
    groupName().dispatchEvent(new Event('change', { bubbles: true }));
    expect(groupName().value).toBe('Lockup'); // a group keeps a name
    expect(store.version).toBe(1);
  });

  test("a member's Alt+Up and Alt+Down stop at the block's edges; a group row moves its block", () => {
    mount(lockup());
    const alt = (li: HTMLElement, key: string) => li.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }));
    alt(row('c'), 'ArrowUp'); // top of its block
    alt(row('b'), 'ArrowDown'); // bottom of its block
    expect([ids(), store.version]).toEqual([['a', 'b', 'c', 'd'], 0]);
    alt(row('b'), 'ArrowUp');
    expect(ids()).toEqual(['a', 'c', 'b', 'd']);
    alt(row('a'), 'ArrowUp');
    expect(ids()).toEqual(['c', 'b', 'a', 'd']);
    alt(groupRow(), 'ArrowDown'); // the block is at the bottom
    alt(groupRow(), 'ArrowUp');
    expect(ids()).toEqual(['a', 'c', 'b', 'd']);
  });

  test('a selected group is named in the properties', () => {
    mount(lockup(), ['b', 'c']);
    const title = () => $('.properties .props-title').textContent!.replace(/\s+/g, ' ').trim();
    expect(title()).toBe('Logo lockup · 2 layers');
    show({ selection: ['a', 'b'] });
    expect(title()).toBe('2 layers selected');
    show({ selection: ['b', 'c', 'd'] });
    expect(title()).toBe('3 layers selected');
  });

  test('group names are text', () => {
    mount(lockup('<b>x</b>'), ['b', 'c']);
    expect(groupName().value).toBe('<b>x</b>');
    expect($('.properties').textContent).toContain('<b>x</b> · 2 layers');
    expect(root.querySelector('b')).toBeNull();
  });
});

describe('row drag', () => {
  /** Layers `a b c d` (bottom to top), with `b` and `c` in group-1. The panel shows d [G: c b] a. */
  function lettered(): Project {
    const p = three();
    const layers = [...'abcd'].map(id => ({ ...p.creative.layers[1], id, name: id }));
    return { ...p, creative: { ...p.creative, layers }, groups: [{ id: 'group-1', name: 'G', layers: ['b', 'c'] }] };
  }
  const groupRow = () => $('.layers [data-group="group-1"]');
  /** Every row is 20px tall from the top of the viewport, so clientY 5 is the upper half and 15 the lower. */
  const stubRects = () => root.querySelectorAll('.layers li').forEach(li => {
    li.getBoundingClientRect = () => ({ top: 0, height: 20, bottom: 20, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) });
  });
  function drag(type: string, el: Element, clientY = 0, types = ['text/plain']): Event {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const data = { types, setData: vi.fn(), dropEffect: 'none', effectAllowed: 'all', files: [] };
    Object.defineProperties(e, { dataTransfer: { value: data }, clientY: { value: clientY } });
    el.dispatchEvent(e);
    return e;
  }
  function dragOnto(source: Element, target: Element, clientY: number): void {
    drag('dragstart', source);
    drag('dragover', target, clientY);
    drag('drop', target, clientY);
    drag('dragend', source);
  }
  const marked = () => [...root.querySelectorAll<HTMLElement>('.drop-above, .drop-below')].map(li => `${li.dataset.layer ?? li.dataset.group} ${li.className.includes('drop-above') ? 'above' : 'below'}`);

  test('rows are draggable', () => {
    mount(lettered());
    expect([...root.querySelectorAll('.layers li')].every(li => li.getAttribute('draggable') === 'true')).toBe(true);
  });

  test("dragging a row onto another's lower half moves it below, one undo step", () => {
    mount(lettered());
    stubRects();
    const start = drag('dragstart', row('d'));
    expect(start.defaultPrevented).toBe(false);
    const data = (start as unknown as { dataTransfer: { effectAllowed: string; setData: ReturnType<typeof vi.fn> } }).dataTransfer;
    expect(data).toMatchObject({ effectAllowed: 'move' });
    // Not text/plain: a row let go over a text field must not type its id into it.
    expect(data.setData.mock.calls).toEqual([['application/x-cuelay-row', 'd']]);
    expect(drag('dragover', row('a'), 15).defaultPrevented).toBe(true);
    drag('drop', row('a'), 15);
    expect(ids()).toEqual(['d', 'a', 'b', 'c']);
    expect(store.version).toBe(1);
    store.undo();
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
  });

  test('a layer dropped on a member joins its group', () => {
    mount(lettered());
    stubRects();
    dragOnto(row('a'), row('c'), 5);
    expect(ids()).toEqual(['b', 'c', 'a', 'd']);
    expect(store.state.groups[0].layers).toContain('a');
  });

  test('a layer dropped on the middle of a box goes in it, its row marked; at the edges it lands beside', () => {
    mount(three()); // text-1, box-2, image-3
    stubRects();
    const inBox = () => store.state.creative.layers.filter(l => l.inBox).map(l => l.id);
    const mark = (y: number) => {
      drag('dragover', row('box-2'), y);
      return row('box-2').className.trim();
    };
    drag('dragstart', row('image-3'));
    expect([mark(3), mark(10), mark(17)]).toEqual(['drop-above', 'drop-in', 'drop-below']);
    drag('drop', row('box-2'), 10);
    expect([inBox(), store.version, row('box-2').className.trim()]).toEqual([['image-3'], 1, '']);
    stubRects();
    drag('dragstart', row('text-1')); // beside the card, under it: the line is under its last row
    drag('dragover', row('box-2'), 17);
    expect([row('box-2').className.trim(), row('image-3').className.trim()]).toEqual(['', 'drop-under']);
    drag('dragend', row('text-1'));
    expect(row('image-3').className.trim()).toBe('');
    mount(addLayer(store.state, 'marquee').project); // no box holds one: over a content row, the line is where it lands, beside the card
    stubRects();
    drag('dragstart', row('marquee-4'));
    drag('dragover', row('image-3'), 5);
    expect([row('box-2').className.trim(), row('image-3').className.trim()]).toEqual(['drop-above', '']);
    drag('dragover', row('image-3'), 15);
    expect([row('box-2').className.trim(), row('image-3').className.trim()]).toEqual(['', 'drop-under']);
    drag('dragend', row('marquee-4'));
    dragOnto(row('image-3'), row('text-1'), 15);
    expect(inBox()).toEqual([]);
    dragOnto(row('box-2'), row('image-3'), 10); // an image holds nothing: beside it
    expect(inBox()).toEqual([]);
  });

  test('a group row drags its whole group', () => {
    mount(lettered());
    stubRects();
    dragOnto(groupRow(), row('d'), 5);
    expect(ids()).toEqual(['a', 'd', 'b', 'c']);
    expect(store.state.groups[0].layers).toEqual(['b', 'c']);
  });

  test('the indicator follows the pointer and clears on drop and on dragend', () => {
    mount(lettered());
    stubRects();
    drag('dragstart', row('d'));
    drag('dragover', row('a'), 5);
    expect(marked()).toEqual(['a above']);
    drag('dragover', row('a'), 15);
    expect(marked()).toEqual(['a below']);
    drag('dragover', groupRow(), 15);
    expect(marked()).toEqual(['group-1 below']);
    drag('drop', groupRow(), 15);
    expect(marked()).toEqual([]);
    drag('dragstart', row('d'));
    drag('dragover', row('a'), 5);
    drag('dragend', row('d'));
    expect(marked()).toEqual([]);
  });

  test("a drag that starts on a row's button, or on a name being edited, does not start", () => {
    mount(lettered());
    stubRects();
    row('d').querySelector('[data-action="hide"]')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(drag('dragstart', row('d')).defaultPrevented).toBe(true);
    expect(drag('dragover', row('a'), 15).defaultPrevented).toBe(false);
    drag('drop', row('a'), 15);
    const name = row('d').querySelector<HTMLInputElement>('.row-name')!;
    name.readOnly = false;
    name.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(drag('dragstart', row('d')).defaultPrevented).toBe(true);
    expect(store.version).toBe(0);
    row('d').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(drag('dragstart', row('d')).defaultPrevented).toBe(false);
  });

  test('a file dragged over the panel is not taken as a row', () => {
    mount(lettered());
    stubRects();
    expect(drag('dragover', row('a'), 15, ['Files']).defaultPrevented).toBe(false);
    drag('drop', row('a'), 15, ['Files']);
    expect(marked()).toEqual([]);
    expect(store.version).toBe(0);
  });

  test('dropping a row on itself, or a group inside itself, commits nothing', () => {
    mount(lettered());
    stubRects();
    dragOnto(row('d'), row('d'), 15);
    dragOnto(groupRow(), row('b'), 5);
    expect(store.version).toBe(0);
  });
});

test("a squeezeback's row has no landscape badge (it always is: the help says so), and greys out in the portrait view", () => {
  const made = addSqueezeback(three(), 4);
  if ('error' in made) throw new Error(made.error);
  mount(made.project);
  expect(rows().at(-1)!.querySelector('.shape-badge')).toBeNull();
  expect(rows().at(-1)!.getAttribute('aria-label')).toBe(`${eventName(made.project.creative.events.find(e => e.id === made.id)!)} bands`); // its name alone, not its buttons'
  expect(rows().at(-1)!.hasAttribute('data-other-shape')).toBe(false);
  show({ frame: 'vertical' });
  expect(rows().map(r => r.hasAttribute('data-other-shape'))).toEqual([false, false, false, true]);
});

describe('Shown in', () => {
  const sq = () => { const r = addSqueezeback(three(), 4); if ('error' in r) throw new Error(r.error); return r; };
  const ev = (id: string) => store.state.creative.events.find(e => e.id === id)!;

  test('a free layer can be for one shape, one undo step; Both takes the mark off', () => {
    mount(three(), ['text-1']);
    expect([...field<HTMLSelectElement>('orientation').options].map(o => [o.value, o.textContent])).toEqual([['', 'Landscape and portrait'], ['landscape', 'Landscape only'], ['portrait', 'Portrait only']]);
    change('orientation', 'portrait');
    expect(layer('text-1').orientation).toBe('portrait');
    expect(store.version).toBe(1);
    change('orientation', '');
    expect('orientation' in layer('text-1')).toBe(false);
  });

  test("an event, and a squeezeback's panels (its shrink), can be for one shape", () => {
    const pause = addEvent(three(), 'pause', 10);
    if ('error' in pause) throw new Error(pause.error);
    mount(pause.project, [], pause.id);
    change('orientation', 'landscape');
    expect(ev(pause.id)).toMatchObject({ orientation: 'landscape' });
    const made = sq();
    mount(made.project, [made.layers[0]]);
    change('orientation', 'portrait');
    expect(ev(made.id)).toMatchObject({ orientation: 'portrait' });
  });

  test('a shape that would overlap is refused on the field', () => {
    const portrait = addEvent(three(), 'shrink', 4, 'portrait');
    if ('error' in portrait) throw new Error(portrait.error);
    const made = addSqueezeback(portrait.project, 4);
    if ('error' in made) throw new Error(made.error);
    mount(made.project, [], portrait.id);
    change('orientation', '');
    expect(errorOf('orientation')).toMatch(/^Overlaps/);
    expect(store.version).toBe(0);
  });

  test('what follows something says what, and offers no choice', () => {
    const made = sq();
    const t = bindLayer(made.project, 'text-1', made.id);
    mount(t, ['text-1']);
    expect(has('orientation')).toBe(false);
    expect($('.properties [data-field="orientation-follows"]').textContent).toBe(`Follows ${eventName(made.project.creative.events.find(e => e.id === made.id)!)}: Landscape only`);
    const scanned = setMemberScan(addLayer(three(), 'qr').project, 'qr-4', true);
    if ('error' in scanned) throw new Error(scanned.error);
    mount(scanned.project, [], scanned.id);
    expect(has('orientation')).toBe(false);
  });
});

describe('Shown on', () => {
  test('a free layer can be for screens or the web only; the hint of what follows names the placement', () => {
    mount(three(), ['text-1']);
    expect([...field<HTMLSelectElement>('placement').options].map(o => [o.value, o.textContent])).toEqual([['', 'Screens and web pages'], ['screen', 'Screens only'], ['web', 'Web only']]);
    change('placement', 'screen');
    expect(layer('text-1').placement).toBe('screen');
    change('placement', '');
    expect('placement' in layer('text-1')).toBe(false);
    const made = addSqueezeback(three(), 4);
    if ('error' in made) throw new Error(made.error);
    const shrunk = setPlacement(made.project, made.id, 'screen');
    if ('error' in shrunk) throw new Error(shrunk.error);
    const t = addLayer(shrunk, 'text');
    mount(bindLayer(t.project, t.id, made.id), [t.id]);
    expect(has('placement')).toBe(false);
    expect($('.properties [data-field="orientation-follows"]').textContent).toBe(`Follows ${eventName(made.project.creative.events.find(e => e.id === made.id)!)}: Landscape only, screens only`);
  });
});

test("Shown offers a member scan to the reply layers, not to the QR code that starts it", () => {
  const scanned = setMemberScan(addLayer(three(), 'qr').project, 'qr-4', true);
  if ('error' in scanned) throw new Error(scanned.error);
  const offered = (id: string) => {
    mount(scanned.project, [id]);
    return [...field<HTMLSelectElement>('timing').options].map(o => o.value);
  };
  expect(offered('text-1')).toContain(scanned.id);
  expect(offered('qr-4')).not.toContain(scanned.id);
});

test('a QR code picks a layer already made for its scan: text, an image or a box with what is in it, in one undo step', () => {
  let p = addLayer(addLayer(three(), 'qr').project, 'marquee').project; // qr-4, marquee-5
  const boxed = putInBox(p, 'text-1', 'box-2');
  if ('error' in boxed) throw new Error(boxed.error);
  p = boxed.project;
  mount(p, ['qr-4']);
  const offered = () => [...field<HTMLSelectElement>('scan-layer').options].map(o => o.value);
  expect(offered().sort()).toEqual(['', 'box-2', 'image-3']); // not the QR code, a marquee, or what is in a box
  change('scan-layer', 'box-2');
  expect(store.state.creative.events).toMatchObject([{ id: 'scanned-1', type: 'scanned', qr: 'qr-4' }]);
  expect([layer('box-2').timing, layer('text-1').timing]).toEqual([{ event: 'scanned-1' }, { event: 'scanned-1' }]);
  expect($('[data-scan-reply]').getAttribute('data-scan-reply')).toBe('box-2');
  expect(offered()).toEqual(['', 'image-3']);
  change('scan-layer', 'image-3');
  expect([field<HTMLSelectElement>('scan-layer').disabled, root.textContent!.includes('No text, image or box to pick')]).toEqual([true, true]); // still there, and says why
  store.undo();
  store.undo();
  expect(store.state.creative).toEqual(p.creative);
  const held = putInBox(three(), 'image-3', 'box-2'); // a box holding the QR code would hide it until it is scanned
  if ('error' in held) throw new Error(held.error);
  const withQr = putInBox(addLayer(held.project, 'qr').project, 'qr-4', 'box-2');
  if ('error' in withQr) throw new Error(withQr.error);
  mount(withQr.project, ['qr-4']);
  expect(offered()).toEqual(['', 'text-1']);
});

describe('member scan on a Web-only QR code', () => {
  test('says no scan reaches it', () => {
    const p = setPlacement(addLayer(three(), 'qr').project, 'qr-4', 'web');
    if ('error' in p) throw new Error(p.error);
    mount(p, ['qr-4']);
    expect(root.textContent).toContain('Member scans come from screens; this QR code is Web only, so no scan reaches it.');
    mount(addLayer(three(), 'qr').project, ['qr-4']);
    expect(root.textContent).not.toContain('no scan reaches it');
  });
});

describe('member scans, one per shape (final review)', () => {
  const ok = <T,>(r: T | { error: string }): T => { if (r && typeof r === 'object' && 'error' in r) throw new Error(r.error); return r as T; };
  const scans = () => store.state.creative.events.filter(e => e.type === 'scanned');

  test("a second QR code can turn on its own member scan when the two never play together, and is refused when they do", () => {
    let p = addLayer(addLayer(three(), 'qr').project, 'qr').project;
    p = ok(setMemberScan(p, 'qr-4', true)).project;
    mount(p, ['qr-5']);
    $<HTMLButtonElement>('[data-action="add-scan-message"]').click();
    expect(refused).toEqual([expect.stringMatching(/already replies to member scans$/)]);
    expect(scans()).toHaveLength(1);
    p = ok(setOrientation(ok(setOrientation(p, 'qr-4', 'landscape')), 'qr-5', 'portrait'));
    mount(p, ['qr-5']);
    $<HTMLButtonElement>('[data-action="add-scan-message"]').click();
    expect(scans().map(e => e.type === 'scanned' && e.qr)).toEqual(['qr-4', 'qr-5']);
  });

  test('binding a QR code into a member-scan clash is refused on the field', () => {
    let p = addLayer(addLayer(three(), 'qr').project, 'qr').project;
    p = ok(setOrientation(ok(setOrientation(p, 'qr-4', 'landscape')), 'qr-5', 'portrait'));
    p = ok(setMemberScan(ok(setMemberScan(p, 'qr-4', true)).project, 'qr-5', true)).project;
    const pause = ok(addEvent(p, 'pause', 10));
    mount(pause.project, ['qr-5']);
    change('timing', pause.id);
    expect(errorOf('timing')).toMatch(/already replies to member scans$/);
    expect(store.version).toBe(0);
  });
});

test("a layer's panel keeps the ad's settings, folded, last, one heading each", () => {
  mount(three(), ['box-2']);
  const ad = [...root.querySelectorAll<HTMLDetailsElement>('.properties details.props')].at(-2)!; // the last is its Text variables
  expect([ad.querySelector('summary')!.textContent!.trim(), ad.open]).toEqual(['Ad settings', false]);
  change('ad-click', 'https://shop.example/x');
  expect(store.state.clickThrough).toBe('https://shop.example/x');
  expect(store.state.creative.layers.length).toBe(3);
  show({ selection: [] });
  expect([...root.querySelectorAll('.properties h2, .properties summary')].map(e => e.textContent!.trim())).toEqual(['Ad settings', 'Text variables']); // no second 'Ad settings'
});

test('the Ad panel edits the ad', () => {
  mount(emptyProject());
  const vars = () => root.querySelector<HTMLDetailsElement>('details:has([data-field="ad-variables"])')!.open;
  expect(vars()).toBe(false); // none yet: folded
  change('ad-click', ' https://shop.example/x ');
  change('ad-variables', 'price = ¥980\nstore=Shibuya');
  change('ad-answers', 'https://a.example/?c={card}&v={choice}');
  expect(store.state).toMatchObject({ clickThrough: 'https://shop.example/x', variables: { price: '¥980', store: 'Shibuya' }, answers: 'https://a.example/?c={card}&v={choice}' });
  expect(vars()).toBe(true); // it has some: shown
  const v = store.version;
  change('ad-variables', 'oops');
  expect(errorOf('ad-variables')).toBe('Line 1: write name = value');
  expect(store.version).toBe(v);
  expect(store.state.variables).toEqual({ price: '¥980', store: 'Shibuya' });
  change('ad-click', 'nope');
  expect(errorOf('ad-click')).toMatch(/http/);
  expect(field('ad-click').value).toBe('nope'); // kept as typed, to fix
  expect(store.state.clickThrough).toBe('https://shop.example/x');
  change('ad-click', 'shop.example/y');
  expect(store.state.clickThrough).toBe('https://shop.example/y');
  expect(root.querySelector('[data-field="ad-qr"]')).toBeNull(); // no QR layer: no field
  document.body.innerHTML = '';
  mount(addLayer(emptyProject(), 'qr').project);
  change('ad-qr', 'http://q.example/');
  expect(errorOf('ad-qr')).toMatch(/https/);
  expect('qr' in store.state).toBe(false);
  change('ad-qr', ' https://q.example/scan ');
  expect(store.state.qr).toBe('https://q.example/scan');
  change('ad-qr', '');
  expect('qr' in store.state).toBe(false);
  expect(root.querySelector('[data-field="ad-layer-click"]')).toBeNull(); // no clickable layer: no field
  document.body.innerHTML = '';
  const box = addLayer(emptyProject(), 'box');
  mount(updateLayer(box.project, box.id, l => ({ ...l, click: {} })));
  change('ad-layer-click', 'https://c.example/tap');
  expect(store.state.click).toBe('https://c.example/tap');
  change('ad-layer-click', 'http://c.example/');
  expect(errorOf('ad-layer-click')).toMatch(/https/);
});

test('a layer’s enter and exit take its 切り替え, in seconds', () => {
  mount(three(), ['box-2']);
  expect(field('transition').value).toBe('0.3'); // absent: the default
  change('transition', '1.2');
  expect(layer('box-2').transition).toBe(1.2);
  change('transition', '5');
  expect(layer('box-2').transition).toBe(1.2); // out of range: kept, with a message
  expect(errorOf('transition')).toMatch(/3/);
});

test('rise and stamp are offered for 登場 and 退場', () => {
  mount(three(), ['box-2']);
  for (const f of ['enter', 'exit']) expect([...field<HTMLSelectElement>(f).options].map(o => o.value)).toEqual(expect.arrayContaining(['rise', 'stamp']));
  change('enter', 'stamp');
  expect(layer('box-2').enter).toBe('stamp');
});

test('a contained image: W sets H to the picture shape, H sets W; Contain packs the rectangle to it', () => {
  const r = addLayer(three(), 'image', { src: 'assets/pic.png', width: 100, height: 100 });
  shapes = { 'assets/pic.png': 2 };
  mount(setBox(r.project, r.id, { x: 10, y: 10, width: 100, height: 100 }), [r.id]);
  change('width', '300');
  expect(layer(r.id).box).toMatchObject({ x: 10, y: 10, width: 300, height: 150 });
  change('height', '50');
  expect(layer(r.id).box).toMatchObject({ width: 100, height: 50 });
  change('fit', 'fill');
  change('width', '200');
  expect(layer(r.id).box).toMatchObject({ width: 200, height: 50 }); // filled: free
  change('fit', 'contain');
  expect(layer(r.id).box).toMatchObject({ x: 60, y: 10, width: 100, height: 50 }); // packed around its centre
  shapes = {};
});

test('a picture whose shape becomes known after the panel was drawn: W still keeps it', () => {
  const r = addLayer(three(), 'image', { src: 'assets/late.png', width: 100, height: 100 });
  shapes = {};
  mount(setBox(r.project, r.id, { x: 10, y: 10, width: 100, height: 100 }), [r.id]);
  shapes = { 'assets/late.png': 2 }; // loaded after the panel was drawn, nothing drawn since
  change('width', '300');
  expect(layer(r.id).box).toMatchObject({ width: 300, height: 150 });
  shapes = {};
});

test('rotation', () => {
  mount(three(), ['box-2']);
  expect(field('rotate').value).toBe('0');
  change('rotate', '30');
  expect(layer('box-2').rotate).toBe(30);
  change('rotate', '270');
  expect(layer('box-2').rotate).toBe(-90); // wrapped into −180..180
  change('rotate', '0');
  expect('rotate' in layer('box-2')).toBe(false);
});
