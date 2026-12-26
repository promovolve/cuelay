// @vitest-environment happy-dom
import '../qr/main';
import { AUTOSAVE_RETRY_MS, mountApp, type AppDeps, type SavedTemplate } from './app';
import { parseCreative, type Layer } from '../creative/creative';
import { addAsset, addLayer, addScrim, addTag, refit, scrimOf, setPlacement, toggleLocked } from './actions';
import { tagClickThrough } from '../vast/tag';
import { readZip } from '../export/zip-fixture';
import type { Subset } from '../fonts/subset';
import { emptyProject, parseProject, serializeProject, SLIDE_FRAMES, type Project } from '../project/project';
import { setSlideColor, slidesKey, startSaved, startSlides, templateOf, type SlideTemplate } from './slides';
import { plainSnapshot } from '../vast/fixtures';
import { FetchError, type snapshot, type Snapshot } from '../vast/snapshot';
import { VastError } from '../vast/vast';

type App = ReturnType<typeof mountApp>;
let root: HTMLElement;
let app: App;
const downloads: [name: string, data: string | Uint8Array, type?: string][] = [];

function mount(deps: AppDeps = {}): App {
  root = document.body.appendChild(document.createElement('div'));
  // Every file counts as saved here unless a test brings its own `known`: opening is then not reviewed.
  app = mountApp(root, { download: (name, data, type) => { downloads.push([name, data, type]); }, known: { has: () => true, add: () => {} }, ...deps });
  return app;
}
/** The files "this browser" saved, starting with none. */
function knownStub() {
  const hashes = new Set<string>();
  return { has: (h: string) => hashes.has(h), add: vi.fn((h: string) => { hashes.add(h); }) };
}
afterEach(() => { app.destroy(); root.remove(); downloads.length = 0; });

const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const click = (action: string) => $(`[data-action="${action}"]`).click();
const key = (key: string, o: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
/** Adds a Player event at the playhead, from the Player row's menu. */
/** Add › Player event › `type`: the Add menu shows the kinds in place of the layers. */
const addEvent = (type: string) => $<HTMLButtonElement>(`[data-add-event="${type}"]`).click();
const change = (sel: string, value: string) => { const i = $<HTMLInputElement>(sel); i.value = value; i.dispatchEvent(new Event('change', { bubbles: true })); };
const fileOf = (text: string, name = 'p.cuelay') => new File([text], name);
const layers = () => app.store.state.creative.layers;
/** A press on the timeline's ruler at `t` s. happy-dom lays nothing out: the track is 600 px from x = 0. */
const seek = (t: number) => {
  const x = (t * 600) / app.store.state.creative.duration;
  $('[data-ruler]').dispatchEvent(new PointerEvent('pointerdown', { clientX: x, bubbles: true, pointerId: 1, button: 0 }));
  $('.timeline').dispatchEvent(new PointerEvent('pointerup', { clientX: x, bubbles: true, pointerId: 1, button: 0 }));
};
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
  expect([...root.querySelectorAll<HTMLElement>('#menu-view [data-frame]')].map(o => o.dataset.frame)).toEqual(['design', 'small', 'large', 'fullscreen', 'vertical']);
  const playhead = $('[data-ruler]'); // the timeline's ruler is the playhead: no second slider in the toolbar
  expect([playhead.getAttribute('role'), playhead.getAttribute('aria-valuemin'), playhead.getAttribute('aria-valuemax')]).toEqual(['slider', '0', '30']);
  expect(root.querySelector('.toolbar input[type="range"]')).toBeNull();
  expect(root.querySelectorAll('.columns > aside, .columns > section').length).toBe(3);
  expect($<HTMLButtonElement>('[data-action="undo"]').disabled).toBe(true);
  expect(app.ui()).toEqual({ selection: [], time: 0, frame: 'design', place: 'web' });
});

test('Edit: undo, redo, duplicate, delete, deselect, each with its key at the right; no list of keys', () => {
  mount();
  expect($('[data-menu="edit"]').textContent!.trim()).toBe('Edit');
  expect([...root.querySelectorAll<HTMLElement>('#menu-edit > button')].map(b => [b.dataset.action, b.querySelector('span')!.textContent, b.querySelector('kbd')!.textContent!.replace(/Ctrl\+/, '⌘')])).toEqual([
    ['undo', 'Undo', '⌘Z'], ['redo', 'Redo', '⇧⌘Z'], ['duplicate', 'Duplicate', '⌘D'], ['delete', 'Delete', '⌫'], ['deselect', 'Deselect', 'Esc']]);
  expect(root.querySelector('.keys')).toBeNull();
  expect($<HTMLButtonElement>('#menu-edit [data-action="duplicate"]').disabled).toBe(true); // nothing selected
  click('add-box');
  click('duplicate');
  expect(layers().map(l => l.id)).toEqual(['box-1', 'box-2']);
  click('delete');
  click('deselect');
  expect([layers().map(l => l.id), app.ui().selection]).toEqual([['box-1'], []]);
});

test('the toolbar: menus for the file (Save in it), the video and the export; one Add group; File shows what is unsaved', () => {
  mount();
  /** The popover a menu button opens, and the actions and fields in it. */
  const menu = (name: string) => {
    const pop = $(`#${$(`.toolbar button[data-menu="${name}"]`).getAttribute('popovertarget')}`);
    expect(pop.hasAttribute('popover'), name).toBe(true);
    return [...pop.querySelectorAll<HTMLElement>('[data-action], [data-field]')].map(e => e.dataset.action ?? e.dataset.field);
  };
  expect(menu('file')).toEqual(['new', 'open', 'save']); // Save is part of File, with its key
  expect(menu('video')).toEqual(['reference-file', 'reference-url']);
  expect(menu('export')).toEqual(['base-url', 'export']);
  expect($('[data-action="save"] kbd').textContent).toMatch(/S$/);
  expect($('[data-menu="file"]').className).toBe(''); // the menu wears the unsaved dot, as Save does
  click('add-box');
  expect($('[data-menu="file"]').className).toBe('dirty');
  expect($('[data-menu="video"]').textContent!.trim()).toBe('Video');
  // Adding is the Layers menu: each kind with its icon and its name, a target big enough to hit
  expect($('[data-menu="add"]').textContent!.trim()).toBe('Layers');
  const add = $('#menu-add [role="group"][aria-label="Add a layer"]');
  expect([...add.querySelectorAll('button')].map(b => [b.dataset.action, b.getAttribute('aria-label'), b.textContent!.trim(), !!b.querySelector('svg')])).toEqual([
    ['add-text', 'Add text', 'Text', true], ['add-box', 'Add a box', 'Box', true], ['add-scrim', null, 'Scrim', true], ['add-image', 'Add an image', 'Image', true],
    ['add-card', 'Add a question', 'Question', true], ['add-marquee', 'Add a marquee', 'Marquee', true], ['add-qr', 'Add a QR code', 'QR code', true],
    ['add-line', null, 'Straight line', true], ['add-arrow', null, 'Arrow', true], ['add-oval', null, 'Oval', true], ['add-star', null, 'Star', true], ['add-bubble', null, 'Speech bubble', true],
  ]);
});

test('a QR code with no URL says so on the canvas, until it has one', async () => {
  mount();
  click('add-qr');
  expect($('.cuelay-stage-root .qr-missing').textContent).toBe('QR code: set a URL');
  app.store.commit(p => ({ ...p, clickThrough: 'https://brand.example/' }));
  await vi.waitFor(() => expect(root.querySelector('.qr-missing')).toBeNull());
});

test('an empty project asks for the reference video on the canvas', async () => {
  mount({ probeVideo: async () => ({ width: 1280, height: 720, duration: 20 }) });
  const start = () => root.querySelector('.canvas-start');
  expect(start()!.textContent).toMatch(/ad's video/i);
  change('[data-field="start-reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference?.url).toBe('https://cdn.example/v.mp4'));
  expect(start()).toBeNull();
  expect($('[data-menu="video"]').textContent!.trim()).toBe('Video'); // a category: the file is inside
  expect($('#menu-video [data-field="video-name"]').textContent).toBe('v.mp4');
  app.destroy(); root.remove();
  mount();
  click('add-box'); // something on the canvas: no longer empty
  expect(start()).toBeNull();
  // ...but still no video: a strip at the top asks for it, until there is one
  expect($('.canvas-need').textContent).toContain('No video yet');
  expect($('.canvas-need [data-action="need-reference-file"]')).not.toBeNull();
});

test('the font menu offers the curated fonts', () => {
  mount();
  click('add-text');
  const labels = [...$<HTMLSelectElement>('[data-field="family"]').options].map(o => o.textContent!.trim());
  expect(labels).toEqual(['Sans', 'Serif', 'Mono', 'Inter', 'Montserrat', 'Oswald', 'JetBrains Mono', 'Noto Sans JP']);
  change('[data-field="family"]', '"Noto Sans JP", "Hiragino Sans", sans-serif');
  expect(layers()[0].content).toMatchObject({ style: { family: '"Noto Sans JP", "Hiragino Sans", sans-serif' } });
});

test('save downloads the project', () => {
  mount();
  click('add-text');
  click('save');
  expect(downloads.length).toBe(1);
  expect(downloads[0][0]).toBe('Untitled.cuelay');
  expect(parseProject(downloads[0][1] as string)).toEqual(app.store.state);
  expect(downloads[0][2]).toBeUndefined(); // the default type: JSON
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

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
describe('a file from elsewhere', () => {
  const verification = (vendor: string) => `<Verification vendor="${vendor}"><JavaScriptResource apiFramework="omid">https://verify.example/v.js</JavaScriptResource></Verification>`;
  /** Two layers and one tag: a measurement script, an impression on dsp.example, a click to brand.example. */
  function foreign(vendor = 'acme'): Project {
    const s = plainSnapshot();
    s.m.impressions = ['https://dsp.example/imp'];
    s.m.verifications = [verification(vendor)];
    return addTag({ ...twoLayers(), name: 'Foreign' }, s).project;
  }
  const svgBytes = (inner: string, attrs = '') => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}<rect width="1" height="1"/></svg>`);
  const reviewed = () => vi.waitFor(() => expect($('.review'), app.ui().error).not.toBeNull());
  const reviewText = () => $('.review').textContent!.replace(/\s+/g, ' ');

  test('a file this browser did not save is reviewed before it opens', async () => {
    mount({ pickFile: async () => fileOf(serializeProject(foreign()), 'foreign.cuelay'), known: knownStub() });
    const before = app.store.state;
    click('open');
    await reviewed();
    expect($('.review[role="dialog"][aria-modal="true"]')).not.toBeNull();
    expect(reviewText()).toContain('Open foreign.cuelay?');
    expect(reviewText()).toContain('acme — https://verify.example/v.js');
    expect(reviewText()).toContain('dsp.example — impression');
    expect([...root.querySelectorAll('.review [data-section="clicks"] li')].map(li => li.textContent!.trim())).toEqual(['brand.example']);
    expect($('.review [data-section="removed"]')).toBeNull();
    expect(app.store.state).toBe(before);
    expect(document.activeElement).toBe($('[data-action="review-cancel"]'));
    for (const sel of ['.toolbar', '.columns', '.timeline-row']) expect($(sel).hasAttribute('inert'), sel).toBe(true);
    click('review-open');
    expect(app.store.state).toEqual(foreign());
    expect(app.store.canUndo).toBe(false);
    expect($('.review')).toBeNull();
    expect($('.toolbar').hasAttribute('inert')).toBe(false);
  });

  test('an empty section says None', async () => {
    mount({ pickFile: async () => fileOf(serializeProject(twoLayers())), known: knownStub() });
    click('open');
    await reviewed();
    for (const s of ['scripts', 'hosts', 'clicks']) expect($(`.review [data-section="${s}"]`).textContent, s).toContain('None');
  });

  test('cancel keeps the current project and its undo', async () => {
    const confirm = vi.fn(() => true);
    mount({ pickFile: async () => fileOf(serializeProject(foreign())), known: knownStub(), confirm });
    click('add-box');
    const before = app.store.state;
    click('open');
    await reviewed();
    key('z', { metaKey: true }); // the page behind the review takes no shortcuts
    expect(app.store.state).toBe(before);
    click('review-cancel');
    expect($('.review')).toBeNull();
    expect(app.store.state).toBe(before);
    expect(app.store.canUndo).toBe(true);
    expect($('[data-action="save"]').className).toBe('dirty'); // still unsaved
    expect(confirm).not.toHaveBeenCalled();
  });

  test('Escape cancels the review', async () => {
    mount({ pickFile: async () => fileOf(serializeProject(foreign())), known: knownStub() });
    const before = app.store.state;
    click('open');
    await reviewed();
    key('Escape');
    expect($('.review')).toBeNull();
    expect(app.store.state).toBe(before);
  });

  test('opening over unsaved changes still asks, and No keeps them', async () => {
    const confirm = vi.fn(() => false);
    mount({ pickFile: async () => fileOf(serializeProject(foreign())), known: knownStub(), confirm });
    click('add-box');
    const before = app.store.state;
    click('open');
    await reviewed();
    click('review-open');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect($('.review')).toBeNull();
    expect(app.store.state).toBe(before);
  });

  test('a file this browser saved opens without a review', async () => {
    const known = knownStub();
    let text = '';
    mount({ pickFile: async () => fileOf(text), known });
    click('add-text');
    click('save');
    text = downloads[0][1] as string;
    await vi.waitFor(() => expect(known.add).toHaveBeenCalledTimes(1));
    click('new');
    expect(layers().length).toBe(0);
    click('open');
    await vi.waitFor(() => expect(layers().length).toBe(1));
    expect($('.review')).toBeNull();
  });

  test('a saved file changed by hand is reviewed', async () => {
    const known = knownStub();
    let text = serializeProject(foreign());
    mount({ pickFile: async () => fileOf(text), known });
    click('open');
    await reviewed();
    click('review-open');
    click('save');
    text = downloads[0][1] as string;
    await vi.waitFor(() => expect(known.add).toHaveBeenCalledTimes(1));
    click('open');
    await vi.waitFor(() => expect(app.store.canUndo).toBe(false)); // its own save: straight in
    expect($('.review')).toBeNull();
    text = text.replace('https://dsp.example/imp', 'https://dsq.example/imp'); // one character, in a text editor
    expect(text).toContain('dsq.example');
    click('open');
    await reviewed();
    expect(reviewText()).toContain('dsq.example — impression');
  });

  test('SVG parts removed on open are listed and the cleaned bytes are loaded', async () => {
    const p = { ...foreign(), assets: { 'assets/b.svg': svgBytes('<script>x()</script>') } };
    // Even a file this browser saved: what the cleaner removes is always shown.
    mount({ pickFile: async () => fileOf(serializeProject(p)), known: { has: () => true, add: () => {} } });
    click('open');
    await reviewed();
    expect($('.review [data-section="removed"]').textContent).toContain('assets/b.svg: <script>');
    click('review-open');
    const svg = new TextDecoder().decode(app.store.state.assets['assets/b.svg']);
    expect(svg).not.toContain('script');
    expect(svg).toContain('<rect');
  });

  test('the review is text', async () => {
    mount({ pickFile: async () => fileOf(serializeProject(foreign('&lt;b&gt;v&lt;/b&gt;')), '<i>f</i>.cuelay'), known: knownStub() });
    click('open');
    await reviewed();
    expect(reviewText()).toContain('<b>v</b> — https://verify.example/v.js');
    expect(reviewText()).toContain('Open <i>f</i>.cuelay?');
    expect($('.review b')).toBeNull();
    expect($('.review i')).toBeNull();
  });

  describe('importing an image', () => {
    const importing = (file: File) => {
      mount({ pickFile: async () => file, imageSize: async () => ({ width: 10, height: 10 }) });
      click('add-image');
    };

    test('Removed from the SVG on import', async () => {
      importing(new File([svgBytes('', 'onload="x()"') as BlobPart], 'logo.svg', { type: 'image/svg+xml' }));
      await vi.waitFor(() => expect(layers().length).toBe(1));
      const [[path, bytes]] = Object.entries(app.store.state.assets);
      const svg = new TextDecoder().decode(bytes);
      expect(svg).not.toContain('onload');
      expect(svg).toContain('<rect');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
      expect(path).toBe(`assets/${[...digest.subarray(0, 4)].map(b => b.toString(16).padStart(2, '0')).join('')}.svg`);
      expect($('[role="alert"] span').textContent).toBe('logo.svg: removed onload');
    });

    test('a clean SVG is stored as it is, with no notice', async () => {
      const bytes = svgBytes('');
      importing(new File([bytes as BlobPart], 'logo.svg', { type: 'image/svg+xml' }));
      await vi.waitFor(() => expect(layers().length).toBe(1));
      expect(Object.values(app.store.state.assets)).toEqual([bytes]);
      expect($('[role="alert"]')).toBeNull();
    });

    test('an image the saved project could not hold is refused', async () => {
      // A GIF named .png: the browser shows it, but the project file would not open again.
      importing(new File(['GIF89a.......'], 'anim.png', { type: 'image/png' }));
      await vi.waitFor(() => expect(app.ui().error).toBe('anim.png is not a PNG, JPEG or WebP image.'));
      expect(app.store.version).toBe(0);
    });
  });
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

test('every toolbar control says what it is when hovered; the icon buttons are named for screen readers', () => {
  mount();
  // The bar itself, not the menus' insides: those are words already.
  const controls = [...root.querySelectorAll<HTMLElement>('.toolbar button, .toolbar select, .toolbar label.check')].filter(c => !c.closest('[popover]'));
  expect(controls.length).toBeGreaterThan(6);
  for (const c of controls) expect([c.dataset.action ?? c.dataset.field ?? c.textContent, c.title]).not.toContainEqual('');
  const icons = ['preview', 'restart-preview', 'preview-full-screen'].map(a => $(`.toolbar [data-action="${a}"]`));
  for (const b of icons) {
    expect(b.querySelector('svg')).not.toBeNull();
    // an icon, not a word; Preview, the one a first-timer looks for, says its word too
    expect(b.textContent!.trim()).toBe(b.dataset.action === 'preview' ? 'Preview' : '');
    expect(b.getAttribute('aria-label')).toBeTruthy();
  }
  expect(icons.map(b => b.getAttribute('aria-label'))).toEqual(['Preview', 'Preview from the start', 'Preview full screen']);
  expect($('.toolbar [data-action="add-qr"]').title).toBe('Add a QR code: scanning it opens the click-through');
  expect($('.toolbar [data-action="undo"] kbd').textContent).toMatch(/^(⌘|Ctrl\+)Z$/); // the key, at the item's right
  expect($('.toolbar [data-action="add-marquee"]').title).toBe('Add a marquee: text that scrolls across');
  expect($('.toolbar [data-action="save"] svg')).toBeNull(); // words where they carry meaning
});

test('zoom keys: Cmd or Ctrl with = and − step, 1 is 100%, 0 fits; not in a field, and not edits', () => {
  mount();
  const zoom = () => [$('.zoom-control [data-zoom="fit"]').textContent, $('.zoom-control [data-zoom="fit"]').hasAttribute('data-fit')];
  expect(zoom()).toEqual(['Web page · 100%', true]); // a canvas with no size fits at 100%; the place looked at beside it
  key('=', { metaKey: true });
  expect(zoom()).toEqual(['Web page · 150%', false]);
  key('+', { ctrlKey: true, shiftKey: true });
  key('-', { metaKey: true });
  expect(zoom()).toEqual(['Web page · 150%', false]);
  key('1', { ctrlKey: true });
  expect(zoom()).toEqual(['Web page · 100%', false]);
  key('0', { metaKey: true });
  expect(zoom()).toEqual(['Web page · 100%', true]);
  key('=', { metaKey: true }, $('[data-field="name"]')); // a field keeps its keys
  expect(zoom()).toEqual(['Web page · 100%', true]);
  $('[data-place="screen"]').click();
  expect(zoom()).toEqual(['Screen · 100%', true]);
  expect(app.store.version).toBe(0);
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

  click('add-box'); // box-2, selected, clear of box-1
  const steps = app.store.version, added = { ...layers()[1].box };
  key('ArrowRight');
  key('ArrowDown', { shiftKey: true });
  expect(layers()[1].box).toMatchObject({ x: added.x + 1, y: added.y + 10 });
  expect(app.store.version).toBe(steps + 2);
  const find = root.querySelector.bind(root);
  root.querySelector = ((q: string) => (q === ':popover-open' ? $('[popover]') : find(q))) as typeof root.querySelector;
  key('ArrowDown'); key('Backspace'); // a menu is open: its keys, not the layer's
  expect(app.store.version).toBe(steps + 2);
  expect(layers().length).toBe(2);
  root.querySelector = find;
  key('z', { ctrlKey: true });
  expect(layers()[1].box).toMatchObject({ x: added.x + 1, y: added.y }); // each press is its own step

  key('d', { metaKey: true });
  expect(layers().map(l => l.id)).toEqual(['box-1', 'box-2', 'box-3']);
  expect(app.ui().selection).toEqual(['box-3']);
  key('Escape');
  expect(app.ui().selection).toEqual([]); // nothing selected; not an edit
  expect(layers()).toHaveLength(3);
  $('.layers [data-layer="box-3"]').click();
  expect(app.ui().selection).toEqual(['box-3']);

  const before = app.store.state;
  const input = $<HTMLInputElement>('[data-field="name"]');
  for (const k of ['Delete', 'Backspace', 'ArrowLeft']) key(k, {}, input);
  key('z', { metaKey: true }, input);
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

describe('groups', () => {
  const row = (id: string) => $(`.layers [data-layer="${id}"]`);
  const shiftClick = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  const order = () => layers().map(l => l.id);
  const groups = () => app.store.state.groups;
  /** text-1, box-2, box-3 (bottom to top), box-3 selected. */
  function three(): void {
    mount();
    click('add-text'); click('add-box'); click('add-box');
  }

  test('a link a box could not keep is said in the banner, after the change', () => {
    mount();
    click('add-box'); click('add-text'); // box-1, text-2 selected
    app.store.commit(p => ({ ...p, creative: { ...p.creative, layers: p.creative.layers.map(l => ({ ...l, click: { url: `https://${l.id}.example/` } })) } }));
    const shown = $<HTMLSelectElement>('[data-field="timing"]');
    shown.value = 'box:box-1';
    shown.dispatchEvent(new Event('change', { bubbles: true }));
    expect(layers().find(l => l.id === 'text-2')!.inBox).toBe('box-1');
    expect($('[role="alert"]').textContent).toMatch(/Its link \(https:\/\/text-2\.example\/\) was dropped: Box 1 already opens a page\./);
    app.store.undo();
    expect(root.querySelector('[role="alert"]')).toBeNull(); // gone with the change it was about
  });

  test('a Group the panel refuses is explained in the banner', () => {
    three();
    shiftClick(row('box-2'));
    click('group');
    expect(groups()).toEqual([{ id: 'group-1', name: 'Group 1', layers: ['box-2', 'box-3'] }]);
    expect(app.ui().selection).toEqual(['box-3', 'box-2']);
    row('text-1').click();
    shiftClick(row('box-2'));
    const steps = app.store.version;
    click('group');
    expect($('[role="alert"]').textContent).toMatch(/groups don't nest/);
    expect(app.store.version).toBe(steps);
  });

  test('Cmd+G groups the selection', () => {
    three();
    shiftClick(row('box-2'));
    const steps = app.store.version;
    expect(key('g', { metaKey: true })).toBe(false); // prevented: the browser's "find next"
    expect(groups()).toEqual([{ id: 'group-1', name: 'Group 1', layers: ['box-2', 'box-3'] }]);
    expect(app.ui().selection).toEqual(['box-3', 'box-2']);
    expect(app.store.version).toBe(steps + 1);
    expect($('.layers [data-group="group-1"]').getAttribute('aria-selected')).toBe('true');

    key('z', { metaKey: true });
    expect(groups()).toEqual([]);
    expect(key('g', { ctrlKey: true })).toBe(false);
    expect(groups().length).toBe(1);

    row('text-1').click();
    const v = app.store.version;
    expect(key('g', { metaKey: true })).toBe(false);
    expect($('[role="alert"]').textContent).toMatch(/Select two or more layers to group/);
    expect(app.store.version).toBe(v);
  });

  test('Shift+Cmd+G ungroups every group the selection touches', () => {
    three();
    click('add-box'); // box-4
    shiftClick(row('box-3'));
    key('g', { metaKey: true });
    row('text-1').click();
    shiftClick(row('box-2'));
    key('g', { ctrlKey: true });
    expect(groups().map(g => g.layers)).toEqual([['box-3', 'box-4'], ['text-1', 'box-2']]);

    row('box-2').click();
    shiftClick(row('box-3'));
    const steps = app.store.version;
    expect(key('G', { metaKey: true, shiftKey: true })).toBe(false);
    expect(groups()).toEqual([]);
    expect(order()).toEqual(['text-1', 'box-2', 'box-3', 'box-4']);
    expect(app.store.version).toBe(steps + 1);
    key('G', { ctrlKey: true, shiftKey: true }); // no group left: no empty undo step
    expect(app.store.version).toBe(steps + 1);
    key('z', { metaKey: true });
    expect(groups().length).toBe(2);
  });

  test('Cmd+D with a group selected makes a second group of the copies', () => {
    three();
    shiftClick(row('box-2'));
    key('g', { metaKey: true });
    $('.layers [data-group="group-1"]').click();
    key('d', { metaKey: true });
    expect(groups().map(g => g.name)).toEqual(['Group 1', 'Group 1 copy']);
    expect([...app.ui().selection].sort()).toEqual([...groups()[1].layers].sort()); // the copies are selected
    expect(root.querySelectorAll('.layers [data-group]')).toHaveLength(2);
  });

  test('Delete with a group selected removes its layers and the group', () => {
    three();
    shiftClick(row('box-2'));
    key('g', { metaKey: true });
    row('text-1').click();
    $('.layers [data-group="group-1"]').click();
    expect(app.ui().selection).toEqual(['box-3', 'box-2']);
    key('Delete');
    expect(order()).toEqual(['text-1']);
    expect(groups()).toEqual([]);
    expect(root.querySelector('.layers [data-group]')).toBeNull();
    expect(parseProject(serializeProject(app.store.state))).toEqual(app.store.state);
  });
});

describe('dropped files', () => {
  // A 1×1 transparent PNG, and a GIF's first bytes.
  const png = (name = 'logo.png') => new File([PNG as BlobPart], name, { type: 'image/png' });
  const imageSize = async () => ({ width: 200, height: 100 });
  /** A drop of `files` at a point in the window; the frame sits at 0,0 at 1:1 in this DOM. */
  function drop(files: File[], clientX = 0, clientY = 0): Event {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperties(e, { dataTransfer: { value: { types: ['Files'], files, dropEffect: 'none' } }, clientX: { value: clientX }, clientY: { value: clientY } });
    $('.canvas').dispatchEvent(e);
    return e;
  }
  const banner = () => vi.waitFor(() => { expect(app.ui().error).toBeTruthy(); return app.ui().error!; });
  /** Finishes the crop that a dropped image opens, keeping the whole image. */
  const whole = () => vi.waitFor(() => { const b = root.querySelector<HTMLElement>('[data-action="crop-whole"]'); if (!b) throw new Error('no crop'); return b; }).then(b => b.click());

  test('a dropped image becomes a layer where it lands, one undo step', async () => {
    mount({ imageSize });
    expect(drop([png()], 400, 200).defaultPrevented).toBe(true);
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    expect(layers()[0]).toMatchObject({ id: 'image-1', content: { kind: 'image' }, box: { x: 300, y: 150, width: 200, height: 100 } });
    expect(Object.keys(app.store.state.assets)).toEqual([(layers()[0].content as { src: string }).src]);
    expect(app.ui().selection).toEqual(['image-1']);
    expect(app.store.version).toBe(1);
    app.store.undo();
    expect(layers()).toEqual([]);
    expect(app.store.state.assets).toEqual({});
  });

  test('a dropped image near the edge stays inside the frame', async () => {
    mount({ imageSize });
    drop([png()], 630, 355);
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    expect(layers()[0].box).toMatchObject({ x: 440, y: 260 });
    drop([png('b.png')], -50, -50);
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(2));
    expect(layers()[1].box).toMatchObject({ x: 0, y: 0 });
  });

  test('an edit still in a field is committed before a drop', async () => {
    mount({ imageSize });
    click('add-text');
    const text = $<HTMLTextAreaElement>('[data-field="text"]');
    text.focus();
    text.value = 'Typed, not blurred';
    // Browsers fire change on blur after typing; the stand-in does that here. A drag from Finder takes no focus.
    text.addEventListener('blur', () => text.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
    drop([png()], 400, 200);
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(2));
    expect(layers()[0].content).toMatchObject({ text: 'Typed, not blurred' });
  });

  test('a dropped video becomes the reference', async () => {
    mount({ probeVideo: async () => ({ width: 1280, height: 720, duration: 20 }) });
    drop([new File(['x'], 'spot.mp4', { type: 'video/mp4' })]);
    await vi.waitFor(() => expect(app.store.state.reference).toEqual({ name: 'spot.mp4', width: 1280, height: 720, duration: 20 }));
  });

  test('a dropped .cuelay saved by this browser opens; one from elsewhere is reviewed', async () => {
    mount();
    drop([fileOf(serializeProject(twoLayers()), 'two.cuelay')]);
    await vi.waitFor(() => expect(app.store.state.name).toBe('Two'));
    app.destroy(); root.remove();
    mount({ known: knownStub() });
    drop([fileOf(serializeProject(twoLayers()), 'two.cuelay')]);
    await vi.waitFor(() => expect($('.review')).not.toBeNull());
    expect($('.review').textContent).toContain('Open two.cuelay?');
    expect(app.store.state.name).toBe('Untitled');
    drop([png()]); // the page behind the review takes nothing
    click('review-cancel');
    await new Promise(r => setTimeout(r, 0));
    expect(app.store.state.creative.layers).toEqual([]);
    expect(app.ui().error).toBeUndefined();
  });

  test('a dropped file is checked like a picked one', async () => {
    const gif = new File([new TextEncoder().encode('GIF89a') as BlobPart], 'logo.png', { type: 'image/png' });
    const cases: [File, string][] = [[gif, 'add-image'], [fileOf('{', 'broken.cuelay'), 'open']];
    for (const [file, button] of cases) {
      mount({ imageSize, pickFile: async () => file });
      click(button);
      const picked = await banner();
      setUiClear();
      const state = app.store.state;
      drop([file]);
      expect(await banner()).toBe(picked);
      expect(app.store.state).toBe(state);
      app.destroy(); root.remove();
    }
    mount();
    drop([new File(['%PDF-1.4'], 'brief.pdf', { type: 'application/pdf' })]);
    expect(await banner()).toBe('brief.pdf: drop an image (PNG, JPEG, WebP or SVG) or a video.');
    expect(app.store.version).toBe(0);
  });
  describe('the crop', () => {
    const CUT = Uint8Array.from([...PNG, 0]); // distinct bytes from the original
    const cut = () => new File([CUT as BlobPart], 'cut.png', { type: 'image/png' });
    const fire = (target: Element, type: string, x: number, y: number) =>
      target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0 }));
    const dragSe = (dx: number, dy: number) => {
      const h = $('.cuelay-crop-box [data-handle="se"]');
      fire(h, 'pointerdown', 500, 500); fire(h, 'pointermove', 500 + dx, 500 + dy); fire(h, 'pointerup', 500 + dx, 500 + dy);
    };
    const opened = () => vi.waitFor(() => expect($('.cuelay-crop-box')).not.toBeNull());
    const style = () => $('.cuelay-crop-box').getAttribute('style');
    const later = () => new Promise(r => setTimeout(r, 20));
    const alert = () => root.querySelector('[role=alert]');

    test('the crop shows where the image lands, before anything is stored', async () => {
      mount({ imageSize, cutImage: vi.fn(async () => cut()) });
      drop([png()], 400, 200);
      await opened();
      expect(style()).toContain('left:300px;top:150px;width:200px;height:100px');
      expect(app.store.version).toBe(0);
      expect(app.store.state.assets).toEqual({});
    });

    test('Done stores only the cut', async () => {
      const cutImage = vi.fn(async () => cut());
      const file = png();
      mount({ imageSize, cutImage });
      drop([file], 400, 200);
      await opened();
      dragSe(-100, -50);
      click('crop-done');
      await vi.waitFor(() => expect(layers().length).toBe(1));
      expect(cutImage).toHaveBeenCalledWith(file, { x: 0, y: 0, width: 100, height: 50 });
      expect(layers()[0].box).toMatchObject({ x: 300, y: 150, width: 100, height: 50 });
      expect(Object.values(app.store.state.assets)).toEqual([CUT]);
      expect(Object.values(app.store.state.assets)).not.toContainEqual(PNG);
    });

    test('Cancel stores nothing', async () => {
      mount({ imageSize, cutImage: vi.fn(async () => cut()) });
      drop([png()], 400, 200);
      await opened();
      click('crop-cancel');
      await later();
      expect(layers()).toEqual([]);
      expect(app.store.version).toBe(0);
      expect(app.store.state.assets).toEqual({});
      expect(alert()).toBeNull();
    });

    test('with takeFile: Cancel never calls the host; Done hands it the cut file', async () => {
      const made = cut();
      const takeFile = vi.fn(async () => ({ url: 'https://cdn.example/i.png', name: 'i.png', width: 200, height: 100 }));
      mount({ chooseFile: async () => null, takeFile, imageSize, cutImage: vi.fn(async () => made) });
      drop([png()], 400, 200);
      await opened();
      click('crop-cancel');
      await later();
      expect(takeFile).not.toHaveBeenCalled();
      drop([png()], 400, 200);
      await opened();
      dragSe(-100, -50);
      click('crop-done');
      await vi.waitFor(() => expect(takeFile).toHaveBeenCalledWith(made, 'image'));
      await vi.waitFor(() => expect(layers().length).toBe(1));
    });

    test('an SVG is placed with no crop', async () => {
      mount({ imageSize });
      drop([new File(['<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'], 'logo.svg', { type: 'image/svg+xml' })], 400, 200);
      await vi.waitFor(() => expect(layers().length).toBe(1));
      expect(root.querySelector('.cuelay-crop')).toBeNull();
    });

    test('a file that cannot be stored is refused before any crop', async () => {
      mount({ imageSize });
      drop([new File(['GIF89a.......'], 'anim.png', { type: 'image/png' })]);
      expect(await banner()).toBe('anim.png is not a PNG, JPEG or WebP image.');
      drop([new File(['%PDF-1.4'], 'brief.pdf', { type: 'application/pdf' })]);
      await later();
      expect(root.querySelector('.cuelay-crop')).toBeNull();
      expect(app.store.version).toBe(0);
    });

    test('a drop during a crop is refused', async () => {
      mount({ imageSize });
      drop([png()], 400, 200);
      await opened();
      drop([png('b.png')]);
      expect(await banner()).toBe('Finish the crop first.');
      expect($('.cuelay-crop-box')).not.toBeNull();
    });

    test('standalone Replace crops before the src changes', async () => {
      mount({ imageSize, pickFile: async () => png(), cutImage: vi.fn(async () => cut()) });
      app.store.commit(p => addLayer(p, 'image').project);
      const before = (layers()[0].content as { src: string }).src;
      $('[data-layer]').click();
      await vi.waitFor(() => expect(root.querySelector('[data-action="replace-image"]')).not.toBeNull());
      click('replace-image');
      await opened();
      click('crop-cancel');
      await later();
      expect((layers()[0].content as { src: string }).src).toBe(before);
    });

    test.each(['add-image', 'replace-image'])('%s outside Design shows no crop and stores nothing', async button => {
      mount({ imageSize, pickFile: async () => png(), cutImage: vi.fn(async () => cut()) });
      app.store.commit(p => addLayer(p, 'image').project);
      const state = app.store.state;
      $('[data-layer]').click();
      await vi.waitFor(() => expect(root.querySelector('[data-action="replace-image"]')).not.toBeNull());
      $('[data-frame="small"]').click();
      click(button);
      expect(await banner()).toBe('Choose Design in View to add an image.');
      expect(root.querySelector('.cuelay-crop')).toBeNull();
      expect(app.store.state).toBe(state);
    });

    test('with takeFile a GIF named .png is refused before any crop', async () => {
      const takeFile = vi.fn();
      mount({ chooseFile: async () => null, takeFile, imageSize });
      drop([new File(['GIF89a.......'], 'anim.png', { type: 'image/png' })]);
      expect(await banner()).toBe('anim.png is not a PNG, JPEG or WebP image.');
      expect(root.querySelector('.cuelay-crop')).toBeNull();
      expect(takeFile).not.toHaveBeenCalled();
    });

    test('shortcuts do nothing during a crop', async () => {
      mount({ imageSize, cutImage: vi.fn(async () => cut()) });
      app.store.commit(p => addLayer(p, 'box').project);
      $('[data-layer]').click();
      drop([png()], 400, 200);
      await opened();
      const state = app.store.state;
      key('Delete');
      key('z', { metaKey: true });
      expect(layers().length).toBe(1);
      expect(app.store.state).toBe(state);
    });

    test('a failed cut is an error, and nothing is stored', async () => {
      mount({ imageSize, cutImage: vi.fn(async () => { throw new Error('cannot cut'); }) });
      drop([png()], 400, 200);
      await opened();
      dragSe(-100, -50);
      click('crop-done');
      expect(await banner()).toBe('cannot cut');
      expect(layers()).toEqual([]);
      expect(app.store.state.assets).toEqual({});
    });
  });

  /** Clears the banner the way a person would: an edit and its undo. */
  function setUiClear(): void { click('add-box'); app.store.undo(); }

  test('only the first file is used, and the banner says so', async () => {
    mount({ imageSize });
    drop([png(), png('second.png')]);
    await whole();
    await vi.waitFor(() => expect(layers().length).toBe(1));
    expect(await banner()).toBe('Only the first of the dropped files was used.');
    app.destroy(); root.remove();
    mount();
    drop([new File(['%PDF'], 'a.pdf'), png()]);
    expect(await banner()).toBe('a.pdf: drop an image (PNG, JPEG, WebP or SVG) or a video. Only the first of the dropped files was used.');
  });

  test('nothing is dropped while the preview runs, or an image outside Design', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    mount({ imageSize, probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
    $('[data-frame=\"small\"]').click();
    drop([png()]);
    expect(await banner()).toBe('Choose Design in View to drop an image.');
    $('[data-frame=\"design\"]').click();
    change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
    await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
    click('preview');
    expect(app.ui().preview).toBe(true);
    drop([png()]);
    expect(await banner()).toBe('Stop the preview to drop a file.');
    expect(layers()).toEqual([]);
    vi.restoreAllMocks();
  });
});

test('Preview passes the tag in view\'s click-through to the QR layer', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('add-qr');
  app.store.commit(p => addTag(p, plainSnapshot()).project);
  click('preview');
  await vi.waitFor(() => expect($('.cuelay-preview-overlay [data-layer="qr-1"] svg path')).not.toBeNull());
  vi.restoreAllMocks();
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
  // undone back to what was saved: nothing to lose, and Save says so
  click('undo');
  expect(leave()).toBe(false);
  expect($('[data-action="save"]').classList.contains('dirty')).toBe(false);
  click('redo');
  expect(leave()).toBe(true);
});

test('playhead and frame size are ui state, not undo steps', () => {
  mount();
  seek(12.5);
  $('[data-frame="vertical"]').click();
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
    expect($('[data-ruler]').getAttribute('aria-valuemax')).toBe('20');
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
    const saved = downloads[0][1] as string;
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
    seek(28);
    change('[data-field="reference-url"]', 'https://cdn.example/a.mp4');
    await vi.waitFor(() => expect(app.store.state.creative.duration).toBe(20));
    expect(app.ui().time).toBe(20);
  expect($('.preview-log')).toBeNull(); // without ?debug there is never a log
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
  expect(layer().style.left).toBe(`calc(${b.x + 30} * var(--u, 1px))`);
  key('z', { metaKey: true }); // undoes the drag, not the layer
  expect(layers()[0].box.x).toBe(b.x);

  $('[data-frame="small"]').click();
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
  expect($('.columns').nextElementSibling).toBe($('.tl-resize')); // its top edge, then the timeline
  expect($('.tl-resize').nextElementSibling).toBe($('.timeline-row'));
  expect($('.timeline-row [data-bar="box-1"]')).not.toBeNull();
  app.destroy();
  expect(root.childElementCount).toBe(0);
  mount();
});

test('selecting an event clears the layer selection and back; Delete removes the event; undo restores it', () => {
  mount();
  click('add-box');
  addEvent('pause');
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

test('a question added while viewing a store screen is shown where and when it plays', () => {
  mount({ place: 'screen' });
  click('add-card');
  expect(app.ui()).toMatchObject({ place: 'web', time: (layers()[0].timing as { in: number }).in });
});

test('add card, add marquee, add event at the playhead; an overlapping event shows an error', () => {
  mount();
  click('add-card');
  expect(app.ui().selection).toEqual(['card-1']);
  click('add-marquee');
  expect(app.ui().selection).toEqual(['marquee-2']);
  click('add-qr');
  expect(app.ui().selection).toEqual(['qr-3']);
  expect(layers().map(l => l.content.kind)).toEqual(['card', 'marquee', 'qr']);

  // Player events are not layers: their own menu, no plain shrink (a squeezeback is one)
  expect([...$('#menu-events').querySelectorAll<HTMLElement>('[data-add-event]')].map(b => b.dataset.addEvent)).toEqual(['pause', 'mute', 'extend', 'squeezeback']);
  expect($('#menu-add').querySelector('[data-add-event]')).toBeNull();
  seek(4);
  addEvent('pause');
  expect(events()).toEqual([{ id: 'pause-1', type: 'pause', at: 4, duration: 3, fallback: 'showAnyway' }]);
  expect(app.ui().event).toBe('pause-1');

  seek(5);
  const before = app.store.state;
  addEvent('pause');
  expect(app.store.state).toBe(before);
  expect($('[role="alert"]').textContent).toMatch(/Overlaps Pause 1 \(4\.0–7\.0 s\)/);
  expect($('[role="alert"]').parentElement).toBe($('.columns')); // floats over the work: nothing below it moves
  addEvent('mute');
  expect(events().map(e => e.id)).toEqual(['pause-1', 'mute-2']);
  expect(app.ui().error).toBeUndefined();
});

test('Squeezeback from the Player +: a shrink at the playhead with its three bands, the bands selected; an overlap refused', () => {
  mount();
  seek(4);
  addEvent('squeezeback');
  expect(events().map(e => [e.id, e.type, 'at' in e && e.at])).toEqual([['shrink-1', 'shrink', 4]]);
  expect(layers().map(l => [l.name, l.timing])).toEqual([['Side band 1', { event: 'shrink-1' }], ['Bottom band 2', { event: 'shrink-1' }], ['Corner band 3', { event: 'shrink-1' }]]);
  expect(app.ui().selection).toEqual(['box-1', 'box-2', 'box-3']);
  const before = app.store.state;
  addEvent('squeezeback');
  expect(app.store.state).toBe(before);
  expect($('[role="alert"]').textContent).toMatch(/Overlaps Squeezeback 1/);
});

test('the timeline is resized by dragging its top edge, or with the arrow keys there', () => {
  mount();
  click('add-box');
  const bar = $('[role="separator"][aria-label="Timeline height"]');
  const height = () => parseFloat($('.timeline-row').style.height);
  const box = { ...app.store.state.creative.layers[0].box };
  key('ArrowUp', {}, bar);
  const h = height();
  expect(h).toBeGreaterThan(0);
  key('ArrowUp', {}, bar);
  expect(height()).toBe(h + 24);
  key('ArrowDown', {}, bar);
  expect(height()).toBe(h);
  expect(app.store.state.creative.layers[0].box).toEqual(box); // the arrows did not nudge the selected box
  const ptr = (type: string, y: number) => bar.dispatchEvent(new PointerEvent(type, { clientY: y, bubbles: true, pointerId: 1, button: 0 }));
  ptr('pointerdown', 500);
  ptr('pointermove', 400); // up 100 px: 100 px taller
  ptr('pointerup', 400);
  expect(height()).toBe(h + 100);
  expect(bar.getAttribute('aria-valuenow')).toBe(String(h + 100));
});

test('preview needs a reference video, locks editing while on, and ends on exit', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }), debug: true });
  const preview = () => $<HTMLButtonElement>('[data-action="preview"]');
  const inert = () => ['.layers', '.properties', '.timeline-row [data-row="player"]'].map(sel => $(sel).hasAttribute('inert')); // the ruler stays live
  expect(preview().disabled).toBe(true);
  expect(preview().title).toBe("Pick the ad's video to preview");
  preview().click();
  expect(app.ui().preview).toBeFalsy();

  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('add-box');
  expect(preview().disabled).toBe(false);
  expect(preview().title).toBe('Play the ad as a player would, from the playhead');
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

  // From the playhead, so an event late in the video can be checked without waiting for it; near the end, from 0.
  const fromPlayhead = (t: number) => {
    seek(t);
    click('preview');
    const at = $<HTMLVideoElement>('.canvas .cuelay-preview video').currentTime;
    click('preview');
    return at;
  };
  expect(fromPlayhead(12)).toBe(12);
  expect(fromPlayhead(19.8)).toBe(0);

  // Restart: from 0 wherever the playhead is, starting a preview or starting the running one over.
  seek(12);
  click('restart-preview');
  expect([app.ui().preview, app.ui().time, $<HTMLVideoElement>('.canvas .cuelay-preview video').currentTime]).toEqual([true, 0, 0]);
  seek(8);
  click('restart-preview');
  expect([app.ui().preview, app.ui().time, $<HTMLVideoElement>('.canvas .cuelay-preview video').currentTime]).toEqual([true, 0, 0]);
  expect(root.querySelectorAll('.canvas .cuelay-preview')).toHaveLength(1); // the old player is gone
  click('preview');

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

test('the preview plays in the frame size chosen, and changes with it while it plays', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  const size = () => { const f = $<HTMLElement>('.canvas .cuelay-preview'); return [f.style.width, f.style.height]; };
  $('[data-frame=\"vertical\"]').click();
  click('preview');
  expect(size()).toEqual(['360px', '640px']);
  seek(3);
  $('[data-frame=\"small\"]').click();
  expect(app.ui().preview).toBe(true);
  expect(size()).toEqual(['320px', '180px']);
  expect($<HTMLVideoElement>('.canvas .cuelay-preview video').currentTime).toBe(3); // from the playhead
  $('[data-frame=\"design\"]').click();
  expect(size()).toEqual(['640px', '360px']);
  click('preview');
  vi.restoreAllMocks();
  mount();
});

test('during the preview the playhead follows the video, and stays where it stopped', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('preview');
  const v = $<HTMLVideoElement>('.canvas .cuelay-preview video');
  const backdrop = $<HTMLVideoElement>('.canvas .cuelay-backdrop');
  const shown = () => [$('[data-ruler]').getAttribute('aria-valuenow'), $('.tl-time').textContent, $<HTMLElement>('[data-playhead]').style.left];
  const before = shown();
  v.currentTime = 12.34;
  v.dispatchEvent(new Event('timeupdate'));
  expect(app.ui().time).toBe(12.34);
  const during = shown();
  expect(during[0]).toBe('12.34');
  expect(during[1]).toBe('12.3 / 20.0 s');
  expect(during[2]).not.toBe(before[2]);
  expect(backdrop.currentTime).toBe(0); // the hidden canvas video isn't seeked while the preview plays
  expect(app.store.version).toBe(1); // the playhead is not an edit

  click('preview'); // stop
  expect(app.ui().preview).toBe(false);
  expect(app.ui().time).toBe(12.34);
  expect(shown()).toEqual(during);
  expect(backdrop.currentTime).toBe(12.34); // the canvas shows the moment the preview stopped at
  vi.restoreAllMocks();
});

test('during the preview the ruler still seeks: the preview plays again from there; the rest of the timeline stays locked', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('add-box');
  click('preview');
  const video = () => $<HTMLVideoElement>('.canvas .cuelay-preview video');
  const first = $('.cuelay-preview');
  expect(['.timeline-row', '.timeline-row [data-row="player"]', '.timeline-row [data-row="box-1"]', '.timeline-row [data-ruler]']
    .map(s => $(s).closest('[inert]') !== null)).toEqual([false, true, true, false]);

  // A press on the ruler: the preview stops following the video while the playhead is placed, and plays from it when let go.
  $('[data-ruler]').dispatchEvent(new PointerEvent('pointerdown', { clientX: 360, bubbles: true, pointerId: 1, button: 0 }));
  expect([app.ui().time, app.ui().preview, $('.cuelay-preview')]).toEqual([12, true, null]);
  $('.timeline').dispatchEvent(new PointerEvent('pointerup', { clientX: 360, bubbles: true, pointerId: 1, button: 0 }));
  expect($('.cuelay-preview')).not.toBe(first);
  expect(video().currentTime).toBe(12);
  // The keys too: Home plays it from the start.
  $('[data-ruler]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
  expect([app.ui().time, video().currentTime]).toEqual([0, 0]);
  // A press on a bar is not a seek, and selects nothing.
  $('[data-bar="box-1"]').dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true, pointerId: 2, button: 0 }));
  $('.timeline').dispatchEvent(new PointerEvent('pointerup', { clientX: 300, bubbles: true, pointerId: 2, button: 0 }));
  expect([app.ui().time, app.ui().selection]).toEqual([0, ['box-1']]);
  expect([app.ui().preview, app.store.version]).toEqual([true, 2]); // the reference and the box: seeking is no edit

  click('preview');
  expect([app.ui().preview, $('.cuelay-preview')]).toEqual([false, null]);
  vi.restoreAllMocks();
});

test('a preview that ends by itself puts the Preview button back, and the playhead stays at the end', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  click('preview');
  const v = $<HTMLVideoElement>('.canvas .cuelay-preview video');
  v.currentTime = 20;
  v.dispatchEvent(new Event('timeupdate'));
  v.dispatchEvent(new Event('ended'));
  await vi.waitFor(() => expect(app.ui().preview).toBe(false));
  expect($('[data-action="preview"]').getAttribute('aria-label')).toBe('Preview');
  expect($('.cuelay-preview')).toBeNull();
  expect($('.columns .layers').hasAttribute('inert')).toBe(false);
  expect(app.ui().time).toBe(20);
  click('preview'); // and it starts again
  expect(app.ui().preview).toBe(true);
  vi.restoreAllMocks();
});

test('the refusing-player switch reaches the preview, and the log shows what the player did', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }), debug: true });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  addEvent('extend'); // asked for as soon as the ad starts
  const refuse = $('[data-field="refuse"]');
  refuse.click();
  expect(refuse.getAttribute('aria-checked')).toBe('true');
  click('preview');
  await vi.waitFor(() => expect($('.preview-log').textContent).toMatch(/Player refused Extend 1: its layers show anyway/));
  expect($('.preview-log').textContent).not.toMatch(/let the ad run/);
  click('preview');
  refuse.click();
  click('preview');
  await vi.waitFor(() => expect($('.preview-log').textContent).toMatch(/Player let the ad run 5 s past the video/));
  expect($('.preview-log').textContent).not.toMatch(/refused/); // a new preview, a new log
  click('preview');
  vi.restoreAllMocks();
});

test('without a host that reports scans (SIMID, IMA), a QR code offers no member scan', () => {
  mount();
  click('add-qr');
  expect(document.querySelector('[data-field="qr-url"], .properties')).not.toBeNull(); // its panel shows
  expect(document.querySelector('[data-action="add-scan-message"]')).toBeNull();
});

test('a QR code gets an image for its scan in one press and one undo step; a file not chosen, or the code deleted meanwhile, changes nothing', async () => {
  let picked: (f: File | null) => void = () => {};
  mount({ pickFile: () => new Promise<File | null>(r => { picked = r; }), imageSize: async () => ({ width: 100, height: 50 }), scans: true });
  const svg = () => new File(['<svg xmlns="http://www.w3.org/2000/svg"><rect width="9" height="9"/></svg>'], 'coupon.svg', { type: 'image/svg+xml' });
  const kinds = () => app.store.state.creative.layers.map(l => l.content.kind);
  click('add-qr');
  click('add-scan-image');
  picked(null);
  await new Promise(r => setTimeout(r));
  expect(app.store.state.creative.events).toEqual([]);
  click('add-scan-image');
  picked(svg());
  await vi.waitFor(() => expect(kinds()).toEqual(['qr', 'image']));
  expect(app.store.state.creative.events).toMatchObject([{ id: 'scanned-1', type: 'scanned' }]);
  expect(app.store.state.creative.layers[1].timing).toEqual({ event: 'scanned-1' });
  click('undo');
  expect([kinds(), app.store.state.creative.events]).toEqual([['qr'], []]);
  $<HTMLElement>('.layers [data-layer^="qr-"]').click();
  click('add-scan-image');
  click('delete-layer');
  picked(svg());
  await new Promise(r => setTimeout(r, 30));
  expect(kinds()).toEqual([]);
});

test('a QR code gets its scan message in one press, tries it from the panel, and takes it along when deleted', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }), debug: true, scans: true });
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  expect([...document.querySelectorAll<HTMLElement>('[data-add-event]')].map(b => b.dataset.addEvent)).not.toContain('scanned');
  expect(document.querySelector('[data-action="simulate-scan"]')).toBeNull(); // no member scan: no button
  click('add-qr'); // selected: its panel shows
  click('add-scan-message');
  const qr = app.store.state.creative.layers.find(l => l.content.kind === 'qr')!.id;
  expect(app.store.state.creative.events).toEqual([{ id: 'scanned-1', type: 'scanned', duration: 5, qr }]);
  const words = $<HTMLTextAreaElement>('.properties [data-field="text"]'); // the words, ready to type over
  expect(document.activeElement).toBe(words);
  expect(words.value.slice(words.selectionStart, words.selectionEnd)).toBe('Coupon sent ✓\nCheck your phone');
  change('.properties [data-field="text"]', 'Thank you');
  const pickQr = () => $<HTMLElement>('.layers [data-layer^="qr-"]').click();
  pickQr();
  expect($('.properties [data-scan-reply]').textContent).toContain('Thank you');
  change('[data-field="scan-duration"]', '3');
  click('try-scan'); // no preview running: it starts one and scans once the ad has started
  await vi.waitFor(() => expect($('.preview-log').textContent).toMatch(/A member scanned: the reply shows for 3 s/));
  click('simulate-scan'); // and again from the bar, while it runs
  click('preview');
  pickQr();
  click('remove-scan-message');
  expect(app.store.state.creative.events).toEqual([]);
  expect(app.store.state.creative.layers.map(l => l.id)).toEqual([qr]);
  click('add-scan-message');
  pickQr();
  click('delete-layer'); // the panel's 削除: the row has none
  expect(app.store.state.creative).toMatchObject({ events: [], layers: [] });
  vi.restoreAllMocks();
});

describe('tags', () => {
  const AGENCY = 'https://agency.example/vast.xml';
  let calls: unknown[][];
  /** A stand-in for snapshot(): each call takes the next answer, resolving with a Snapshot or rejecting with an Error. */
  function answering(...answers: (Snapshot | Error | Promise<Snapshot>)[]): typeof snapshot {
    calls = [];
    return async (source, deps) => {
      calls.push([source, deps]);
      const a = answers[calls.length - 1];
      if (a instanceof Error) throw a;
      return a;
    };
  }
  const text = (sel: string) => $(sel).textContent!.replace(/\s+/g, ' ');
  const tags = () => app.store.state.tags;
  async function addFromUrl(): Promise<void> {
    click('add-tag');
    change('[data-field="tag-url"]', AGENCY);
    click('snapshot');
    await vi.waitFor(() => expect(app.ui().tag).toMatch(/^tag-/));
  }

  test('add a tag from a URL', async () => {
    mount({ snapshot: answering(plainSnapshot()) });
    click('add-tag');
    expect(app.ui().tag).toBe('');
    change('[data-field="tag-url"]', AGENCY);
    click('snapshot');
    expect(text('.properties')).toContain('Taking the snapshot…');
    await vi.waitFor(() => expect(tags()).toHaveLength(1));
    expect(calls[0][0]).toEqual({ url: AGENCY });
    expect(calls).toEqual([[{ url: AGENCY }, { pasted: {} }]]);
    expect(tags().map(t => [t.id, t.name])).toEqual([['tag-1', 'Tag 1']]);
    expect(app.ui().tag).toBe('tag-1');
    expect($('[data-tag="tag-1"]').getAttribute('aria-selected')).toBe('true');
    expect($<HTMLInputElement>('[data-field="tag-name"]').value).toBe('Tag 1');
    app.store.undo();
    expect(tags()).toEqual([]);
    expect(app.ui().tag).toBeUndefined(); // the tag is gone, and so is its panel
  });

  test('add a tag from pasted XML', async () => {
    mount({ snapshot: answering(plainSnapshot({ source: { pasted: true } })) });
    click('add-tag');
    change('[data-field="tag-xml"]', '<VAST version="4.2"/>');
    click('snapshot-xml');
    await vi.waitFor(() => expect(tags()).toHaveLength(1));
    expect(calls).toEqual([[{ xml: '<VAST version="4.2"/>' }, { pasted: {} }]]);
  });

  test('a blocked fetch asks for the XML and resumes the chain', async () => {
    const blocked = new FetchError('https://agency.example/inline.xml', 'fetch https://agency.example/inline.xml: Failed to fetch (paste its XML to continue)');
    mount({ snapshot: answering(blocked, new VastError('https://agency.example/inline.xml: XML parse error'), plainSnapshot()) });
    click('add-tag');
    change('[data-field="tag-url"]', AGENCY);
    click('snapshot');
    await vi.waitFor(() => expect(text('.properties')).toContain('The browser could not fetch https://agency.example/inline.xml'));
    expect(text('[role=alert]')).toContain('Failed to fetch'); // why, as the browser said it
    expect(tags()).toEqual([]);

    change('[data-field="paste-xml"]', 'not xml');
    click('paste');
    await vi.waitFor(() => expect(text('[role=alert]')).toContain('XML parse error'));
    expect(text('.properties')).toContain('The browser could not fetch https://agency.example/inline.xml'); // still asking

    change('[data-field="paste-xml"]', '<VAST …/>');
    click('paste');
    await vi.waitFor(() => expect(tags()).toHaveLength(1));
    expect(calls[1]).toEqual([{ url: AGENCY }, { pasted: { 'https://agency.example/inline.xml': 'not xml' } }]);
    expect(calls[2]).toEqual([{ url: AGENCY }, { pasted: { 'https://agency.example/inline.xml': '<VAST …/>' } }]);
    expect(app.ui().tag).toBe('tag-1');
    expect($('[role=alert]')).toBeNull();
    app.store.undo(); // one step
    expect(tags()).toEqual([]);
    expect(app.store.canUndo).toBe(false);
  });

  test('a second blocked level keeps the first paste', async () => {
    const blocked = (url: string) => new FetchError(url, `fetch ${url}: Failed to fetch`);
    mount({ snapshot: answering(blocked('https://a.example/1'), blocked('https://a.example/2'), plainSnapshot()) });
    click('add-tag');
    change('[data-field="tag-url"]', AGENCY);
    click('snapshot');
    await vi.waitFor(() => expect(text('.properties')).toContain('could not fetch https://a.example/1'));
    change('[data-field="paste-xml"]', '<one/>');
    click('paste');
    await vi.waitFor(() => expect(text('.properties')).toContain('could not fetch https://a.example/2'));
    expect($<HTMLTextAreaElement>('[data-field="paste-xml"]').value).toBe(''); // a fresh field for the next level
    change('[data-field="paste-xml"]', '<two/>');
    click('paste');
    await vi.waitFor(() => expect(tags()).toHaveLength(1));
    expect(calls[2][1]).toEqual({ pasted: { 'https://a.example/1': '<one/>', 'https://a.example/2': '<two/>' } });
  });

  test('a VAST with no usable ad is refused with the reason', async () => {
    mount({ snapshot: answering(new VastError('pasted XML: no ad in the VAST (no-fill)')) });
    click('add-tag');
    change('[data-field="tag-xml"]', '<VAST version="4.2"/>');
    click('snapshot-xml');
    await vi.waitFor(() => expect(text('[role=alert]')).toContain('no ad in the VAST (no-fill)'));
    expect(tags()).toEqual([]);
    expect(app.store.canUndo).toBe(false);
    expect($<HTMLButtonElement>('[data-action="snapshot-xml"]').disabled).toBe(false);
  });

  test('a snapshot needs an http(s) URL or some XML', async () => {
    mount({ snapshot: answering() });
    click('add-tag');
    change('[data-field="tag-url"]', 'javascript:alert(1)');
    expect($<HTMLButtonElement>('[data-action="snapshot"]').disabled).toBe(true); // not until the URL is one
    click('snapshot-xml');
    await vi.waitFor(() => expect(text('[role=alert]')).toContain('Paste the VAST XML first.'));
    expect(calls).toEqual([]);
  });

  test('a failed re-sync keeps the old snapshot', async () => {
    const gone = `fetch ${AGENCY}: HTTP 404 (paste its XML to continue)`;
    mount({ snapshot: answering(plainSnapshot(), new VastError(gone), new FetchError(AGENCY, gone), new VastError(`${AGENCY}: no ad in the VAST (no-fill)`)) });
    await addFromUrl();
    change('[data-field="tag-vars"]', 'price = ¥980');
    const before = tags()[0];
    for (const reason of ['HTTP 404', 'HTTP 404', 'no ad in the VAST (no-fill)']) {
      click('resync');
      await vi.waitFor(() => expect(text('[role=alert]')).toContain(reason));
      expect(tags()[0]).toBe(before);
      expect(app.ui().tag).toBe('tag-1');
      click('dismiss-error');
    }
    expect(calls).toHaveLength(4);
  });

  test('re-sync replaces only the snapshot', async () => {
    const newer = plainSnapshot({ takenAt: '2026-12-01T00:00:00.000Z' });
    newer.linear.duration = 15;
    mount({ snapshot: answering(plainSnapshot(), newer) });
    await addFromUrl();
    change('[data-field="tag-name"]', 'News');
    change('[data-field="tag-id"]', 'news');
    change('[data-field="tag-click"]', 'https://brand.example/news');
    change('[data-field="tag-impressions"]', 'https://extra.example/imp');
    change('[data-field="tag-vars"]', 'price = ¥980');
    const before = tags()[0];
    click('resync');
    await vi.waitFor(() => expect(tags()[0].snapshot).toBe(newer));
    expect(calls[1]).toEqual([{ url: AGENCY }, { pasted: {} }]);
    expect(tags()[0]).toEqual({ id: 'news', name: 'News', clickThrough: 'https://brand.example/news', extraImpressions: ['https://extra.example/imp'], variables: { price: '¥980' }, snapshot: newer });
    expect(app.ui().tag).toBe('news');
    expect(text('.properties')).toContain('15 s');
    app.store.undo(); // one step
    expect(tags()[0]).toBe(before);
  });

  test('a snapshot that comes back after its tag was left changes nothing', async () => {
    let arrive!: (s: Snapshot) => void;
    mount({ snapshot: answering(new Promise<Snapshot>(r => { arrive = r; })) });
    click('add-box');
    click('add-tag');
    change('[data-field="tag-url"]', AGENCY);
    click('snapshot');
    $<HTMLElement>('.layers-list [data-layer="box-1"]').click();
    arrive(plainSnapshot());
    await new Promise(r => setTimeout(r, 0));
    expect(tags()).toEqual([]);
    expect(app.ui()).toMatchObject({ selection: ['box-1'], tag: undefined });
  });

  test('tag fields commit, and refuse with the reason', async () => {
    mount({ snapshot: answering(plainSnapshot(), plainSnapshot()) });
    await addFromUrl();
    await addFromUrl();
    expect(app.ui().tag).toBe('tag-2');
    change('[data-field="tag-vars"]', 'price = ¥980 = cheap\n\nstore=Shibuya');
    expect(tags()[1].variables).toEqual({ price: '¥980 = cheap', store: 'Shibuya' });
    const errorOf = (name: string) => $(`[data-field="${name}"]`).closest('label')!.dataset.error;
    change('[data-field="tag-vars"]', 'oops');
    expect(errorOf('tag-vars')).toBe('Line 1: write name = value');
    expect($('[role=alert]')).toBeNull(); // on the field, not in a banner
    expect(tags()[1].variables).toEqual({ price: '¥980 = cheap', store: 'Shibuya' });
    // A refused list keeps what was typed, so the line the reason names can still be fixed.
    expect($<HTMLTextAreaElement>('[data-field="tag-vars"]').value).toBe('oops');
    change('[data-field="tag-impressions"]', 'https://a.example/i\nfoo');
    expect(errorOf('tag-impressions')).toBe('Extra impression 2: must be an http(s) URL');
    expect($<HTMLTextAreaElement>('[data-field="tag-impressions"]').value).toBe('https://a.example/i\nfoo');
    // A redraw from another edit leaves text still being typed alone.
    $<HTMLTextAreaElement>('[data-field="tag-vars"]').value = 'price = 1200\nsto';
    change('[data-field="tag-name"]', 'Site B');
    expect($<HTMLTextAreaElement>('[data-field="tag-vars"]').value).toBe('price = 1200\nsto');
    change('[data-field="tag-id"]', 'tag-1');
    expect(errorOf('tag-id')).toBe('Another tag already uses the file name vast/tag-1.xml');
    expect($<HTMLInputElement>('[data-field="tag-id"]').value).toBe('tag-2');
    const steps = app.store.version;
    change('[data-field="tag-id"]', 'news');
    expect(app.store.version).toBe(steps + 1); // one undo step
    expect(app.ui().tag).toBe('news');
    expect($('[role=alert]')).toBeNull();
    expect(parseProject(serializeProject(app.store.state))).toEqual(app.store.state);
    click('delete-tag');
    expect(tags().map(t => t.id)).toEqual(['tag-1']);
    expect(app.ui().tag).toBeUndefined();
  });

  test('checks show on the tag and as a count in the list', async () => {
    const short = plainSnapshot();
    short.linear.duration = 20;
    mount({ snapshot: answering(short) });
    click('add-text');
    change('[data-field="text"]', 'Now {price}');
    change('[data-field="out"]', '10');
    await addFromUrl();
    expect([...root.querySelectorAll('.properties .checks li')].map(li => li.textContent)).toEqual([
      "the tag's video is 20 s; the creative was designed on 30 s", 'the creative uses {price}; this tag has no value for it',
    ]);
    expect($('[data-tag="tag-1"]').dataset.warnings).toBe('2');
    change('[data-field="tag-vars"]', 'price = ¥980');
    expect($('[data-tag="tag-1"]').dataset.warnings).toBe('1');
  });

  test('selecting a tag clears the layer and event selection, and the other way round', async () => {
    mount({ snapshot: answering(plainSnapshot()) });
    click('add-box');
    addEvent('pause');
    await addFromUrl();
    expect(app.ui()).toMatchObject({ selection: [], event: undefined, tag: 'tag-1' });
    expect($('.properties [data-field="tag-name"]')).not.toBeNull();
    $<HTMLElement>('.layers-list [data-layer="box-1"]').click();
    expect(app.ui()).toMatchObject({ selection: ['box-1'], event: undefined, tag: undefined });
    expect($('.properties [data-field="tag-name"]')).toBeNull();
    expect($('.properties [data-field="x"]')).not.toBeNull();
    $('[data-tag="tag-1"]').click();
    expect(app.ui()).toMatchObject({ selection: [], event: undefined, tag: 'tag-1' });
    press('[data-event="pause-1"]');
    expect(app.ui()).toMatchObject({ selection: [], event: 'pause-1', tag: undefined });
    $('[data-tag="tag-1"]').click();
    expect(app.ui()).toMatchObject({ selection: [], event: undefined, tag: 'tag-1' });
    key('Delete'); // a selected tag is not deleted by a key
    expect(tags()).toHaveLength(1);
    expect(app.store.state.creative.layers).toHaveLength(1);
    $('[data-tag="tag-1"]').click(); // the selected tag again: closed
    expect(app.ui().tag).toBeUndefined();
  });

  test('tags survive save and open, and open closes the tag panel', async () => {
    mount({ snapshot: answering(plainSnapshot()), pickFile: async () => fileOf(downloads[0][1] as string) });
    await addFromUrl();
    change('[data-field="tag-vars"]', 'price = <b>¥980</b>');
    click('save');
    const saved = app.store.state;
    click('new');
    click('open');
    await vi.waitFor(() => expect(tags()).toHaveLength(1));
    expect(app.store.state).toEqual(saved);
    expect(app.ui().tag).toBeUndefined();
    expect($('[data-tag="tag-1"]')).not.toBeNull();
  });

  test("use this video as the reference; the preview fills the selected tag's variables", async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const probeVideo = vi.fn(async () => ({ width: 640, height: 360, duration: 30 }));
    mount({ snapshot: answering(plainSnapshot()), probeVideo });
    click('add-text');
    change('[data-field="text"]', 'Now {price}');
    await addFromUrl();
    change('[data-field="tag-vars"]', 'price = <i>¥980</i>');
    click('use-reference');
    await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
    expect(probeVideo).toHaveBeenCalledWith('https://cdn.agency.example/spring.mp4');
    expect(app.store.state.reference).toMatchObject({ url: 'https://cdn.agency.example/spring.mp4', name: 'spring.mp4' });
    expect(app.ui().tag).toBe('tag-1'); // still on the tag

    const shown = () => $('.canvas .cuelay-preview [data-layer="text-1"]');
    click('preview');
    await vi.waitFor(() => expect(shown()?.textContent).toBe('Now <i>¥980</i>'));
    expect($('.canvas .cuelay-preview i')).toBeNull();
    click('preview');
    $<HTMLElement>('.layers-list [data-layer="text-1"]').click(); // no tag selected: still the tag in view's ad
    click('preview');
    await vi.waitFor(() => expect(shown()?.textContent).toBe('Now <i>¥980</i>'));
    click('preview');
    vi.restoreAllMocks();
  });

  test('with no tag selected, the preview is the first tag\'s ad', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    mount({ snapshot: answering(plainSnapshot(), plainSnapshot()), probeVideo: async () => ({ width: 640, height: 360, duration: 30 }) });
    click('add-text');
    change('[data-field="text"]', 'Now {price}');
    await addFromUrl();
    change('[data-field="tag-vars"]', 'price = ¥980');
    click('use-reference');
    await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
    await addFromUrl();
    change('[data-field="tag-vars"]', 'price = ¥1,280');
    $<HTMLElement>('.layers-list [data-layer="text-1"]').click();
    expect(app.ui().tag).toBeUndefined();
    click('preview');
    await vi.waitFor(() => expect($('.canvas .cuelay-preview [data-layer="text-1"]')?.textContent).toBe('Now ¥980'));
    click('preview');
    vi.restoreAllMocks();
  });

  test("with no tag, the preview uses the ad's own variables", async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 30 }) });
    change('[data-field="ad-variables"]', 'price = ¥777');
    change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
    await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
    click('add-text');
    change('[data-field="text"]', 'Now {price}');
    click('preview');
    await vi.waitFor(() => expect($('.canvas .cuelay-preview [data-layer="text-1"]')?.textContent).toBe('Now ¥777'));
    click('preview');
    vi.restoreAllMocks();
  });

  describe('export', () => {
    const exportButton = () => $<HTMLButtonElement>('[data-action="export"]');
    const baseUrl = () => $<HTMLInputElement>('[data-field="base-url"]');

    test('export downloads a zip of the bundle', async () => {
      mount({ snapshot: answering(plainSnapshot()) });
      change('[data-field="name"]', 'Spring');
      await addFromUrl();
      change('[data-field="tag-vars"]', 'price = ¥980');
      change('[data-field="base-url"]', 'https://cdn.example/c/');
      click('export');
      expect(downloads).toHaveLength(1);
      const [name, data, type] = downloads[0];
      expect([name, type]).toEqual(['Spring.zip', 'application/zip']);
      const files = readZip(data as Uint8Array);
      expect([...files.keys()].sort()).toEqual(['README.txt', 'overlay.html', 'vast/tag-1.xml']);
      const vast = new TextDecoder().decode(files.get('vast/tag-1.xml'));
      expect(vast).toContain('https://cdn.example/c/overlay.html');
      expect(vast).toContain('{"skipOffset":5,"vars":{"price":"¥980"}}');
      expect(new TextDecoder().decode(files.get('README.txt'))).toContain('Tag 1: https://cdn.example/c/vast/tag-1.xml');
      expect($('[role=alert]')).toBeNull();
      expect($('[data-action="save"]').className).toBe('dirty'); // exporting is not saving
    });

    test('groups never reach the export', async () => {
      mount({ snapshot: answering(plainSnapshot()) });
      click('add-text'); click('add-box');
      await addFromUrl();
      change('[data-field="base-url"]', 'https://cdn.example/c/');
      const overlay = async (): Promise<string> => {
        downloads.length = 0;
        click('export');
        await vi.waitFor(() => expect(downloads.length).toBe(1));
        return new TextDecoder().decode(readZip(downloads[0][1] as Uint8Array).get('overlay.html'));
      };
      const plain = await overlay();
      $('.layers [data-layer="box-2"]').click();
      $('.layers [data-layer="text-1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
      key('g', { metaKey: true });
      const name = $<HTMLInputElement>('.layers [data-group="group-1"] .row-name');
      name.value = 'Logo lockup';
      name.dispatchEvent(new Event('change', { bubbles: true }));
      expect(app.store.state.groups).toEqual([{ id: 'group-1', name: 'Logo lockup', layers: ['text-1', 'box-2'] }]);
      const withGroup = await overlay();
      expect(withGroup).not.toContain('Logo lockup');
      expect(withGroup).not.toContain('"groups"');
      expect(withGroup).toBe(plain);
    });

    test('a hidden layer is not in the export, and the Export menu says so; a locked one is', async () => {
      mount({ snapshot: answering(plainSnapshot()) });
      click('add-text'); click('add-box');
      await addFromUrl();
      change('[data-field="base-url"]', 'https://cdn.example/c/');
      const overlay = async (): Promise<string> => {
        downloads.length = 0;
        click('export');
        await vi.waitFor(() => expect(downloads.length).toBe(1));
        return new TextDecoder().decode(readZip(downloads[0][1] as Uint8Array).get('overlay.html'));
      };
      const note = () => root.querySelector('#menu-export .hidden-note')?.textContent!.replace(/\s+/g, ' ').trim();
      expect(note()).toBeUndefined();
      app.store.commit(q => toggleLocked(q, 'text-1')); // a lock a file came with
      $('.layers [data-layer="box-2"] [data-action="hide"]').click();
      expect(note()).toBe('1 hidden layer won\'t be in the ad: Box 1');
      const html = await overlay();
      expect(html).not.toContain('"box-2"');
      expect(html).toContain('"text-1"');
      $('.layers [data-layer="text-1"] [data-action="hide"]').click();
      expect(note()).toBe('2 hidden layers won\'t be in the ad: Text 1, Box 1');
    });

    test('export is off with neither video nor tags', () => {
      mount();
      expect([exportButton().disabled, exportButton().title]).toEqual([true, 'Pick a video or add a tag to export']);
    });

    test('export waits for a tag and a base URL', async () => {
      mount({ snapshot: answering(plainSnapshot()) });
      expect(baseUrl().getAttribute('placeholder')).toBe('https://cdn.example/campaign/');
      expect(baseUrl().getAttribute('aria-label')).toBe('Base URL');
      expect([exportButton().disabled, exportButton().title]).toEqual([true, 'Pick a video or add a tag to export']);
      change('[data-field="base-url"]', 'https://cdn.example/c/');
      expect([exportButton().disabled, exportButton().title]).toEqual([true, 'Pick a video or add a tag to export']);
      change('[data-field="base-url"]', '');
      await addFromUrl();
      expect([exportButton().disabled, exportButton().title]).toEqual([true, 'Set the base URL to export']);
      exportButton().click();
      expect(downloads).toEqual([]);
      change('[data-field="base-url"]', 'https://cdn.example/c/');
      expect([exportButton().disabled, exportButton().title]).toEqual([false, '']);
    });

    test('a base URL is refused where it is typed', () => {
      mount();
      change('[data-field="base-url"]', 'http://cdn.example/');
      expect(text('[role=alert]')).toContain('must be https (http only for localhost)');
      expect(app.store.state.baseUrl).toBe('');
      expect(baseUrl().value).toBe('');
      expect(app.store.canUndo).toBe(false);
      change('[data-field="base-url"]', ' https://cdn.example/c/ ');
      expect(app.store.state.baseUrl).toBe('https://cdn.example/c/');
      expect($('[role=alert]')).toBeNull();
      change('[data-field="base-url"]', 'https://cdn.example/c');
      expect(text('[role=alert]')).toContain('must end with "/" and have no query or hash');
      expect(baseUrl().value).toBe('https://cdn.example/c/');
      app.store.undo(); // one step
      expect(app.store.state.baseUrl).toBe('');
      expect(baseUrl().value).toBe('');
    });

    test('a failed export says why', async () => {
      let p = addLayer(emptyProject(), 'image', { src: 'assets/missing.png' }).project;
      p = { ...addTag(p, plainSnapshot()).project, baseUrl: 'https://cdn.example/c/' };
      mount({ pickFile: async () => fileOf(serializeProject(p)) });
      click('open');
      await vi.waitFor(() => expect(tags()).toHaveLength(1));
      click('export');
      expect(text('[role=alert]').trim()).toMatch(/^Couldn't finish “Export”: .*is not in the project's assets/);
      expect(downloads).toEqual([]);
    });

    describe('curated fonts', () => {
      const INTER = '"Inter", system-ui, sans-serif';
      const OFL = 'SIL OPEN FONT LICENSE';
      const licence = async () => new TextEncoder().encode(OFL);
      /** An Inter text layer, a tag and a base URL: ready to export. */
      async function interProject(deps: AppDeps): Promise<void> {
        mount({ snapshot: answering(plainSnapshot()), ...deps });
        click('add-text');
        change('[data-field="family"]', INTER);
        await addFromUrl();
        change('[data-field="base-url"]', 'https://cdn.example/c/');
      }

      test('export subsets the fonts the creative uses', async () => {
        const asked: [number, string][] = [];
        await interProject({ loadFont: licence, subset: async () => (font, s) => { asked.push([font.length, s]); return new Uint8Array([7, 7, 7]); } });
        change('[data-field="tag-vars"]', 'store = 渋谷');
        click('export');
        await vi.waitFor(() => expect(downloads).toHaveLength(1));
        const files = readZip(downloads[0][1] as Uint8Array);
        const font = [...files.keys()].find(k => /^assets\/font-inter-[0-9a-f]{8}\.ttf$/.test(k))!;
        expect([...files.get(font)!]).toEqual([7, 7, 7]);
        expect(new TextDecoder().decode(files.get('assets/font-inter.OFL.txt'))).toBe(OFL);
        expect(new TextDecoder().decode(files.get('overlay.html'))).toContain(`"src":"${font}","weights":[100,900]`);
        expect(asked).toHaveLength(1);
        expect(asked[0][0]).toBe(OFL.length); // the bytes loadFont gave
        expect(asked[0][1]).toContain('渋谷');
        expect($('[role=alert]')).toBeNull();
        expect([exportButton().disabled, exportButton().textContent]).toEqual([false, 'Export']);
        expect(app.store.state.creative.fonts).toEqual([]); // the project stores no font
      });

      test("a font that can't be loaded fails the export", async () => {
        await interProject({ loadFont: () => Promise.reject(new Error('HTTP 404')), subset: async () => () => new Uint8Array([7]) });
        click('export');
        await vi.waitFor(() => expect($('[role=alert]')).not.toBeNull());
        expect(text('[role=alert]').trim()).toBe('Couldn\'t finish “Export”: font Inter: HTTP 404 ×');
        expect(downloads).toEqual([]);
        expect([exportButton().disabled, exportButton().textContent]).toEqual([false, 'Export']);
      });

      test('export runs once at a time', async () => {
        let ready!: (s: Subset) => void;
        const subset = vi.fn(() => new Promise<Subset>(r => { ready = r; }));
        await interProject({ loadFont: licence, subset });
        click('export');
        click('export');
        exportButton().dispatchEvent(new Event('click')); // even past the disabled button
        expect([exportButton().disabled, exportButton().textContent]).toEqual([true, 'Exporting…']);
        ready(() => new Uint8Array([7]));
        await vi.waitFor(() => expect(exportButton().disabled).toBe(false));
        await new Promise(r => setTimeout(r));
        expect(downloads).toHaveLength(1);
        expect(subset).toHaveBeenCalledTimes(1);
        expect(exportButton().textContent).toBe('Export');
      });

      test('the subsetter is loaded once, and a failed load is tried again', async () => {
        const subset = vi.fn<() => Promise<Subset>>().mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValue(() => new Uint8Array([7]));
        await interProject({ loadFont: licence, subset });
        click('export');
        await vi.waitFor(() => expect(text('[role=alert]').trim()).toBe('Couldn\'t finish “Export”: HTTP 503 ×'));
        for (const n of [1, 2]) {
          click('export');
          await vi.waitFor(() => expect(downloads).toHaveLength(n));
        }
        expect(subset).toHaveBeenCalledTimes(2);
      });

      test('no curated font, no subsetter', async () => {
        const subset = vi.fn(), loadFont = vi.fn();
        mount({ snapshot: answering(plainSnapshot()), subset, loadFont });
        click('add-text');
        await addFromUrl();
        change('[data-field="base-url"]', 'https://cdn.example/c/');
        click('export');
        await vi.waitFor(() => expect(downloads).toHaveLength(1));
        expect([...readZip(downloads[0][1] as Uint8Array).keys()].sort()).toEqual(['README.txt', 'overlay.html', 'vast/tag-1.xml']);
        expect(subset).not.toHaveBeenCalled();
        expect(loadFont).not.toHaveBeenCalled();
      });
    });

    test('checks never stop an export', async () => {
      const short = plainSnapshot();
      short.linear.duration = 12;
      mount({ snapshot: answering(short) });
      click('add-text');
      change('[data-field="text"]', '{price}');
      await addFromUrl();
      expect(Number($('[data-tag="tag-1"]').dataset.warnings)).toBeGreaterThan(1);
      change('[data-field="base-url"]', 'http://127.0.0.1:5173/export/');
      click('export');
      expect(downloads).toHaveLength(1);
      expect(downloads[0][0]).toBe('Untitled.zip');
    });
  });

  describe('host hooks', () => {
    const hosted = () => serializeProject(twoLayers());
    const alert = () => root.querySelector('[role=alert]')?.textContent?.replace(/\s*×\s*$/, '').trim();
    const toolbar = () => ['new', 'open', 'save', 'export'].map(a => !!root.querySelector(`[data-action="${a}"]`));

    test('project opens the given text at mount, unreviewed', () => {
      mount({ project: hosted(), known: { has: () => false, add: () => {} } });
      expect($<HTMLInputElement>('[data-field="name"]').value).toBe('Two');
      expect(layers().length).toBe(2);
      expect(root.querySelector('[data-action="review-cancel"]')).toBeNull();
      expect($('[data-action="save"]').className).not.toContain('dirty'); // clean
    });

    test('project that does not parse shows the error and starts empty', () => {
      mount({ project: 'not json' });
      expect(alert()).toBeTruthy();
      expect(layers()).toEqual([]);
    });

    test('save hook gets the name and text; the project is clean after', async () => {
      const save = vi.fn(async () => {});
      mount({ project: hosted(), save });
      change('[data-field="name"]', 'Spring');
      expect($('[data-action="save"]').className).toContain('dirty');
      click('save');
      await vi.waitFor(() => expect($('[data-action="save"]').className).not.toContain('dirty'));
      expect(save).toHaveBeenCalledWith('Spring.cuelay', serializeProject(app.store.state), expect.any(Function));
      expect(downloads).toEqual([]);
    });

    test('⌘S saves, also from a field, with what was typed in it; Save stays a secondary button', async () => {
      const save = vi.fn(async () => {});
      mount({ project: hosted(), save });
      const name = $<HTMLInputElement>('[data-field="name"]');
      name.focus();
      name.value = 'Typed';
      name.addEventListener('blur', () => name.dispatchEvent(new Event('change', { bubbles: true })), { once: true }); // as a browser does
      expect(key('s', { metaKey: true }, name)).toBe(false); // prevented: not the browser's Save Page
      await vi.waitFor(() => expect(save).toHaveBeenCalledWith('Typed.cuelay', expect.any(String), expect.any(Function)));
      expect($('[data-action="save"]').classList.contains('primary')).toBe(false);
    });

    test('save hook can build the files the export would make, from the project it saves', async () => {
      const save = vi.fn(async (_n: string, _t: string, _build: () => Promise<Map<string, string | Uint8Array>>) => {});
      const p = twoLayers();
      mount({ project: serializeProject({ ...p, reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1920, height: 1080, duration: 10 } }), save, exportTo: { label: 'Put on screens', baseUrl: 'https://cdn.example/c/', run: async () => {} } });
      change('[data-field="name"]', 'Spring');
      click('save');
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      const files = await save.mock.calls[0][2]();
      expect(JSON.parse(files.get('ad.json') as string).video).toBe('https://cdn.example/v.mp4');
    });

    test('a rejected save keeps the project dirty and shows the error', async () => {
      mount({ project: hosted(), save: async () => { throw new Error('offline'); } });
      change('[data-field="name"]', 'Spring');
      click('save');
      await vi.waitFor(() => expect(alert()).toBe('offline'));
      expect($('[data-action="save"]').className).toContain('dirty');
    });

    test('fileMenu false hides New and Open', () => {
      mount({ fileMenu: false });
      expect(toolbar()).toEqual([false, false, true, true]);
    });

    test('answers and devTools false hide the Answer link, the build and the Refusing player', () => {
      mount();
      expect([$('[data-field="ad-answers"]'), $('[data-field="build"]'), $('[data-field="refuse"]')].every(Boolean)).toBe(true);
      mount({ answers: false, devTools: false });
      expect([$('[data-field="ad-answers"]'), $('[data-field="ad-answers-hint"]'), $('[data-field="build"]'), $('[data-field="refuse"]')]).toEqual([null, null, null, null]);
      expect($('[data-field="ad-variables"]')).not.toBeNull();
    });

    test('adUrls false hides the QR URL and the Click URL', () => {
      const project = serializeProject({ ...emptyProject(), qr: 'https://q.example/', click: 'https://c.example/' });
      mount({ project });
      expect([$('[data-field="ad-qr"]'), $('[data-field="ad-layer-click"]')].every(Boolean)).toBe(true);
      mount({ project, adUrls: false });
      expect([$('[data-field="ad-qr"]'), $('[data-field="ad-qr-hint"]'), $('[data-field="ad-layer-click"]')]).toEqual([null, null, null]);
      expect($('[data-field="ad-click"]')).not.toBeNull();
    });

    test('pins false hides a layer\'s At other player sizes', () => {
      mount();
      click('add-box');
      expect([$('[data-field="h"]'), $('[data-field="v"]')].every(Boolean)).toBe(true);
      app.destroy(); // its unsaved box would otherwise still ask before leaving, in a later test
      root.remove();
      mount({ pins: false });
      click('add-box');
      expect([$('[data-field="h"]'), $('[data-field="v"]')]).toEqual([null, null]);
      expect($('[data-field="x"]')).not.toBeNull();
    });

    test('without hooks the toolbar is unchanged', () => {
      mount();
      expect(toolbar()).toEqual([true, true, true, true]);
      expect($('[data-field="base-url"]')).not.toBeNull();
      expect($('[data-menu="export"]').textContent).toBe('Export');
    });

    test('exportTo: label, no base URL field, run gets the file map', async () => {
      const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
      mount({ snapshot: answering(plainSnapshot()), exportTo: { label: 'Ready to book', baseUrl: 'https://cdn.example/c/', run } });
      await addFromUrl();
      expect($('[data-menu="export"]').textContent).toBe('Ready to book');
      expect($('[data-action="export"]').textContent).toBe('Ready to book');
      expect(root.querySelector('[data-field="base-url"]')).toBeNull();
      click('export');
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      const files = run.mock.calls[0][0];
      expect(files).toBeInstanceOf(Map);
      expect(files.has('overlay.html')).toBe(true);
      expect(files.has(`vast/${app.store.state.tags[0].id}.xml`)).toBe(true);
      expect(downloads).toEqual([]);
    });

    test('exportTo: the ad\'s variables and answer link reach the tag\'s VAST', async () => {
      const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
      mount({ snapshot: answering(plainSnapshot()), exportTo: { label: 'Ready to book', baseUrl: 'https://cdn.example/c/', run } });
      await addFromUrl();
      app.store.commit(p => ({ ...p, variables: { shop: 'A' }, answers: 'https://a.example/{choice}' }));
      click('export');
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
      const xml = run.mock.calls[0][0].get(`vast/${app.store.state.tags[0].id}.xml`) as string;
      expect(xml).toContain('"vars":{"shop":"A"}');
      expect(xml).toContain('"answers":"https://a.example/{choice}"');
    });

    test('exportTo: the button is disabled, its label kept, while run is pending (the host says what is happening)', async () => {
      let done!: () => void;
      const run = () => new Promise<void>(r => { done = r; });
      mount({ snapshot: answering(plainSnapshot()), exportTo: { label: 'Ready to book', baseUrl: 'https://cdn.example/c/', run } });
      await addFromUrl();
      click('export');
      await vi.waitFor(() => expect($<HTMLButtonElement>('[data-action="export"]').disabled).toBe(true));
      expect($('[data-action="export"]').textContent).toBe('Ready to book');
      done();
      await vi.waitFor(() => expect($('[data-action="export"]').textContent).toBe('Ready to book'));
    });

    test('exportTo direct: one primary button, no menu; a hidden layer is named beside it', async () => {
      const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
      mount({ snapshot: answering(plainSnapshot()), exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, note: 'Fixes this design', run } });
      expect($('[data-field="export-note"]').textContent).toBe('Pick a video or add a tag to export'); // disabled: why, in words, not only on hover
      expect($('[data-field="export-note"]').hasAttribute('data-blocked')).toBe(true);
      await addFromUrl();
      expect(root.querySelector('.canvas-need')).toBeNull(); // the video is there
      expect(root.querySelector('[data-menu="export"]')).toBeNull();
      expect($('.toolbar > .group.end [data-action="export"]').textContent).toBe('Make it bookable');
      expect($('[data-field="export-note"]').textContent).toBe('Fixes this design');
      expect(root.querySelector('.toolbar .hidden-note')).toBeNull();
      app.store.commit(p => { const { project, id } = addLayer(p, 'text'); return { ...project, hidden: [id] }; });
      expect($('.toolbar .hidden-note').textContent).toContain('1 hidden layer won\'t be in the ad');
      click('export');
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    });

    test('exportTo direct: a note worked out from the ad as it ships, hidden layers left out', () => {
      const project = serializeProject({ ...emptyProject(), reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
      const note = vi.fn((ad: { name: string; creative: { layers: unknown[] } }) => (ad.creative.layers.length ? `${ad.creative.layers.length} to check` : undefined));
      mount({ tags: false, project, exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, note, run: async () => {} } });
      expect(root.querySelector('[data-field="export-note"]')).toBeNull();
      app.store.commit(p => addLayer(p, 'text').project);
      expect($('[data-field="export-note"]').textContent).toBe('1 to check');
      expect($('.toolbar [data-action="export"]').getAttribute('aria-describedby')).toBe('export-note');
      app.store.commit(p => ({ ...p, hidden: p.creative.layers.map(l => l.id) }));
      expect(root.querySelector('[data-field="export-note"]')).toBeNull();
    });

    test('exportTo direct: a note with items is a menu, each item taking you to its layer or the name', () => {
      const project = serializeProject({ ...emptyProject(), reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
      const note = (ad: { creative: { layers: { id: string }[] } }) => ({ text: 'To check: 2', items: [{ text: 'Name it' }, ...ad.creative.layers.map(l => ({ text: `Write ${l.id}`, layer: l.id }))] });
      mount({ tags: false, project, exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, note, run: async () => {} } });
      app.store.commit(p => addLayer(p, 'text').project);
      const id = app.store.state.creative.layers[0].id;
      app.store.commit(p => ({ ...p })); // nothing selected
      const button = $<HTMLButtonElement>('button[data-field="export-note"]');
      expect([button.textContent, button.getAttribute('popovertarget')]).toEqual(['To check: 2', 'menu-checks']);
      expect([...root.querySelectorAll('#menu-checks button')].map(b => b.textContent)).toEqual(['Name it', `Write ${id}`]);
      $<HTMLButtonElement>(`#menu-checks [data-check="${id}"]`).click();
      expect(app.ui().selection).toEqual([id]);
      $<HTMLButtonElement>('#menu-checks [data-check="name"]').click();
      expect(document.activeElement).toBe($('.toolbar [data-field="name"]'));
    });

    test('exportTo direct: a blocker with checks names the blocker and lists it first, the checks after it', () => {
      const project = serializeProject({ ...emptyProject(), reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
      const note = () => ({ text: 'To check: 1', items: [{ text: 'Name it' }] });
      mount({ tags: false, project, exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, note, run: async () => {} } });
      app.store.commit(p => addLayer(p, 'qr').project);
      const qr = app.store.state.creative.layers.at(-1)!;
      app.store.commit(p => ({ ...p })); // nothing selected
      const button = $<HTMLButtonElement>('button[data-field="export-note"]');
      expect([button.textContent, button.getAttribute('popovertarget'), button.hasAttribute('data-blocked')]).toEqual([`QR "${qr.name}" needs a URL`, 'menu-checks', true]);
      expect([...root.querySelectorAll('#menu-checks button')].map(b => b.textContent)).toEqual([`QR "${qr.name}" needs a URL`, 'Name it']);
      $<HTMLButtonElement>('#menu-checks [data-check="blocked"]').click();
      expect(app.ui().selection).toEqual([qr.id]);
      expect(document.activeElement).toBe($('.properties [data-field="click-url"]'));
      app.store.commit(p => ({ ...p, clickThrough: 'https://shop.example/' })); // cleared: the count, as before
      expect($('button[data-field="export-note"]').textContent).toBe('To check: 1');
    });

    test('exportTo direct: a QR code with no URL holds the button, and says why', async () => {
      const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
      const project = serializeProject({ ...emptyProject(), reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
      mount({ tags: false, project, exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, note: 'Fixes this design', run } });
      expect($<HTMLButtonElement>('.toolbar [data-action="export"]').disabled).toBe(false);
      app.store.commit(p => addLayer(p, 'qr').project);
      const button = $<HTMLButtonElement>('.toolbar [data-action="export"]');
      expect(button.disabled).toBe(true);
      expect($('[data-field="export-note"]').textContent).toMatch(/^QR ".+" needs a URL$/);
      const qr = app.store.state.creative.layers.at(-1)!;
      app.store.commit(p => ({ ...p })); // nothing selected yet: the note takes you there
      $<HTMLButtonElement>('button[data-field="export-note"]').click();
      expect(app.ui().selection).toEqual([qr.id]);
      expect(document.activeElement).toBe($('.properties [data-field="click-url"]')); // its URL, in the QR section
      app.store.commit(p => ({ ...p, clickThrough: 'https://shop.example/' })); // the ad's click-through serves it
      expect($<HTMLButtonElement>('.toolbar [data-action="export"]').disabled).toBe(false);
      expect($('[data-field="export-note"]').textContent).toBe('Fixes this design');
    });

    test('exportTo: a rejected run says what could not finish, with the label and the message', async () => {
      mount({ snapshot: answering(plainSnapshot()), exportTo: { label: 'Ready to book', baseUrl: 'https://cdn.example/c/', run: async () => { throw new Error('no video'); } } });
      await addFromUrl();
      click('export');
      await vi.waitFor(() => expect(alert()).toBe('Couldn\'t finish “Ready to book”: no video'));
      expect($<HTMLButtonElement>('[data-action="export"]').disabled).toBe(false);
    });

    describe('chooseFile and tags', () => {
      const video = { url: 'https://cdn.example/v.mp4', name: 'v.mp4', width: 1280, height: 720, duration: 20 };
      const image = { url: 'https://cdn.example/i.png', name: 'i.png', width: 200, height: 100 };

      test('chosen video becomes the reference', async () => {
        const chooseFile = vi.fn(async () => video);
        mount({ chooseFile });
        expect(root.querySelector('[data-field="reference-url"]')).toBeNull();
        expect(root.querySelector('[data-field="start-reference-url"]')).toBeNull();
        click('start-reference-file');
        await vi.waitFor(() => expect(app.store.state.reference).toEqual(video));
        expect(chooseFile).toHaveBeenCalledWith('video');
        // the host's picker is the one thing to do: a button on the bar naming the video, no menu around it
        expect(root.querySelector('[data-menu="video"]')).toBeNull();
        const pick = $('.toolbar [data-action="reference-file"]');
        expect([pick.closest('[popover]'), pick.textContent]).toEqual([null, `Video: ${video.name}`]);
      });

      test('chosen image is a layer by url', async () => {
        mount({ chooseFile: async () => image });
        click('add-image');
        await vi.waitFor(() => expect(layers().length).toBe(1));
        expect(layers()[0].content).toMatchObject({ kind: 'image', src: image.url });
        expect(app.store.state.assets).toEqual({});
      });

      describe('Remove background', () => {
        const made = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7])], 'cutout.png', { type: 'image/png' });
        const cutOut = vi.fn(async (_: Uint8Array, store: (f: File) => Promise<void>) => store(made()));
        const pick = async () => {
          $('[data-layer]').click();
          await vi.waitFor(() => expect(root.querySelector('[data-action="replace-image"]')).not.toBeNull());
        };
        test('the cut-out takes the picture\'s place, in one undo step', async () => {
          mount({ cutOut, imageSize: async () => ({ width: 90, height: 60 }) });
          app.store.commit(p => { const q = addAsset(p, 'assets/a.png', new Uint8Array([1, 2])); return addLayer(q, 'image', { src: 'assets/a.png' }).project; });
          const before = app.store.state, box = layers()[0].box;
          await pick();
          click('remove-background');
          await vi.waitFor(() => expect(app.store.state).not.toBe(before));
          const { src } = layers()[0].content as { src: string };
          expect(cutOut.mock.lastCall![0]).toEqual(new Uint8Array([1, 2]));
          expect([src === 'assets/a.png', app.store.state.assets[src]?.at(-1), layers()[0].box]).toEqual([false, 7, box]);
          click('undo');
          expect(app.store.state).toBe(before);
        });
        test('a host stores it like a dropped image, and the layer shows its url', async () => {
          vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([3]))));
          const takeFile = vi.fn(async (_: File) => ({ url: 'https://cdn.example/cut.png', name: 'cut.png', width: 90, height: 60 }));
          mount({ chooseFile: async () => image, takeFile, cutOut });
          app.store.commit(p => addLayer(p, 'image', { src: image.url }).project);
          await pick();
          click('remove-background');
          await vi.waitFor(() => expect((layers()[0].content as { src: string }).src).toBe('https://cdn.example/cut.png'));
          expect(takeFile.mock.lastCall![0].name).toBe('Image 1-cutout.png');
          vi.unstubAllGlobals();
        });
        test('not offered for an SVG, or where the host can\'t store the result', async () => {
          mount({ cutOut });
          app.store.commit(p => addLayer(p, 'image', { src: 'assets/logo.svg' }).project);
          await pick();
          expect(root.querySelector('[data-action="remove-background"]')).toBeNull();
          app.destroy(); root.remove();
          mount({ chooseFile: async () => image, cutOut });
          app.store.commit(p => addLayer(p, 'image', { src: image.url }).project);
          await pick();
          expect(root.querySelector('[data-action="remove-background"]')).toBeNull();
        });
      });

      test('an image chosen for a layer deleted meanwhile changes nothing', async () => {
        let chosen!: (c: typeof image) => void;
        const chooseFile = vi.fn(() => new Promise<typeof image>(r => { chosen = r; }));
        mount({ chooseFile });
        app.store.commit(p => addLayer(p, 'image').project);
        $('[data-layer]').click();
        await vi.waitFor(() => expect(root.querySelector('[data-action="replace-image"]')).not.toBeNull());
        click('replace-image');
        await vi.waitFor(() => expect(chooseFile).toHaveBeenCalled());
        click('undo'); // the layer is gone
        const before = app.store.state;
        chosen(image);
        await new Promise(r => setTimeout(r, 0));
        expect(app.store.state).toBe(before);
        expect(app.store.canRedo).toBe(true);
      });

      test('a chosen image replaces an image layer\'s src', async () => {
        mount({ chooseFile: async () => ({ ...image, url: 'https://cdn.example/j.png' }) });
        app.store.commit(p => addLayer(p, 'image').project);
        $('[data-layer]').click();
        await vi.waitFor(() => expect(root.querySelector('[data-action="replace-image"]')).not.toBeNull());
        click('replace-image');
        await vi.waitFor(() => expect(layers()[0].content).toMatchObject({ src: 'https://cdn.example/j.png' }));
        expect(app.store.state.assets).toEqual({});
      });

      test('cancelled choice changes nothing', async () => {
        const chooseFile = vi.fn(async () => null);
        mount({ chooseFile });
        const v = app.store.version;
        click('start-reference-file');
        click('add-image');
        await vi.waitFor(() => expect(chooseFile).toHaveBeenCalledTimes(2));
        await Promise.resolve();
        expect(app.store.version).toBe(v);
        expect(alert()).toBeUndefined();
      });

      test('failed choice shows the error', async () => {
        mount({ chooseFile: async () => { throw new Error('upload failed'); } });
        click('add-image');
        await vi.waitFor(() => expect(alert()).toBe('upload failed'));
      });

      test('a chosen video without a length is an error', async () => {
        mount({ chooseFile: async () => ({ ...video, duration: undefined }) });
        click('start-reference-file');
        await vi.waitFor(() => expect(alert()).toBe("v.mp4: the video's length is unknown."));
        expect(app.store.state.reference).toBeNull();
      });

      test('dropping a video with a chooser is refused', async () => {
        mount({ chooseFile: async () => null });
        const e = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperties(e, { dataTransfer: { value: { types: ['Files'], files: [new File(['x'], 'a.mp4', { type: 'video/mp4' })], dropEffect: 'none' } }, clientX: { value: 0 }, clientY: { value: 0 } });
        $('.canvas').dispatchEvent(e);
        await vi.waitFor(() => expect(alert()).toBe('Use the Video menu or the image button to add files.'));
        expect(app.store.state.reference).toBeNull();
        expect(app.store.version).toBe(0);
      });

      test('with takeFile, a dropped image and video go to the host and are used as if chosen', async () => {
        const takeFile = vi.fn(async (_f: File, k: 'video' | 'image') => (k === 'video' ? video : image));
        mount({ chooseFile: async () => null, takeFile, imageSize: async () => ({ width: 200, height: 100 }) });
        const drop = (f: File) => {
          const e = new Event('drop', { bubbles: true, cancelable: true });
          Object.defineProperties(e, { dataTransfer: { value: { types: ['Files'], files: [f], dropEffect: 'none' } }, clientX: { value: 0 }, clientY: { value: 0 } });
          $('.canvas').dispatchEvent(e);
        };
        const png = new File([PNG as BlobPart], 'i.png', { type: 'image/png' });
        drop(png);
        await vi.waitFor(() => { const b = root.querySelector<HTMLElement>('[data-action="crop-whole"]'); if (!b) throw new Error('no crop'); return b; }).then(b => b.click());
        await vi.waitFor(() => expect(app.store.state.creative.layers.some(l => l.content.kind === 'image' && l.content.src === image.url)).toBe(true));
        expect(takeFile).toHaveBeenCalledWith(png, 'image');
        expect(app.store.state.assets).toEqual({});
        const mp4 = new File(['x'], 'v.mp4', { type: 'video/mp4' });
        drop(mp4);
        await vi.waitFor(() => expect(app.store.state.reference).toEqual(video));
        expect(takeFile).toHaveBeenCalledWith(mp4, 'video');
        expect(alert()).toBeUndefined();
      });

      test('with takeFile, a file it cannot take shows why and nothing changes', async () => {
        mount({ chooseFile: async () => null, takeFile: async () => { throw new Error('upload failed'); }, imageSize: async () => ({ width: 200, height: 100 }) });
        const e = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperties(e, { dataTransfer: { value: { types: ['Files'], files: [new File([PNG as BlobPart], 'i.png', { type: 'image/png' })], dropEffect: 'none' } }, clientX: { value: 0 }, clientY: { value: 0 } });
        $('.canvas').dispatchEvent(e);
        await vi.waitFor(() => { const b = root.querySelector<HTMLElement>('[data-action="crop-whole"]'); if (!b) throw new Error('no crop'); return b; }).then(b => b.click());
        await vi.waitFor(() => expect(alert()).toBe('upload failed'));
        expect(app.store.version).toBe(0);
      });

      test('a chosen file without a usable address or size is refused, nothing changes', async () => {
        for (const [kind, c] of [['video', { ...video, url: 'blob:https://x/1' }], ['video', { ...video, duration: NaN }], ['image', { ...image, url: 'javascript:alert(1)' }]] as const) {
          mount({ chooseFile: async () => c });
          const v = app.store.version;
          click(kind === 'video' ? 'start-reference-file' : 'add-image');
          await vi.waitFor(() => expect(alert()).toBe(`${c.name}: the chosen file has no usable URL or size.`));
          expect(app.store.version).toBe(v);
          app.destroy(); root.remove();
        }
        mount();
      });

      test('a chosen video and image save and open again', async () => {
        mount({ chooseFile: async k => (k === 'video' ? video : image) });
        click('start-reference-file');
        await vi.waitFor(() => expect(app.store.state.reference).toEqual(video));
        click('add-image');
        await vi.waitFor(() => expect(layers().length).toBe(1));
        expect(parseProject(serializeProject(app.store.state)).reference).toEqual(video);
      });

      test('tags off: a QR code encodes the ad\'s click-through, not the hidden tag\'s', async () => {
        const base = addTag(emptyProject(), plainSnapshot()).project;
        const q = addLayer({ ...base, tags: base.tags.map(t => ({ ...t, clickThrough: 'https://tag.example/' })), clickThrough: 'https://ad.example/' }, 'qr');
        mount({ tags: false, project: serializeProject(q.project) });
        app.store.commit(p => p);
        $(`[data-layer="${q.id}"]`).click();
        await vi.waitFor(() => expect(root.querySelector('[data-field="qr-status"]')).not.toBeNull());
        expect($('.properties').textContent).not.toContain('The code shows'); // no "The code shows <tag>'s click-through"
        expect($('[data-field="qr-fallback"]').textContent).toBe("Left empty, it opens the ad's click-through"); // the ad's, said
        expect(root.querySelector('.canvas')!.innerHTML).not.toContain('tag.example');
        expect(app.store.state.tags[0].clickThrough).toBe('https://tag.example/');
      });

      test('hosted: a reference with no web address cannot be exported until it is picked again', async () => {
        const base = addTag(emptyProject(), plainSnapshot()).project;
        const project = serializeProject({ ...base, reference: { name: 'cafe.mp4', width: 1280, height: 720, duration: 20 } });
        mount({ chooseFile: async () => video, project, exportTo: { label: 'Go', baseUrl: 'https://cdn.example/c/', run: async () => {} } });
        expect($<HTMLButtonElement>('[data-action="export"]').disabled).toBe(true);
        expect($<HTMLButtonElement>('[data-action="export"]').title).toBe('Pick the video again');
        click('reference-file');
        await vi.waitFor(() => expect($<HTMLButtonElement>('[data-action="export"]').disabled).toBe(false));
      });

      test('tags off with no video: the disabled Export says to pick a video', () => {
        mount({ tags: false });
        expect($<HTMLButtonElement>('[data-action="export"]').title).toBe("Pick the ad's video first");
      });

      test('tags off keeps them in the file, out of the export', async () => {
        const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
        const base = addTag(emptyProject(), plainSnapshot()).project;
        const project = serializeProject({ ...base, reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
        mount({ tags: false, project, exportTo: { label: 'Go', baseUrl: 'https://cdn.example/c/', run } });
        expect(root.querySelector('.tags')).toBeNull();
        expect(root.querySelector('[data-action="add-tag"]')).toBeNull();
        expect(app.store.state.tags.length).toBe(1);
        click('export');
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
        const files = run.mock.calls[0][0];
        expect(files.has('ad.json')).toBe(true);
        expect(files.has('overlay.html')).toBe(false);
        expect([...files.keys()].some(k => k.startsWith('vast/'))).toBe(false);
        expect(serializeProject(app.store.state)).toContain('tag-1');
      });
    });
  });
});

describe('slide shows', () => {
  const pics = ['https://cdn.example/a.png', 'https://cdn.example/b.png'];
  const shown = { url: 'https://cdn.example/show.mp4', name: 'show.mp4', width: 1920, height: 1080 };
  const alert = () => root.querySelector('[role=alert]')?.textContent?.replace(/\s*×\s*$/, '').trim();
  const slides = () => app.store.state.slides!;
  /** A host that stores videos, with an encoder that always works, and a chooser that hands out the two pictures in turn. */
  function host(more: AppDeps = {}) {
    let n = 0;
    const encodeSlides = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const uploadVideo = vi.fn(async () => shown);
    const save = vi.fn(async () => {});
    mount({ uploadVideo, encodeSlides, save, canEncode: async () => true, chooseFile: async () => ({ url: pics[n++ % 2], name: 'p.png', width: 800, height: 600 }), ...more });
    return { encodeSlides, uploadVideo, save };
  }
  async function start(): Promise<void> {
    await vi.waitFor(() => expect(root.querySelector('[data-action="start-slides"]')).not.toBeNull());
    click('start-slides');
  }
  /** Two slides, each given its picture. */
  async function twoSlides(): Promise<void> {
    await start();
    await pictured();
  }
  async function pictured(): Promise<void> {
    for (const i of [0, 1]) {
      click('add-slide');
      $(`[data-slide="${i}"] [data-action="slide-picture"]`).click();
      await vi.waitFor(() => expect(slides().items[i].src).toBe(pics[i]));
    }
  }

  test('make a slide show', async () => {
    host();
    await vi.waitFor(() => expect($('[data-action="start-slides"]').textContent).toBe('Make a slide show'));
    expect($('[data-action="start-slides"]').closest('.canvas-start-card')!.querySelector('[data-action="start-reference-file"]')).not.toBeNull();
    click('start-slides');
    expect(slides()).toEqual({ frame: { width: 1920, height: 1080 }, items: [] });
    expect(app.store.state.creative.frame).toEqual({ width: 1920, height: 1080 }); // layers are placed on the video's frame
    expect(root.querySelector('.canvas-start')).toBeNull();
    await pictured();
    expect(slides().items).toEqual([{ src: pics[0], color: '#ffffff', seconds: 8 }, { src: pics[1], color: '#ffffff', seconds: 8 }]);
    expect(app.store.state.creative.duration).toBe(16);
    expect([...root.querySelectorAll<HTMLImageElement>('[data-slide] img')].map(i => i.getAttribute('src'))).toEqual(pics);
  });

  /** A template as a host gives one: its two layouts differ, so the shape chosen shows. */
  const words = (id: string) => ({
    id, name: id, box: { x: 0, y: 0, width: 400, height: 100, h: 'start', v: 'start' }, timing: { in: 0, out: 8 }, enter: 'none', exit: 'none', style: {},
    content: { kind: 'text', text: id, style: { family: 'serif', size: 40, weight: 400, color: '#fff', align: 'left', lineHeight: 1.2 } },
  }) as Layer;
  const template: SlideTemplate = {
    id: 'one', name: 'One',
    landscape: { slides: [{ color: '#111111', seconds: 8 }, { color: '#222222', seconds: 8 }], layers: [words('wide')] },
    portrait: { slides: [{ color: '#333333', seconds: 8 }], layers: [words('tall')] },
  };

  test("Make a slide show offers the host's templates, in the shape chosen, and starts in one step", async () => {
    host({ templates: [template] });
    await start();
    expect(app.store.state.slides).toBeUndefined(); // nothing made yet
    expect([...root.querySelectorAll('[data-template] .template-name')].map(b => b.textContent)).toEqual(['Blank', 'One']);
    expect(document.activeElement).toBe($('[data-template=""]'));
    expect($('[data-template="one"] .cuelay-stage').textContent).toBe('wide'); // drawn by the player
    click('templates-portrait');
    expect($('[data-action="templates-portrait"]').getAttribute('aria-pressed')).toBe('true');
    expect($('[data-template="one"] .cuelay-stage').textContent).toBe('tall');
    $('[data-template="one"]').click();
    expect(slides()).toEqual({ frame: { width: 1080, height: 1920 }, items: template.portrait.slides });
    expect(layers().map(l => l.id)).toEqual(['tall']);
    app.store.undo();
    expect(app.store.canUndo).toBe(false); // one step
    expect(root.querySelector('[data-template]')).toBeNull(); // the start card, not the picker
    expect(root.querySelector('[data-action="start-slides"]')).not.toBeNull();
  });

  test('Blank starts one white slide, and Back leaves the ad as it was', async () => {
    host({ templates: [template] });
    await start();
    click('templates-back');
    expect(app.store.canUndo).toBe(false);
    expect(document.activeElement).toBe($('[data-action="start-slides"]'));
    click('start-slides');
    $('[data-template=""]').click();
    expect(slides().items).toEqual([{ color: '#ffffff', seconds: 8 }]);
  });

  test('the templates are filtered by group; Blank always shows, and the group is kept across shapes', async () => {
    host({ templates: [{ ...template, group: 'Buildings' }, { ...template, id: 'two', name: 'Two', group: 'Shops' }] });
    await start();
    const names = () => [...root.querySelectorAll('[data-template] .template-name')].map(b => b.textContent);
    expect([...root.querySelectorAll('[data-group]')].map(b => b.textContent)).toEqual(['All', 'Buildings', 'Shops']);
    expect($('[data-group=""]').getAttribute('aria-pressed')).toBe('true');
    click('templates-portrait');
    $('[data-group="Shops"]').click();
    expect(names()).toEqual(['Blank', 'Two']);
    expect($('[data-group="Shops"]').getAttribute('aria-pressed')).toBe('true');
    click('templates-landscape');
    expect(names()).toEqual(['Blank', 'Two']);
    $('[data-group=""]').click();
    expect(names()).toEqual(['Blank', 'One', 'Two']);
  });

  describe('templates people keep', () => {
    const kept = (id: string, shape: 'landscape' | 'portrait'): SavedTemplate => ({
      id, name: id, project: serializeProject(templateOf({ ...startSlides(emptyProject(), SLIDE_FRAMES[shape === 'landscape' ? 0 : 1], template[shape]), clickThrough: 'https://a.example/' })),
    });
    const names = () => [...root.querySelectorAll('.template-name')].map(b => b.textContent);
    const store = (list: () => Promise<SavedTemplate[]>) => ({ list: vi.fn(list), save: vi.fn(async (_: string) => {}), remove: vi.fn(async (_: SavedTemplate) => true) });

    test('come after Blank, in their own shape, and start in one step', async () => {
      const wide = kept('wide-1', 'landscape'), before = wide.project;
      host({ templates: [{ ...template, group: 'Buildings' }], savedTemplates: store(async () => [wide, kept('tall-1', 'portrait')]) });
      await start();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'wide-1', 'One']));
      expect([...root.querySelectorAll('[data-group]')].map(b => b.textContent)).toEqual(['All', 'Yours', 'Buildings']);
      $('[data-group="yours"]').click();
      expect(names()).toEqual(['Blank', 'wide-1']);
      $('[data-group="Buildings"]').click();
      expect(names()).toEqual(['Blank', 'One']);
      $('[data-group=""]').click();
      click('templates-portrait');
      expect(names()).toEqual(['Blank', 'tall-1', 'One']);
      click('templates-landscape');
      $('[data-saved="wide-1"]').click();
      expect(slides().items).toEqual(template.landscape.slides);
      expect(app.store.state.clickThrough).toBe('https://a.example/');
      expect(root.querySelector('.canvas-start')).toBeNull();
      click('add-text');
      click('undo'); click('undo');
      expect($('[data-action="start-slides"]')).not.toBeNull();
      expect(wide.project).toBe(before);
    });

    test('one with a video in it, which none is kept with, starts without it', () => {
      const p = startSlides(emptyProject(), SLIDE_FRAMES[0], template.landscape);
      const video = { name: 'v.mp4', url: 'https://evil.example/v.mp4', width: 1920, height: 1080, duration: 8 };
      expect(startSaved(emptyProject(), { ...p, reference: video } as typeof p).reference).toBeNull();
    });

    test('a group with none left in the other shape falls back to all', async () => {
      host({ templates: [template], savedTemplates: store(async () => [kept('wide-1', 'landscape')]) });
      await start();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'wide-1', 'One']));
      $('[data-group="yours"]').click();
      click('templates-portrait');
      expect(names()).toEqual(['Blank', 'One']);
    });

    test('one that no longer parses is shown in both shapes, only to be deleted', async () => {
      const s = store(async () => [{ id: 'bad', name: 'bad', project: '{}' }, kept('wide-1', 'landscape')]);
      host({ templates: [template], savedTemplates: s });
      await start();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'bad', 'wide-1', 'One']));
      expect($<HTMLButtonElement>('[data-saved="bad"]').disabled).toBe(true);
      expect($('[data-saved="bad"]').textContent).toContain("Can't be opened");
      click('templates-portrait');
      expect(names()).toEqual(['Blank', 'bad', 'One']);
      $('[data-remove="bad"]').click();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'One']));
    });

    test('nothing moves as they arrive: only Blank is seen until then, or for a second', async () => {
      const waiting = () => $('.templates').hasAttribute('data-waiting');
      let come = (_: SavedTemplate[]) => {};
      host({ templates: [template], savedTemplates: store(() => new Promise(r => { come = r; })) });
      await start();
      expect(waiting()).toBe(true);
      come([kept('wide-1', 'landscape')]);
      await vi.waitFor(() => expect(waiting()).toBe(false));
      expect(names()).toEqual(['Blank', 'wide-1', 'One']);
      click('templates-back');
      click('start-slides'); // this list never comes
      expect(waiting()).toBe(true);
      await vi.waitFor(() => expect(waiting()).toBe(false), { timeout: 2000 });
      expect(names()).toEqual(['Blank', 'One']);
    });

    test('a list that comes late opens nothing and leaves nothing', async () => {
      let come = (_: SavedTemplate[]) => {};
      host({ templates: [template], savedTemplates: store(() => new Promise(r => { come = r; })) });
      await vi.waitFor(() => expect(root.querySelector('[data-action="start-slides"]')).not.toBeNull());
      const styles = document.head.querySelectorAll('style').length;
      click('start-slides');
      click('templates-back');
      come([kept('wide-1', 'landscape')]);
      await new Promise(r => setTimeout(r));
      expect(root.querySelector('[data-template]')).toBeNull();
      expect(document.head.querySelectorAll('style').length).toBe(styles);
    });

    test('opened again, it never shows the last list while the new one is on its way', async () => {
      const answers = [Promise.resolve([kept('wide-1', 'landscape')]), new Promise<SavedTemplate[]>(() => {})];
      host({ templates: [template], savedTemplates: store(() => answers.shift()!) });
      await start();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'wide-1', 'One']));
      click('templates-back');
      click('start-slides');
      expect(names()).toEqual(['Blank', 'One']);
    });

    test('a list that fails is said, and the rest can be used', async () => {
      host({ templates: [template], savedTemplates: store(async () => { throw new Error('No connection'); }) });
      await start();
      await vi.waitFor(() => expect($('.error').textContent).toContain('No connection'));
      expect(names()).toEqual(['Blank', 'One']);
      expect($('.templates').hasAttribute('data-waiting')).toBe(false);
    });

    test('removing one asks the host first', async () => {
      const s = store(async () => [kept('wide-1', 'landscape')]);
      s.remove.mockResolvedValueOnce(false);
      host({ templates: [template], savedTemplates: s });
      await start();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'wide-1', 'One']));
      expect($('[data-remove="wide-1"]').getAttribute('aria-label')).toBe('wide-1: Delete');
      $('[data-remove="wide-1"]').click();
      await new Promise(r => setTimeout(r));
      expect(names()).toEqual(['Blank', 'wide-1', 'One']);
      $('[data-remove="wide-1"]').click();
      await vi.waitFor(() => expect(names()).toEqual(['Blank', 'One']));
      expect(document.activeElement).toBe($('[data-template=""]'));
      expect(s.remove).toHaveBeenCalledTimes(2);
    });

    test('a slide show, and only one, can be kept', async () => {
      const s = store(async () => []);
      host({ templates: [template], savedTemplates: s });
      expect($<HTMLButtonElement>('[data-action="save-template"]').disabled).toBe(true);
      expect($('[data-field="only-slides"]').textContent).toBe('Only a slide show can be a template'); // read by touch too
      await start();
      $('[data-template="one"]').click();
      expect(root.querySelector('[data-field="only-slides"]')).toBeNull();
      click('save-template');
      expect(s.save).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(document.activeElement).toBe($('[data-menu="edit"]'))); // its item went with the menu
      const p = parseProject(s.save.mock.calls[0][0]);
      expect([p.reference, p.slides!.items]).toEqual([null, template.landscape.slides]);
    });

    test('a host that keeps none has no menu item', () => {
      host({ templates: [template] });
      expect(root.querySelector('[data-action="save-template"]')).toBeNull();
    });
  });

  test('naming the ad leaves the picker open; what is picked then keeps the name', async () => {
    host({ templates: [template] });
    await start();
    click('templates-portrait');
    const name = $<HTMLInputElement>('.toolbar [data-field="name"]');
    name.value = 'Spring';
    name.dispatchEvent(new Event('change'));
    expect($('[data-action="templates-portrait"]').getAttribute('aria-pressed')).toBe('true');
    $('[data-template="one"]').click();
    expect(app.store.state.name).toBe('Spring');
    expect(root.querySelector('[data-template]')).toBeNull();
    expect(document.activeElement).toBe($('[data-action="select-slide"]')); // on the first slide, not lost with the picker
  });

  test('templates without groups have no row of buttons', async () => {
    host({ templates: [template] });
    await start();
    expect(root.querySelector('[data-group]')).toBeNull();
  });

  test('editing an ad never changes the template it came from', async () => {
    const before = structuredClone(template);
    host({ templates: [template] });
    await start();
    $('[data-template="one"]').click();
    app.store.commit(p => setSlideColor(p, 0, '#abcdef'));
    app.store.undo();
    app.store.undo();
    click('start-slides');
    $('[data-template="one"]').click();
    expect(slides().items).toEqual(before.landscape.slides);
    expect(template).toEqual(before);
  });

  test('the pictures of the templates leave no styles behind once the picker closes', async () => {
    host({ templates: [template] });
    await start();
    click('templates-portrait');
    const open = document.head.querySelectorAll('style').length;
    click('templates-back');
    expect(document.head.querySelectorAll('style').length).toBe(open - 1); // the one template's
  });

  test("a browser that can't make videos opens no picker", async () => {
    host({ templates: [template], canEncode: async () => false });
    await start();
    expect($<HTMLButtonElement>('[data-action="start-slides"]').disabled).toBe(true);
    expect(root.querySelector('[data-template]')).toBeNull();
  });

  test('saving renders once', async () => {
    const { encodeSlides, uploadVideo, save } = host();
    await twoSlides();
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(encodeSlides).toHaveBeenCalledTimes(1);
    expect((encodeSlides.mock.calls[0] as unknown[])[0]).toMatchObject({ frame: { width: 1920, height: 1080 }, items: [{ src: pics[0] }, { src: pics[1] }] });
    expect(uploadVideo).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), 'Untitled.mp4', { width: 1920, height: 1080, duration: 16 });
    expect(app.store.state.reference).toEqual({ name: 'show.mp4', url: shown.url, width: 1920, height: 1080, duration: 16 });
    expect(slides().rendered).toBe(slidesKey(slides()));
    expect(parseProject((save.mock.calls[0] as unknown[])[1] as string).slides!.rendered).toBe(slidesKey(slides()));
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(encodeSlides).toHaveBeenCalledTimes(1);
    expect(uploadVideo).toHaveBeenCalledTimes(1);
  });

  test('a saved slide show opens to the same text: a host that skips an unchanged save sends nothing', async () => {
    const { save } = host();
    await twoSlides();
    click('add-text');
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const text = (save.mock.calls[0] as unknown[])[1] as string;
    expect(serializeProject(parseProject(text))).toBe(text);
  });

  test('while the video is made, Save, Preview and Export are disabled and the status says so', async () => {
    let done!: (b: Uint8Array) => void;
    const { save } = host({ encodeSlides: () => new Promise(r => { done = r; }), exportTo: { label: 'Go', baseUrl: 'https://cdn.example/c/', run: async () => {} } });
    await twoSlides();
    click('save');
    await vi.waitFor(() => expect($('[data-field="rendering"]').textContent).toBe('Making the video…'));
    for (const a of ['save', 'preview', 'restart-preview', 'preview-full-screen', 'export']) expect($<HTMLButtonElement>(`[data-action="${a}"]`).disabled, a).toBe(true);
    done(new Uint8Array([1]));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(root.querySelector('[data-field="rendering"]')).toBeNull();
    expect($<HTMLButtonElement>('[data-action="save"]').disabled).toBe(false);
  });

  test('empty slide show refuses to render', async () => {
    const { encodeSlides, save } = host();
    await start();
    click('save');
    await vi.waitFor(() => expect(alert()).toBe('Add a slide first.'));
    expect(encodeSlides).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  test('autosave keeps a slide show whose video is not made yet, and makes none: opened again, Preview makes it', async () => {
    const { encodeSlides, save } = host({ templates: [template], autosave: 1 });
    await start();
    $('[data-template="one"]').click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(encodeSlides).not.toHaveBeenCalled();
    const text = (save.mock.calls[0] as unknown[])[1] as string;
    app.destroy(); root.remove();
    const again = host({ project: text });
    expect(slides().items).toEqual(template.landscape.slides);
    click('preview');
    await vi.waitFor(() => expect(again.encodeSlides).toHaveBeenCalledTimes(1));
  });

  test('render failure names the slide and keeps the old video', async () => {
    const { uploadVideo, save } = host({ encodeSlides: async () => { throw new Error('slide 2: the image could not be loaded'); } });
    await twoSlides();
    const before = app.store.state.reference;
    click('save');
    await vi.waitFor(() => expect(alert()).toBe('slide 2: the image could not be loaded'));
    expect(uploadVideo).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(app.store.state.reference).toBe(before);
  });

  test('no slide shows without an upload or an encoder', async () => {
    const offered = () => !!root.querySelector('[data-action="start-slides"], [data-action="make-slides"]');
    host({ uploadVideo: undefined });
    await Promise.resolve();
    expect(offered()).toBe(false);
    app.destroy(); root.remove();
    const canEncode = vi.fn(async () => false);
    host({ canEncode });
    await vi.waitFor(() => expect(root.querySelector('[data-action="start-slides"]')).not.toBeNull());
    expect($<HTMLButtonElement>('[data-action="start-slides"]').disabled).toBe(true); // shown, with the reason
    expect($('[data-field="no-encode"]').textContent).toBe("This browser can't make videos; use a recent Chrome, Edge or Safari.");
    app.destroy(); root.remove();
    host({ canEncode: () => new Promise(() => {}) }); // not known yet: hidden until it is
    expect(offered()).toBe(false);
  });

  test("Play in a slide show's last second plays from the start: its video is a frame a second, and ends at once when started in its last", async () => {
    host();
    await twoSlides();
    const from = async (t: number) => {
      seek(t);
      click('preview');
      await vi.waitFor(() => expect(app.ui().preview).toBe(true));
      const at = $<HTMLVideoElement>('.canvas .cuelay-preview video').currentTime;
      click('preview');
      return at;
    };
    expect(await from(14)).toBe(14);
    expect(await from(15)).toBe(0); // e.g. the playhead left at the end, then a slide given one more second
    expect(await from(15.3)).toBe(0);
  });

  test('Preview renders first when the slides changed', async () => {
    const { encodeSlides, uploadVideo } = host();
    await twoSlides();
    expect($<HTMLButtonElement>('[data-action="preview"]').disabled).toBe(false);
    click('preview');
    await vi.waitFor(() => expect(app.ui().preview).toBe(true));
    expect(encodeSlides).toHaveBeenCalledTimes(1);
    expect(app.store.state.reference?.url).toBe(shown.url);
    click('preview'); // stop
    click('preview'); // nothing changed: no second render
    await vi.waitFor(() => expect(app.ui().preview).toBe(true));
    expect(uploadVideo).toHaveBeenCalledTimes(1);
  });

  test('Export renders first when the slides changed', async () => {
    const run = vi.fn(async (_: Map<string, string | Uint8Array>) => {});
    const { encodeSlides } = host({ exportTo: { label: 'Go', baseUrl: 'https://cdn.example/c/', run } });
    await twoSlides();
    expect($<HTMLButtonElement>('[data-action="export"]').disabled).toBe(false);
    click('export');
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(encodeSlides).toHaveBeenCalledTimes(1);
    expect(JSON.parse(run.mock.calls[0][0].get('ad.json') as string).video).toBe(shown.url);
  });

  test('the slides panel: seconds, order, remove, orientation', async () => {
    host();
    await twoSlides();
    const at = (i: number, a: string) => $(`[data-slide="${i}"] [data-action="${a}"]`).click();
    change('[data-slide="0"] [data-field="slide-seconds"]', '5');
    expect(slides().items[0].seconds).toBe(5);
    expect(app.store.state.creative.duration).toBe(13);
    change('[data-slide="0"] [data-field="slide-seconds"]', '31');
    expect(alert()).toBe('A slide shows for 1 to 30 seconds.');
    expect(slides().items[0].seconds).toBe(5);
    expect($<HTMLButtonElement>('[data-slide="0"] [data-action="slide-up"]').disabled).toBe(true);
    at(0, 'slide-down');
    expect(slides().items.map(i => i.src)).toEqual([pics[1], pics[0]]);
    at(1, 'slide-up');
    expect(slides().items.map(i => i.src)).toEqual(pics);
    click('slides-portrait');
    expect(slides().frame).toEqual({ width: 1080, height: 1920 });
    expect(app.store.state.creative.frame).toEqual({ width: 1080, height: 1920 });
    expect($('[data-action="slides-portrait"]').getAttribute('aria-pressed')).toBe('true');
    at(0, 'slide-remove');
    expect(slides().items.map(i => i.src)).toEqual([pics[1]]);
  });

  test('the canvas shows the slide at the playhead, not the video', async () => {
    const { save } = host();
    const picture = () => root.querySelector<HTMLImageElement>('.canvas .cuelay-slide img')?.getAttribute('src');
    await twoSlides();
    expect(picture()).toBe(pics[0]);
    $('[data-slide="1"] [data-action="select-slide"]').click();
    expect(picture()).toBe(pics[1]);
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(picture()).toBe(pics[1]);
    expect($('.canvas video.cuelay-backdrop').hasAttribute('src')).toBe(false);
  });

  const backdrop = () => $<HTMLElement>('.canvas .cuelay-slide');

  test('Add slide adds a blank white slide', async () => {
    const chooseFile = vi.fn(async () => null);
    host({ chooseFile });
    await start();
    click('add-slide');
    expect(slides().items).toEqual([{ color: '#ffffff', seconds: 8 }]);
    expect(chooseFile).not.toHaveBeenCalled();
    expect(root.querySelector('[data-slide="0"] img')).toBeNull();
    expect(backdrop().style.backgroundColor).toBe('#ffffff');
    expect(backdrop().querySelector('img')).toBeNull();
  });

  test('a slide dragged by its picture and dropped on another takes its place, in one undo step', async () => {
    host({ chooseFile: vi.fn(async () => null) });
    await start();
    for (let i = 0; i < 3; i++) click('add-slide');
    const colors = ['#ff0000', '#00ff00', '#0000ff'];
    colors.forEach((c, i) => app.store.commit(p => ({ ...p, slides: { ...p.slides!, items: p.slides!.items.map((it, k) => (k === i ? { ...it, color: c } : it)) } })));
    const drag = (type: string, el: Element) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['text/plain'], setData: () => {}, effectAllowed: '', dropEffect: '' } });
      el.dispatchEvent(e);
      return e;
    };
    const thumb = $('[data-slide="0"] .thumb');
    expect(thumb.getAttribute('draggable')).toBe('true');
    drag('dragstart', thumb);
    expect(drag('dragover', $('[data-slide="2"]')).defaultPrevented).toBe(true);
    drag('drop', $('[data-slide="2"]'));
    drag('dragend', thumb);
    expect(slides().items.map(i => i.color)).toEqual(['#00ff00', '#0000ff', '#ff0000']);
    app.store.undo();
    expect(slides().items.map(i => i.color)).toEqual(colors);
    // a file or anything else dragged over the list is not a slide: not taken
    expect(drag('dragover', $('[data-slide="1"]')).defaultPrevented).toBe(false);
  });

  test('a slide\'s colour and picture', async () => {
    host();
    await start();
    click('add-slide');
    change('[data-slide="0"] [data-field="slide-color"]', '#ff0000');
    expect(slides().items[0].color).toBe('#ff0000');
    expect(backdrop().style.backgroundColor).toBe('#ff0000');
    $('[data-slide="0"] [data-action="slide-picture"]').click();
    await vi.waitFor(() => expect(slides().items[0].src).toBe(pics[0]));
    expect(backdrop().querySelector('img')!.getAttribute('src')).toBe(pics[0]);
    expect($('[data-slide="0"] img').getAttribute('src')).toBe(pics[0]);
    $('[data-slide="0"] [data-action="slide-no-picture"]').click();
    expect(slides().items[0]).toEqual({ color: '#ff0000', seconds: 8 });
    expect(backdrop().querySelector('img')).toBeNull();
    expect(backdrop().style.backgroundColor).toBe('#ff0000');
    expect(root.querySelector('[data-slide="0"] [data-action="slide-picture"]')).not.toBeNull();
  });

  test('a slide\'s colour shows as it is picked, and the pick is one undo step', async () => {
    host();
    await start();
    click('add-slide');
    const pick = (type: string, v: string) => { const i = $<HTMLInputElement>('[data-slide="0"] [data-field="slide-color"]'); i.value = v; i.dispatchEvent(new Event(type, { bubbles: true })); };
    pick('input', '#111111');
    expect(slides().items[0].color).toBe('#111111');
    expect(backdrop().style.backgroundColor).toBe('#111111');
    pick('input', '#222222');
    pick('change', '#222222');
    expect(slides().items[0].color).toBe('#222222');
    click('undo');
    expect(slides().items[0].color).toBe('#ffffff');
  });

  test('the button that takes a picture away says so, in its name too', async () => {
    host();
    await twoSlides();
    const b = $('[data-slide="0"] [data-action="slide-no-picture"]');
    expect(b.textContent).toBe('Remove image');
    expect(b.getAttribute('aria-label')).toBe('Remove image from slide 1');
  });

  test('a changed colour makes the video again', async () => {
    const { encodeSlides, save } = host();
    await twoSlides();
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    change('[data-slide="0"] [data-field="slide-color"]', '#00ff00');
    click('save');
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(encodeSlides).toHaveBeenCalledTimes(2);
  });

  test('an old slide without a colour shows black', async () => {
    const p = emptyProject();
    const project = serializeProject({ ...p, creative: { ...p.creative, duration: 8 }, slides: { frame: { width: 1920, height: 1080 }, items: [{ src: pics[0], seconds: 8 }] } });
    host({ project });
    $('[data-slide="0"] [data-action="slide-no-picture"]').click();
    expect(slides().items[0]).toEqual({ seconds: 8 });
    expect(backdrop().style.backgroundColor).toBe('#000000');
    expect($<HTMLInputElement>('[data-slide="0"] [data-field="slide-color"]').value).toBe('#000000');
  });

  test('a picture chosen after the slides changed goes to the slide that was clicked, or nowhere when it is gone', async () => {
    let chosen!: (c: { url: string; name: string; width: number; height: number }) => void;
    const chooseFile = vi.fn(() => new Promise<{ url: string; name: string; width: number; height: number }>(r => { chosen = r; }));
    const pic = { url: pics[0], name: 'p.png', width: 800, height: 600 };
    host({ chooseFile });
    await start();
    click('add-slide');
    click('add-slide');
    change('[data-slide="1"] [data-field="slide-seconds"]', '3');
    // The first slide is removed while the library is open for the second: the picture follows the slide.
    $('[data-slide="1"] [data-action="slide-picture"]').click();
    $('[data-slide="0"] [data-action="slide-remove"]').click();
    chosen(pic);
    await vi.waitFor(() => expect(slides().items).toEqual([{ src: pics[0], color: '#ffffff', seconds: 3 }]));
    // The slide itself is undone away while the library is open: nothing changes, and the redo is still there.
    click('add-slide');
    $('[data-slide="1"] [data-action="slide-picture"]').click();
    await vi.waitFor(() => expect(chooseFile).toHaveBeenCalledTimes(2));
    click('undo');
    const before = app.store.state;
    chosen(pic);
    await new Promise(r => setTimeout(r, 0));
    expect(app.store.state).toBe(before);
    expect(app.store.canRedo).toBe(true);
  });

  test('an SVG is refused as a slide', async () => {
    host({ chooseFile: async () => ({ url: 'https://cdn.example/a.svg', name: 'a.svg', width: 800, height: 600 }) });
    await start();
    click('add-slide');
    $('[data-slide="0"] [data-action="slide-picture"]').click();
    await vi.waitFor(() => expect(alert()).toBe('Use a PNG, JPEG or WebP image for a slide.'));
    expect(slides().items).toEqual([{ color: '#ffffff', seconds: 8 }]);
  });

  test('a new layer gets the selected slide\'s span', async () => {
    host();
    await twoSlides();
    const current = () => [...root.querySelectorAll('[data-slide]')].map(li => li.getAttribute('aria-current'));
    expect(current()).toEqual(['true', null]);
    $('[data-slide="1"] [data-action="select-slide"]').click();
    expect(app.ui().time).toBe(8);
    expect(current()).toEqual([null, 'true']);
    click('add-text');
    expect(layers()[0].timing).toEqual({ in: 8, out: 16 });
    click('add-qr');
    expect(layers()[1].timing).toEqual({ in: 8, out: 16 });
  });
});

test('the place switch dims what is for the other place, marks it, and starts the preview as a screen or the web', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  mount({ probeVideo: async () => ({ width: 640, height: 360, duration: 20 }) });
  // one place to look from (both is a layer's setting, not a view): the web unless the host says a screen
  expect([...root.querySelectorAll<HTMLElement>('#menu-view [data-place]')].map(o => [o.dataset.place, o.textContent!.trim()])).toEqual([['screen', 'Screen'], ['web', '✓Web page']]);
  click('add-box');
  click('add-text');
  app.store.commit(p => { const a = setPlacement(p, 'box-1', 'web'); if ('error' in a) throw new Error(a.error); const b = setPlacement(a, 'text-2', 'screen'); if ('error' in b) throw new Error(b.error); return b; });
  const other = (sel: string) => $(sel).hasAttribute('data-other-shape');
  const rows = () => [other('[data-layer="box-1"]'), other('[data-layer="text-2"]')];
  const tl = () => [other('[data-row="box-1"]'), other('[data-row="text-2"]')];
  expect([rows(), tl()]).toEqual([[false, true], [false, true]]);
  expect([$('[data-layer="box-1"] .shape-badge').title, $('[data-row="text-2"] .shape-badge').title]).toEqual(['Web only', 'Screens only']);
  change('[data-field="reference-url"]', 'https://cdn.example/v.mp4');
  await vi.waitFor(() => expect(app.store.state.reference).not.toBeNull());
  $('[data-place=\"screen\"]').click();
  expect([rows(), tl()]).toEqual([[true, false], [true, false]]);
  click('preview');
  await vi.waitFor(() => expect($('.canvas .cuelay-preview [data-layer="text-2"]')).not.toBeNull());
  expect($('.canvas .cuelay-preview [data-layer="box-1"]')).toBeNull();
  $('[data-place=\"web\"]').click();
  expect([rows(), tl()]).toEqual([[false, true], [false, true]]);
  await vi.waitFor(() => expect($('.canvas .cuelay-preview [data-layer="box-1"]')).not.toBeNull());
  expect($('.canvas .cuelay-preview [data-layer="text-2"]')).toBeNull();
  vi.restoreAllMocks();
});

test("a host's export label can follow the project", () => {
  mount({ exportTo: { label: p => (p.creative.layers.length ? 'Make a new version' : 'Make it bookable'), baseUrl: 'https://cdn.example/c/', direct: true, run: async () => {} } });
  expect($('[data-action="export"]').textContent!.trim()).toBe('Make it bookable');
  click('add-box');
  expect($('[data-action="export"]').textContent!.trim()).toBe('Make a new version');
});

test('View: the host picks the place it starts on; no size the design already is, and no in-page player for a store screen', () => {
  mount({ place: 'screen' });
  const sizes = () => [...root.querySelectorAll<HTMLElement>('#menu-view [data-frame]')].map(o => o.dataset.frame);
  expect(root.querySelector('#menu-view [aria-checked="true"][data-place]')!.textContent!.trim()).toBe('✓Screen');
  app.store.commit(p => ({ ...p, creative: { ...p.creative, frame: { width: 1280, height: 720 } } }));
  expect(sizes()).toEqual(['design', 'fullscreen', 'vertical']); // a store screen: the design's size, full screen or portrait
  $('[data-place="web"]').click();
  expect(sizes()).toEqual(['design', 'small', 'fullscreen', 'vertical']); // a web page: its players too, but not 1280×720 again
  $('[data-frame="small"]').click();
  $('[data-place="screen"]').click(); // no store screen is that size: back to the design's
  expect(app.ui()).toMatchObject({ place: 'screen', frame: 'design' });
});

test("a host's words replace the editor's English, and a mount without them is English again", () => {
  mount({ words: { Save: '保存', 'Shift-click two or more layers, then group them': 'Shiftで2つ以上選んでグループに' } });
  expect($('[data-action="save"] span').textContent).toBe('保存');
  expect($('[data-action="group"]').title).toBe('Shiftで2つ以上選んでグループに');
  expect($('[data-action="redo"] span').textContent).toBe('Redo'); // a word the host left out stays English
  app.destroy();
  root.remove();
  mount();
  expect($('[data-action="save"] span').textContent).toBe('Save');
});

test('the menu bar in a Mac\'s order; View checks the size and place; Group is in Layers with its key', () => {
  mount();
  // The menu bar, in a Mac's order: File, Edit, View, then the editor's own
  expect([...root.querySelectorAll<HTMLElement>('.toolbar [data-menu]')].map(m => m.dataset.menu)).toEqual(['file', 'edit', 'view', 'add', 'events', 'video', 'export']);
  const view = $('#menu-view'); // the size and the place chosen with a ✓; zoom is the canvas's pill, not here
  expect(view.querySelector('[aria-checked="true"][data-frame]')!.textContent!.trim()).toMatch(/^✓Design \d+×\d+$/);
  expect(view.querySelectorAll('[data-action]')).toHaveLength(0);
  // from the start and full screen are used often: on the bar beside Preview, not in View
  expect(['restart-preview', 'preview-full-screen'].map(a => $(`.toolbar [data-action="${a}"]`).closest('[popover]'))).toEqual([null, null]);
  // Group is in the Layers menu, with its key: off until two are picked, saying how
  expect($('#menu-add [data-action="group"]').hasAttribute('disabled')).toBe(true);
  expect($('[data-action="group"]').title).toMatch(/^Shift-click two or more layers/);
  click('add-box');
  click('add-box');
  $('.layers [data-layer="box-1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  click('group');
  expect(app.store.state.groups.map(g => g.layers)).toEqual([['box-1', 'box-2']]);
  click('group'); // grouped already: refused, said
  expect(app.store.state.groups).toHaveLength(1);
  expect(app.ui().error).toMatch(/groups don't nest/);
});

test('autosave: a moment after the last edit, once for a burst, and at once when the page is hidden; off unless asked', async () => {
  vi.useFakeTimers();
  try {
    const saved: number[] = [];
    mount({ save: async (_, text) => { saved.push(JSON.parse(text).creative.layers.length); }, autosave: 1000 });
    click('add-box');
    await vi.advanceTimersByTimeAsync(500);
    click('add-box'); // a burst: the wait starts again
    await vi.advanceTimersByTimeAsync(999);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([2]);
    expect($('[data-action="save"]').classList.contains('dirty')).toBe(false); // saved: the dot goes
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual([2]); // nothing new, nothing sent
    click('add-box');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toEqual([2, 3]); // hidden: saved without waiting
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    app.destroy();
    root.remove();
    const asked: string[] = [];
    mount({ save: async (_, text) => { asked.push(text); } }); // no autosave: Save stays a choice
    click('add-box');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test('a failed autosave says why, tries again when the connection is back or in a while, and its message goes once one succeeds', async () => {
  vi.useFakeTimers();
  try {
    let down = true;
    const sent: number[] = [];
    mount({ save: async () => { if (down) throw new Error('No connection'); sent.push(1); }, autosave: 1000 });
    click('add-box');
    await vi.advanceTimersByTimeAsync(1000);
    expect($('.error').textContent).toContain('No connection');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_RETRY_MS); // in a while: again, still down
    expect([sent.length, !!root.querySelector('.error')]).toEqual([0, true]);
    down = false;
    window.dispatchEvent(new Event('online')); // back: at once
    await vi.advanceTimersByTimeAsync(0);
    expect([sent.length, root.querySelector('.error')]).toEqual([1, null]);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_RETRY_MS * 2);
    expect(sent.length).toBe(1); // saved: no more tries
  } finally {
    vi.useRealTimers();
  }
});

test('an autosave due while the editor is busy (here an export) runs once it is done, not at the next edit', async () => {
  vi.useFakeTimers();
  try {
    const project = serializeProject({ ...emptyProject(), reference: { name: 'v.mp4', url: 'https://cdn.example/v.mp4', width: 1280, height: 720, duration: 20 } });
    let finish = (): void => {};
    const saved: number[] = [];
    mount({
      tags: false, project, autosave: 1000,
      save: async (_, text) => { saved.push(JSON.parse(text).creative.layers.length); },
      exportTo: { label: 'Make it bookable', baseUrl: 'https://cdn.example/c/', direct: true, run: () => new Promise<void>(r => { finish = r; }) },
    });
    click('add-box');
    click('export'); // within the wait: the export runs past it
    await vi.advanceTimersByTimeAsync(3000);
    expect(saved).toEqual([]);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([1]);
  } finally {
    vi.useRealTimers();
  }
});

test('askBeforeLeaving false: unsaved edits leave without the browser asking', () => {
  mount({ askBeforeLeaving: false });
  click('add-text');
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(false);
});

test('an arrow: added, made thick and dashed; its box grows about its middle, so the head is not cut', () => {
  const { store } = mount();
  click('add-arrow');
  const l = () => store.state.creative.layers.at(-1)!;
  const { y, height } = l().box;
  expect([l().name, l().content]).toEqual(['Arrow 1', { kind: 'shape', shape: 'arrow' }]);
  expect(document.querySelector('[data-field="height"], [data-field="fill-on"], [data-field="pill"]')).toBeNull();
  const field = (n: string) => document.querySelector<HTMLInputElement>(`[data-field="${n}"]`)!;
  field('border-width').value = '20';
  field('border-width').dispatchEvent(new Event('change', { bubbles: true }));
  field('dashed').click();
  expect(l()).toMatchObject({ content: { kind: 'shape', shape: 'arrow', dashed: true }, style: { borderWidth: 20 }, box: { height: 80, y: y - (80 - height) / 2 } });
  field('dashed').click();
  expect(l().content).toEqual({ kind: 'shape', shape: 'arrow' });
});

test('a text outline: set in the panel, kept to a fifth of the type, scaled with the frame; a question has none', () => {
  const { store } = mount();
  click('add-text');
  const field = (n: string) => document.querySelector<HTMLInputElement>(`[data-field="${n}"]`)!;
  const type = (n: string, v: string) => { field(n).value = v; field(n).dispatchEvent(new Event('change', { bubbles: true })); };
  const style = () => (store.state.creative.layers[0].content as Extract<Layer['content'], { kind: 'text' }>).style;
  type('size', '40');
  type('outline-width', '9');
  expect(style().outlineWidth).toBeUndefined();
  type('outline-width', '4');
  expect(style().outlineWidth).toBe(4);
  const big = refit(store.state.creative, { width: store.state.creative.frame.width * 3, height: store.state.creative.frame.height * 3 });
  expect(big[0].content).toMatchObject({ style: { size: 120, outlineWidth: 12 } });
  click('add-card');
  expect(field('outline-width')).toBeNull();
});

test('a shadow: one field on every kind of layer, scaled with the frame', () => {
  const { store } = mount();
  for (const kind of ['text', 'marquee', 'box', 'star', 'card', 'qr']) {
    click(`add-${kind}`);
    const all = document.querySelectorAll<HTMLInputElement>('[data-field="shadow"]');
    expect([kind, all.length]).toEqual([kind, 1]);
    all[0].value = '8';
    all[0].dispatchEvent(new Event('change', { bubbles: true }));
    const tint = document.querySelector<HTMLInputElement>('[data-field="shadow-color"]')!;
    tint.value = '#ffee00';
    tint.dispatchEvent(new Event('input', { bubbles: true }));
    tint.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.state.creative.layers.at(-1)!.style).toMatchObject({ shadow: 8, shadowColor: '#ffee00' });
  }
  const f = store.state.creative.frame;
  expect(refit(store.state.creative, { width: f.width * 3, height: f.height * 3 })[0].style.shadow).toBe(24);
});

test('a scrim: added under the words and over the picture, along the bottom; its side and colour are its fill, so a saved one is still a scrim', () => {
  const { store } = mount();
  store.commit(p => addLayer(p, 'image', { src: 'assets/a.png' }).project);
  click('add-text');
  click('add-scrim');
  const { frame } = store.state.creative, l = () => store.state.creative.layers[1];
  expect(store.state.creative.layers.map(x => x.content.kind)).toEqual(['image', 'box', 'text']);
  expect(l()).toMatchObject({ box: { x: 0, y: frame.height / 2, width: frame.width, height: frame.height / 2, h: 'both', v: 'end' }, style: { fill: 'linear-gradient(to top, #000000, #00000000)', opacity: 0.7 } });
  const set = (n: string, v: string, ...types: string[]) => { const f = document.querySelector<HTMLInputElement>(`[data-field="${n}"]`)!; f.value = v; for (const t of types) f.dispatchEvent(new Event(t, { bubbles: true })); };
  set('scrim-color', '#ffcc00', 'input', 'change');
  expect(l().style.fill).toBe('linear-gradient(to top, #ffcc00, #ffcc0000)');
  for (const [from, box] of [['top', { y: 0, height: frame.height / 2 }], ['right', { x: frame.width / 2, width: frame.width / 2 }], ['edges', { x: 0, y: 0, width: frame.width, height: frame.height }]] as const) {
    set('scrim-from', from, 'change');
    expect(l().box).toMatchObject(box);
    expect(scrimOf(l().style.fill)).toEqual({ from, color: '#ffcc00' });
  }
  parseCreative(store.state.creative);
  expect(document.querySelector('[data-field="radius"], [data-field="fill-on"]')).toBeNull();
  expect([scrimOf('#000000'), scrimOf('linear-gradient(#000, #fff)'), scrimOf(undefined)]).toEqual([undefined, undefined, undefined]);
});

test('a scrim goes under the words it is shown with, never into a group; it fills its side of a new frame, but one resized by hand is kept', () => {
  const { store } = mount();
  click('add-text');
  store.commit(p => addLayer(p, 'image', { src: 'assets/a.png' }).project);
  click('add-text');
  const p = store.state, [first, image, second] = p.creative.layers, at = (l: Layer, i: number, out: number) => ({ ...l, timing: { in: i, out } });
  const slides = { ...p, creative: { ...p.creative, layers: [at(first, 0, 5), at(image, 5, 10), at(second, 5, 10)] } };
  const ids = (q: typeof p, span?: { in: number; out: number }) => { const m = addScrim(q, span); return m.project.creative.layers.map(l => (l.id === m.id ? 'scrim' : l.id)); };
  expect(ids(slides, { in: 5, out: 10 })).toEqual([first.id, image.id, 'scrim', second.id]);
  expect(ids({ ...slides, groups: [{ id: 'g', name: 'g', layers: [image.id, second.id] }] }, { in: 5, out: 10 })).toEqual([first.id, 'scrim', image.id, second.id]);
  click('add-scrim');
  const scrim = () => store.state.creative.layers.find(l => scrimOf(l.style.fill))!, tall = () => refit(store.state.creative, { width: 1080, height: 1920 }).find(l => l.id === scrim().id)!.box;
  expect(tall()).toMatchObject({ x: 0, y: 960, width: 1080, height: 960 });
  store.commit(q => ({ ...q, creative: { ...q.creative, layers: q.creative.layers.map(l => (l.id === scrim().id ? { ...l, box: { ...l.box, height: 100 } } : l)) } }));
  const f = document.querySelector<HTMLSelectElement>('[data-field="scrim-from"]')!;
  f.value = 'top';
  f.dispatchEvent(new Event('change', { bubbles: true }));
  expect([scrimOf(scrim().style.fill)!.from, scrim().box.height, tall().height]).toEqual(['top', 100, 169]);
});
