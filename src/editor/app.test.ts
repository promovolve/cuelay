// @vitest-environment happy-dom
import { mountApp, type AppDeps } from './app';
import { addLayer } from './actions';
import { emptyProject, parseProject, serializeProject, type Project } from '../project/project';

type App = ReturnType<typeof mountApp>;
let root: HTMLElement;
let app: App;
const downloads: [name: string, text: string][] = [];

function mount(deps: AppDeps = {}): App {
  root = document.body.appendChild(document.createElement('div'));
  app = mountApp(root, { download: (name, text) => { downloads.push([name, text]); }, ...deps });
  return app;
}
afterEach(() => { app.destroy(); root.remove(); downloads.length = 0; });

const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const click = (action: string) => $(`[data-action="${action}"]`).click();
const key = (key: string, o: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
const change = (sel: string, value: string) => { const i = $<HTMLInputElement>(sel); i.value = value; i.dispatchEvent(new Event('change', { bubbles: true })); };
const fileOf = (text: string, name = 'p.cuelay') => new File([text], name);
const layers = () => app.store.state.creative.layers;
function twoLayers(): Project {
  let p = { ...emptyProject(), name: 'Two' };
  p = addLayer(p, 'text').project;
  return addLayer(p, 'box').project;
}

test('renders the shell', () => {
  mount();
  for (const a of ['new', 'open', 'save', 'undo', 'redo', 'add-text', 'add-box', 'add-image', 'reference-file']) {
    expect($(`button[data-action="${a}"]`), a).not.toBeNull();
  }
  expect($<HTMLInputElement>('[data-field="name"]').value).toBe('Untitled');
  expect($('[data-field="reference-url"]')).not.toBeNull();
  expect([...$<HTMLSelectElement>('[data-field="frame"]').options].map(o => o.value)).toEqual(['design', 'small', 'large', 'fullscreen', 'vertical']);
  const playhead = $<HTMLInputElement>('[data-field="playhead"]');
  expect([playhead.type, playhead.min, playhead.max, playhead.step]).toEqual(['range', '0', '30', '0.1']);
  expect(root.querySelectorAll('.columns > *').length).toBe(3);
  expect($<HTMLButtonElement>('[data-action="undo"]').disabled).toBe(true);
  expect(app.ui()).toEqual({ selection: [], time: 0, frame: 'design' });
});

test('save downloads the project', () => {
  mount();
  click('add-text');
  click('save');
  expect(downloads.length).toBe(1);
  expect(downloads[0][0]).toBe('Untitled.cuelay');
  expect(parseProject(downloads[0][1])).toEqual(app.store.state);
});

test('open replaces the project and history', async () => {
  mount({ pickFile: async () => fileOf(serializeProject(twoLayers())) });
  click('open');
  await vi.waitFor(() => expect(layers().length).toBe(2));
  expect(app.store.state).toEqual(twoLayers());
  expect(app.store.canUndo).toBe(false);
  expect($<HTMLInputElement>('[data-field="name"]').value).toBe('Two');
});

test('a failed open keeps the project', async () => {
  mount({ pickFile: async () => fileOf('{}') });
  click('add-box');
  const before = app.store.state;
  click('open');
  await vi.waitFor(() => expect(app.ui().error).toMatch(/version/));
  expect(app.store.state).toBe(before);
  expect(app.store.canUndo).toBe(true);
  expect($('[role="alert"]').textContent).toMatch(/version/);
});

test('a cancelled open changes nothing', async () => {
  const pickFile = vi.fn(async () => null);
  mount({ pickFile });
  click('add-box');
  const before = app.store.state;
  click('open');
  await vi.waitFor(() => expect(pickFile).toHaveBeenCalledWith('.cuelay,application/json'));
  expect(app.store.state).toBe(before);
  expect(app.ui().error).toBeUndefined();
});

test('open and new ask before discarding unsaved changes', async () => {
  const confirm = vi.fn(() => false);
  mount({ pickFile: async () => fileOf(serializeProject(twoLayers())), confirm });
  click('add-box');
  click('open');
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  click('new');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(layers().length).toBe(1);
  confirm.mockReturnValue(true);
  click('new');
  expect(app.store.state).toEqual(emptyProject());
  expect(app.store.canUndo).toBe(false);
  click('new'); // nothing unsaved: no question
  expect(confirm).toHaveBeenCalledTimes(3);
});

test('adding a layer selects it; the name field renames the project', () => {
  mount();
  click('add-text');
  click('add-box');
  expect(layers().map(l => l.id)).toEqual(['text-1', 'box-2']);
  expect(app.ui().selection).toEqual(['box-2']);
  change('[data-field="name"]', 'Spring');
  expect(app.store.state.name).toBe('Spring');
  click('save');
  expect(downloads[0][0]).toBe('Spring.cuelay');
});

test('shortcuts', () => {
  mount();
  click('add-box');
  const x = layers()[0].box.x;
  key('z', { metaKey: true });
  expect(layers().length).toBe(0);
  expect(app.ui().selection).toEqual([]); // a selection never names a layer that is gone
  key('z', { metaKey: true, shiftKey: true });
  expect(layers().length).toBe(1);
  key('Z', { ctrlKey: true, shiftKey: true }); // nothing to redo
  click('undo'); click('redo');
  expect(layers().length).toBe(1);

  click('add-box'); // box-2, selected
  const steps = app.store.version;
  key('ArrowRight');
  key('ArrowDown', { shiftKey: true });
  expect(layers()[1].box).toMatchObject({ x: x + 1, y: layers()[0].box.y + 10 });
  expect(app.store.version).toBe(steps + 2);
  key('z', { ctrlKey: true });
  expect(layers()[1].box).toMatchObject({ x: x + 1, y: layers()[0].box.y }); // each press is its own step

  key('d', { metaKey: true });
  expect(layers().map(l => l.id)).toEqual(['box-1', 'box-2', 'box-3']);
  expect(app.ui().selection).toEqual(['box-3']);

  const before = app.store.state;
  const input = $<HTMLInputElement>('[data-field="name"]');
  for (const k of ['Delete', 'Backspace', 'ArrowLeft']) key(k, {}, input);
  key('z', { metaKey: true }, input);
  key('ArrowLeft', {}, $('[data-field="frame"]'));
  expect(app.store.state).toBe(before); // ignored while a field has focus

  key('Delete');
  expect(layers().map(l => l.id)).toEqual(['box-1', 'box-2']);
  click('add-box');
  key('Backspace');
  expect(layers().map(l => l.id)).toEqual(['box-1', 'box-2']);
  expect(app.ui().selection).toEqual([]);
  const v = app.store.version;
  key('Delete'); key('ArrowLeft'); key('d', { metaKey: true }); // nothing selected: no empty undo steps
  expect(app.store.version).toBe(v);
});

test('warns before leaving with unsaved changes', () => {
  mount();
  const leave = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  expect(leave()).toBe(false);
  click('add-text');
  expect(leave()).toBe(true);
  click('save');
  expect(leave()).toBe(false);
  key('ArrowLeft');
  expect(leave()).toBe(true);
});

test('playhead and frame size are ui state, not undo steps', () => {
  mount();
  const playhead = $<HTMLInputElement>('[data-field="playhead"]');
  playhead.value = '12.5';
  playhead.dispatchEvent(new Event('input', { bubbles: true }));
  const frame = $<HTMLSelectElement>('[data-field="frame"]');
  frame.value = 'vertical';
  frame.dispatchEvent(new Event('change', { bubbles: true }));
  expect(app.ui()).toMatchObject({ time: 12.5, frame: 'vertical' });
  expect(app.store.canUndo).toBe(false);
  expect(app.store.version).toBe(0);
});

describe('reference video', () => {
  const probeVideo = vi.fn(async () => ({ width: 1280, height: 720, duration: 20 }));
  beforeEach(() => { probeVideo.mockClear(); });

  test('by url: sets the frame and duration in one undo step', async () => {
    mount({ probeVideo });
    click('add-text');
    change('[data-field="reference-url"]', 'https://cdn.example/ads/spring.mp4?x=1');
    await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
    expect(probeVideo).toHaveBeenCalledWith('https://cdn.example/ads/spring.mp4?x=1');
    expect(app.store.state.reference).toEqual({ name: 'spring.mp4', width: 1280, height: 720, duration: 20, url: 'https://cdn.example/ads/spring.mp4?x=1' });
    expect(app.store.state.creative).toMatchObject({ frame: { width: 1280, height: 720 }, duration: 20 });
    expect($<HTMLInputElement>('[data-field="playhead"]').max).toBe('20');
    app.store.undo();
    expect(app.store.state.reference).toBeNull();
  });

  test('a url that is not http(s) is refused', async () => {
    mount({ probeVideo });
    change('[data-field="reference-url"]', 'javascript:alert(1)');
    await vi.waitFor(() => expect(app.ui().error).toMatch(/http/));
    expect(probeVideo).not.toHaveBeenCalled();
    expect(app.store.state.reference).toBeNull();
  });

  test('a video that does not load is reported and changes nothing', async () => {
    mount({ probeVideo: async () => { throw new Error('the video could not be loaded'); } });
    change('[data-field="reference-url"]', 'https://cdn.example/missing.mp4');
    await vi.waitFor(() => expect(app.ui().error).toMatch(/could not be loaded/));
    expect(app.store.version).toBe(0);
  });

  test('a local file is referenced by name, and picking it again after open is not a change', async () => {
    const file = new File(['x'], 'local.mp4', { type: 'video/mp4' });
    mount({ probeVideo, pickFile: async () => file });
    click('reference-file');
    await vi.waitFor(() => expect(app.store.state.reference).toEqual({ name: 'local.mp4', width: 1280, height: 720, duration: 20 }));
    expect(root.textContent).not.toMatch(/again/);
    click('save');
    const saved = downloads[0][1];
    app.destroy(); root.remove();

    let next: File = fileOf(saved);
    mount({ probeVideo, pickFile: async () => next });
    click('open');
    await vi.waitFor(() => expect(app.store.state.reference?.name).toBe('local.mp4'));
    expect($('.toolbar').textContent).toMatch(/local\.mp4.*again/); // the file itself is not in the project
    const v = app.store.version;
    next = file;
    click('reference-file');
    await vi.waitFor(() => expect($('.toolbar').textContent).not.toMatch(/again/));
    expect(app.store.version).toBe(v);
  });

  test('the playhead stays inside a shorter video', async () => {
    mount({ probeVideo });
    const playhead = $<HTMLInputElement>('[data-field="playhead"]');
    playhead.value = '28';
    playhead.dispatchEvent(new Event('input', { bubbles: true }));
    change('[data-field="reference-url"]', 'https://cdn.example/a.mp4');
    await vi.waitFor(() => expect(app.store.state.creative.duration).toBe(20));
    expect(app.ui().time).toBe(20);
  });
});

test('the canvas is mounted in the centre column and follows the project and the ui', () => {
  mount();
  click('add-box');
  const layer = () => $('.columns > .canvas .cuelay-stage [data-layer="box-1"]');
  expect(layer()).not.toBeNull();
  expect($('.canvas .cuelay-outline')).not.toBeNull(); // the new layer is selected
  const b = layers()[0].box;
  const at = (type: string, x: number, y: number) => $('.cuelay-frame').dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  at('pointerdown', 5, 5); at('pointerup', 5, 5);
  expect(app.ui().selection).toEqual([]);
  expect($('.canvas .cuelay-outline')).toBeNull();
  at('pointerdown', b.x + 1, b.y + 1); at('pointermove', b.x + 31, b.y + 1); at('pointerup', b.x + 31, b.y + 1);
  expect(app.ui().selection).toEqual(['box-1']);
  expect(layers()[0].box.x).toBe(b.x + 30);
  expect(layer().style.left).toBe(`${b.x + 30}px`);
  key('z', { metaKey: true }); // undoes the drag, not the layer
  expect(layers()[0].box.x).toBe(b.x);

  const frame = $<HTMLSelectElement>('[data-field="frame"]');
  frame.value = 'small';
  frame.dispatchEvent(new Event('change', { bubbles: true }));
  expect($('.cuelay-frame').style.width).toBe('320px');
  app.destroy();
  expect(document.querySelector('.cuelay-frame')).toBeNull();
});

test('an edit still in a field is committed before leaving', () => {
  mount();
  click('add-text');
  click('save');
  const text = $<HTMLTextAreaElement>('[data-field="text"]');
  text.focus();
  text.value = 'Typed, not blurred';
  // Browsers fire change on blur after typing; the stand-in does that here.
  text.addEventListener('blur', () => text.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  expect(layers()[0].content).toMatchObject({ text: 'Typed, not blurred' });
  expect(e.defaultPrevented).toBe(true);
  expect((e as BeforeUnloadEvent).returnValue).toBe('');
});

test('destroy stops listening', () => {
  mount();
  click('add-box');
  const before = app.store.state;
  app.destroy();
  key('Delete');
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  expect(app.store.state).toBe(before);
  expect(e.defaultPrevented).toBe(false);
  expect(root.children.length).toBe(0);
});

const pointer = (type: string, target: Element, x = 0, o: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 5, bubbles: true, cancelable: true, pointerId: 1, button: 0, ...o }));
const press = (sel: string) => { pointer('pointerdown', $(sel)); pointer('pointerup', $('.timeline')); };
const events = () => app.store.state.creative.events;

test('the timeline is a full-width row under the columns', () => {
  mount();
  click('add-box');
  expect($('.columns').nextElementSibling).toBe($('.timeline-row'));
  expect($('.timeline-row [data-bar="box-1"]')).not.toBeNull();
  app.destroy();
  expect(root.childElementCount).toBe(0);
  mount();
});

test('selecting an event clears the layer selection and back; Delete removes the event; undo restores it', () => {
  mount();
  click('add-box');
  change('[data-field="add-event"]', 'pause');
  expect(app.ui()).toMatchObject({ selection: [], event: 'pause-1' });
  press('[data-bar="box-1"]');
  expect(app.ui()).toMatchObject({ selection: ['box-1'], event: undefined });
  press('[data-event="pause-1"]');
  expect(app.ui()).toMatchObject({ selection: [], event: 'pause-1' });
  $<HTMLElement>('.layers-list [data-layer="box-1"]').click();
  expect(app.ui()).toMatchObject({ selection: ['box-1'], event: undefined });
  press('[data-event="pause-1"]');

  key('Delete');
  expect(events()).toEqual([]);
  expect(layers()).toHaveLength(1);
  expect(app.ui().event).toBeUndefined();
  expect($('[data-event]')).toBeNull();
  click('undo');
  expect(events().map(e => e.id)).toEqual(['pause-1']);
  expect(layers()).toHaveLength(1);

  press('[data-event="pause-1"]');
  click('undo'); // the event was added in this step: it is gone, and so is its selection
  expect(app.ui().event).toBeUndefined();
});

test('add card, add marquee, add event at the playhead; an overlapping event shows an error', () => {
  mount();
  click('add-card');
  expect(app.ui().selection).toEqual(['card-1']);
  click('add-marquee');
  expect(app.ui().selection).toEqual(['marquee-2']);
  expect(layers().map(l => l.content.kind)).toEqual(['card', 'marquee']);

  const add = $<HTMLSelectElement>('[data-field="add-event"]');
  expect([...add.options].map(o => o.value)).toEqual(['', 'shrink', 'pause', 'mute', 'fullscreen', 'extend']);
  const playhead = $<HTMLInputElement>('[data-field="playhead"]');
  playhead.value = '4';
  playhead.dispatchEvent(new Event('input', { bubbles: true }));
  change('[data-field="add-event"]', 'pause');
  expect(events()).toEqual([{ id: 'pause-1', type: 'pause', at: 4, duration: 3, fallback: 'showAnyway' }]);
  expect(add.value).toBe('');
  expect(app.ui().event).toBe('pause-1');

  playhead.value = '5';
  playhead.dispatchEvent(new Event('input', { bubbles: true }));
  const before = app.store.state;
  change('[data-field="add-event"]', 'pause');
  expect(app.store.state).toBe(before);
  expect($('[role="alert"]').textContent).toMatch(/Overlaps the pause at 4\.0–7\.0 s/);
  expect(add.value).toBe('');
  change('[data-field="add-event"]', 'shrink');
  expect(events().map(e => e.id)).toEqual(['pause-1', 'shrink-2']);
  expect(app.ui().error).toBeUndefined();
});

test('preview needs a reference video, locks editing while on, and ends on exit', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  const preview = () => $<HTMLButtonElement>('[data-action="preview"]');
  const inert = () => ['.layers', '.properties', '.timeline-row'].map(sel => $(sel).hasAttribute('inert'));
  expect(preview().disabled).toBe(true);
  expect(preview().title).toBe('Set a reference video to preview');
  preview().click();
  expect(app.ui().preview).toBeFalsy();

  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('add-box');
  expect(preview().disabled).toBe(false);
  expect(preview().title).toBe('');
  expect(inert()).toEqual([false, false, false]);

  click('preview');
  expect(app.ui().preview).toBe(true);
  expect($('.canvas .cuelay-preview video').getAttribute('src')).toBe('https://cdn.example/v.mp4');
  expect(inert()).toEqual([true, true, true]);
  expect($('.preview-log')).not.toBeNull();
  await vi.waitFor(() => expect($('.canvas .cuelay-preview [data-layer="box-1"]')).not.toBeNull());
  key('Delete'); // shortcuts are off: box-1 is selected, and stays
  key('z', { metaKey: true });
  expect(layers()).toHaveLength(1);
  // The editing canvas takes no presses while the preview covers it.
  $('.canvas').dispatchEvent(new PointerEvent('pointerdown', { clientX: 5, clientY: 5, bubbles: true, pointerId: 1, button: 0 }));
  expect(app.ui().selection).toEqual(['box-1']);

  click('preview');
  expect(app.ui().preview).toBe(false);
  expect($('.cuelay-preview')).toBeNull();
  expect(inert()).toEqual([false, false, false]);
  expect($('.preview-log')).toBeNull();

  click('preview');
  click('add-text'); // any change to the project ends the preview
  expect(app.ui().preview).toBe(false);
  expect($('.cuelay-preview')).toBeNull();
  expect(layers()).toHaveLength(2);

  click('preview');
  app.destroy();
  expect(root.querySelector('.cuelay-preview')).toBeNull();
  vi.restoreAllMocks();
  mount();
});

test('the refusing-player switch reaches the preview, and the log shows what the player did', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  change('[data-field="add-event"]', 'extend'); // asked for as soon as the ad starts
  const refuse = $<HTMLInputElement>('[data-field="refuse"]');
  refuse.checked = true;
  refuse.dispatchEvent(new Event('change', { bubbles: true }));
  click('preview');
  await vi.waitFor(() => expect($('.preview-log').textContent).toMatch(/refused extend extend-1/));
  expect($('.preview-log').textContent).not.toMatch(/granted/);
  click('preview');
  refuse.checked = false;
  refuse.dispatchEvent(new Event('change', { bubbles: true }));
  click('preview');
  await vi.waitFor(() => expect($('.preview-log').textContent).toMatch(/granted requestChangeAdDuration/));
  expect($('.preview-log').textContent).not.toMatch(/refused/); // a new preview, a new log
  click('preview');
  vi.restoreAllMocks();
});
