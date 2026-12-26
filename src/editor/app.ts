// The editor shell (§6.1): toolbar, three columns, open/save, shortcuts. It owns the store (the project,
// undoable) and the Ui (selection, playhead, frame size: not undoable), and redraws on a change of either.
import { html, nothing, render, type TemplateResult } from 'lit-html';
import '../qr/main'; // the canvas and preview draw codes with the same QR script the export ships
import { live } from 'lit-html/directives/live.js';
import { exportBundle } from '../export/export';
import { zip } from '../export/zip';
import wasmUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url';
import { prepareFonts, usedFonts, type ExportFont } from '../fonts/export-fonts';
import { createSubset, type Subset } from '../fonts/subset';
import { isHttpUrl } from '../protocol/messages';
import { clickUrl } from '../runtime/qr';
import { assetProblem, cleanProject, cleanSvg } from '../project/assets';
import { emptyProject, MAX_SLIDES, parseProject, serializeProject, SLIDE_FRAMES, type Project, type ReferenceVideo, type Slide, type Slides } from '../project/project';
import { trustReport, type TrustReport } from '../project/trust';
import type { Content, Creative, Layer, Placement, PlayerEvent } from '../creative/creative';
import { FetchError, snapshot as takeSnapshot, type Snapshot } from '../vast/snapshot';
import { tagAdParameters } from '../vast/write';
import { adParameters } from '../project/ad';
import { addAsset, addEvent, addLayer, addScrim, addSqueezeback, addTag, bindLayer, deleteEvent, deleteLayers, duplicateLayers, eventName, moveLayers, refit, setBaseUrl, setBox, setImage, setMemberScan, setReference, shippedCreative, updateLayer, updateTag, type ShapeName } from './actions';
import { FRAME_SIZES, MOD, mountCanvas, shownCreative } from './canvas';
import { cutImage as cutPixels, toPixels } from './crop';
import type { Rect } from './snap';
import { BOX, FULL_SCREEN, IMAGE, MARQUEE, QR, PLAY, QUESTION, RESTART, SCRIM, SHAPE_ICONS, STOP, TEXT } from './icons';
import { mountDrop } from './drop';
import * as files from './files';
import { groupLayers, panelOf, pressSelection, ungroup } from './groups';
import { fileHash, knownFiles } from './known';
import { layersPanel, type PanelEvents } from './layers-panel';
import { pictureShape, Stage } from '../runtime/stage';
import { mountPreview } from './preview';
import { properties } from './properties';
import { review } from './review';
import { addSlide, moveSlide, removeSlide, setSlideColor, setSlidePicture, setSlideSeconds, setSlidesFrame, slideAt, slideColor, slideSpans, slidesKey, startSaved, startSlides, templateOf, type SlideTemplate } from './slides';
import { Store } from './store';
import { tagInView, tagPanel, tagsList, type Source, type TagEvents } from './tags';
import { tagClickThrough } from '../vast/tag';
import { EVENT_HINTS, EVENT_TYPES, mountTimeline } from './timeline';
import { setWords, w } from './words';

export type FrameSize = 'design' | 'small' | 'large' | 'fullscreen' | 'vertical';
/**
 * `event` is the selected Player event and `tag` the selected tag ('' is the new-tag form): layers are
 * selected, or an event is, or a tag is, never two of them.
 */
/** `thanks`: the selected card shows its thank-you on the canvas (until the selection changes). */
export type Ui = { selection: string[]; time: number; frame: FrameSize; place?: Placement; event?: string; tag?: string; preview?: boolean; error?: string; hint?: string; thanks?: boolean };
/** Stand-ins for the browser's dialogs and video element, for tests. */
/** A host's note under a direct export: a line, or a count with what it counts, each taking you to its layer
 *  (no layer: the ad's name). */
export type ExportNote = { text: string; items?: { text: string; layer?: string }[] };
/** How long a failed autosave waits before trying again (sooner when the browser says it is back online). */
export const AUTOSAVE_RETRY_MS = 30_000;

export type AppDeps = {
  download?: (name: string, data: string | Uint8Array, type?: string) => void;
  pickFile?: (accept: string) => Promise<File | null>;
  confirm?: (message: string) => boolean;
  probeVideo?: (src: string) => Promise<{ width: number; height: number; duration: number }>;
  imageSize?: (file: File) => Promise<{ width: number; height: number }>;
  /** Cuts the kept pixels out of an image (the crop); tests bring their own, as the browser's canvas is missing here. */
  cutImage?: (file: File, px: Rect) => Promise<File>;
  snapshot?: typeof takeSnapshot;
  /** Reads a curated font or its licence from the editor's own files. */
  loadFont?: (url: URL) => Promise<Uint8Array>;
  /** Loads the font subsetter (HarfBuzz as wasm). */
  subset?: () => Promise<Subset>;
  /** The project files this browser saved, by hash (./known.ts): opening one of them is not reviewed. */
  known?: { has(hash: string): boolean; add(hash: string): void };
  /** Shows the preview's log of what the player did, over the canvas (main.ts: `?debug` in the URL). */
  debug?: boolean;
  /** A project file's text to open at mount, as the designer's own (cleaned, not reviewed); text that doesn't parse shows the error and starts empty. */
  project?: string;
  /**
   * Where Save puts the project instead of a download; awaited, and a rejection leaves the project unsaved and shows the error.
   * `build` makes the files the export would, from the project being saved (for a host that publishes on save).
   */
  save?: (name: string, text: string, build: () => Promise<Map<string, string | Uint8Array>>) => Promise<void>;
  /** Save on its own this many ms after the last edit, and when the page is hidden (needs `save`). Off by default:
   *  Save stays a choice. A slide show is saved without making its video. Not while a preview, render or export runs. */
  autosave?: number;
  /** false: leaving with unsaved edits doesn't ask first (the host says they aren't kept, e.g. a read-only view). */
  askBeforeLeaving?: boolean;
  /** `false` hides New and Open… (default `true`). */
  fileMenu?: boolean;
  /**
   * Replaces the zip download: the Export menu is titled `label`, has no Base URL field, builds with `baseUrl`, and hands the file map to `run`.
   * `direct`: one primary button instead of the menu (the hidden-layers note shows beside it), with `note` under it.
   * `label` may follow the project (asked at each draw), e.g. to say the button makes a new version.
   */
  exportTo?: { label: string | ((p: Project) => string); baseUrl: string; direct?: boolean; note?: string | ((ad: { name: string; creative: Creative }) => string | ExportNote | undefined); run(files: Map<string, string | Uint8Array>): Promise<void> };
  /**
   * The host's own file chooser, instead of the file dialog and the URL fields: `Pick a video file…`, the add-image button and an
   * image layer's Replace call it, and its `url` is the video's or the layer's address (no bytes are kept in the project). Resolves
   * `null` when nothing was chosen (nothing changes); a rejection shows its message. Dropped images and videos are then refused,
   * unless the host also has `takeFile`.
   */
  chooseFile?: (kind: 'video' | 'image') => Promise<Chosen | null>;
  /** With `chooseFile`: stores an image or video dropped on the canvas (in the host's library) and returns it as if chosen. */
  takeFile?: (file: File, kind: 'video' | 'image') => Promise<Chosen>;
  /** Cuts the subject out of an image's bytes and hands the file to `store` (default: ./cutout, in the browser). Settles when its dialog closes. */
  cutOut?: (bytes: Uint8Array, store: (file: File) => Promise<void>) => Promise<void>;
  /** `false` hides the Ad panel's Answer link, for a host that sets it on each booking. Default `true`. */
  answers?: boolean;
  /** `false` hides the Ad panel's QR URL and Click URL, for a host whose players get no AdParameters from it. Default `true`. */
  adUrls?: boolean;
  /** `true` for a host that tells its screens' players when a member scans an ad's QR code (`<cuelay-video>`'s `scanned`):
   *  the QR panel then offers the member scan. Nothing in SIMID or IMA reports a scan. Default `false`. */
  scans?: boolean;
  /** `false` hides a layer's At other player sizes (its pins), for a host whose players always have the ad's shape:
   *  there the pins change nothing. Default `true`. */
  pins?: boolean;
  /** `false` hides the build and the Refusing player switch, which are for whoever builds or checks a player. Default `true`. */
  devTools?: boolean;
  /** Where View first shows and previews the ad: a screen (no links) or a web page. Default `'web'`. */
  place?: Placement;
  /** `false` hides the Tags list and panel: no tag is in view or in the export (the project keeps any it has). Default `true`. */
  tags?: boolean;
  /**
   * Stores a slide show's video (an H.264 MP4, made in the browser) and returns where it is. Slide shows are offered only
   * with this (and `chooseFile`, for the pictures) and a browser that can make the video.
   */
  uploadVideo?: (bytes: Uint8Array, name: string, meta: { width: number; height: number; duration: number }) => Promise<Chosen>;
  /** Makes a slide show's video (default: WebCodecs, ./encode.ts). */
  encodeSlides?: (slides: Slides, loadImage: (src: string) => Promise<ImageBitmap>) => Promise<Uint8Array>;
  /** Whether this browser can make a slide show's video (default: asks WebCodecs). Until it answers, none is offered. */
  canEncode?: () => Promise<boolean>;
  /** What a slide show can start from: the start card then asks, a blank slide first. Absent = it starts empty. */
  templates?: SlideTemplate[];
  /** Slide shows people keep as templates, shown before `templates` (which it needs). The host asks for the name, and before removing. */
  savedTemplates?: {
    /** In the order to show. Asked each time the start card offers templates. */
    list(): Promise<SavedTemplate[]>;
    /** Settles when its dialog closes, kept or not. */
    save(project: string): Promise<void>;
    /** Whether it is gone. */
    remove(t: SavedTemplate): Promise<boolean>;
  };
  /** The host's words for the editor's own, keyed by the English; any missing stays English. */
  words?: Record<string, string>;
};
/** A file the host's `chooseFile` returns: where it is, and its size (a video also its length in seconds). */
export type Chosen = { url: string; name: string; width: number; height: number; duration?: number };

/** `project`: what `savedTemplates.save` was given. */
export type SavedTemplate = { id: string; name: string; project: string };

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };
const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

async function fetchBytes(url: URL | string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

const ARROWS: Record<string, [dx: number, dy: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function mountApp(root: HTMLElement, deps: AppDeps = {}): { store: Store<Project>; ui: () => Ui; destroy(): void } {
  setWords(deps.words);
  const download = deps.download ?? files.download;
  const pickFile = deps.pickFile ?? files.pickFile;
  const confirm = deps.confirm ?? ((m: string) => window.confirm(m));
  const probeVideo = deps.probeVideo ?? files.probeVideo;
  const imageSize = deps.imageSize ?? files.imageSize;
  const cutImage = deps.cutImage ?? cutPixels;
  const snapshot = deps.snapshot ?? takeSnapshot;
  const cutOut = deps.cutOut ?? (async (bytes: Uint8Array, store: (file: File) => Promise<void>) => {
    const [{ openCutout }, image] = await Promise.all([import('./cutout/dialog'), createImageBitmap(new Blob([bytes as BlobPart]))]);
    try { await openCutout({ image, store }); } finally { image.close(); }
  });
  const loadFont = deps.loadFont ?? fetchBytes;
  const known = deps.known ?? knownFiles();
  /** HarfBuzz, loaded on the first export that needs it and kept. A failed load is forgotten, so the next export tries again. */
  let subsetting: Promise<Subset> | undefined;
  function subsetter(): Promise<Subset> {
    const mine = (subsetting ??= (deps.subset ?? (async () => createSubset(await fetchBytes(wasmUrl) as BufferSource)))());
    mine.catch(() => { if (subsetting === mine) subsetting = undefined; });
    return mine;
  }

  const encodeSlides = deps.encodeSlides ?? (async (s: Slides, load: (src: string) => Promise<ImageBitmap>) => (await import('./encode')).encodeSlides(s, load));
  /** A slide show is offered once the host can store its video and it is known whether this browser can make it (disabled if not). */
  let encodes: boolean | undefined;
  let alive = true;
  /** The Add menu shows the Player event kinds in place of the layers (its Player event item was chosen). */
  if (deps.uploadVideo && deps.chooseFile) {
    (deps.canEncode ?? (async () => (await import('./encode')).canEncode()))().catch(() => false).then(ok => { encodes = ok; if (alive) draw(); });
  }

  const store = new Store<Project>(emptyProject());
  let ui: Ui = { selection: [], time: 0, frame: 'design', place: deps.place ?? 'web' };
  /** The project as last saved or opened: the history keeps each state, so undoing back to it is unsaved no more. */
  let saved: Project = store.state;
  if (deps.project !== undefined) {
    try {
      store.reset(cleanProject(parseProject(deps.project)).project);
      saved = store.state;
    } catch (e) {
      ui = { ...ui, error: e instanceof Error ? e.message : String(e) };
    }
  }
  /** The project as the tags hook shows it: with `tags: false` it has none (the file keeps them). */
  const withTags = (p: Project): Project => (deps.tags === false ? { ...p, tags: [] } : p);
  /** A local reference video lives only in this session: the project keeps its name, not the file. */
  let local: { name: string; url: string } | null = null;
  /** A file from elsewhere, parsed and cleaned, waiting for the designer to open it or not. */
  let pendingReview: { file: string; project: Project; report: TrustReport; cleaned: { asset: string; removed: string[] }[] } | undefined;

  /** What the properties panel shows: when it changes, the panel starts at its top (the new thing's title). */
  const inPanel = (): string => [ui.selection.join(), ui.event, ui.tag].join('|');
  const setUi = (u: Partial<Ui>): void => {
    const was = inPanel();
    ui = { ...ui, ...u };
    if (u.selection && u.thanks === undefined) ui.thanks = undefined;
    if (u.selection?.length) ui.event = ui.tag = undefined;
    else if (u.event !== undefined) { ui.selection = []; ui.tag = undefined; }
    else if (u.tag !== undefined) { ui.selection = []; ui.event = undefined; }
    draw();
    if (inPanel() !== was) root.querySelector('.panel.properties')?.scrollTo?.(0, 0);
  };
  const report = (e: unknown): void => setUi({ error: e instanceof Error ? e.message : String(e) });
  /** Runs a toolbar action that waits on the user or the network; a failure is shown, never thrown away. */
  const run = (f: () => Promise<void>) => (): void => { f().catch(report); };
  const dirty = (): boolean => store.state !== saved;
  const discardOk = (): boolean => !dirty() || confirm('Discard the unsaved changes to this project?');

  function dropLocal(): void {
    if (local) URL.revokeObjectURL(local.url);
    local = null;
  }
  function videoUrl(): string | null {
    const r = store.state.reference;
    return r ? r.url ?? (local?.name === r.name ? local.url : null) : null;
  }

  /** One object URL per asset, made when first shown and revoked when the app goes. */
  const shown = new Map<string, { bytes: Uint8Array; url: string }>();
  function assetUrl(path: string): string {
    const bytes = store.state.assets[path];
    const had = shown.get(path);
    if (!bytes) return had?.url ?? ''; // a path with no bytes shows as a broken image
    if (had?.bytes === bytes) return had.url;
    if (had) URL.revokeObjectURL(had.url);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME[path.split('.').pop()!.toLowerCase()] ?? '' }));
    shown.set(path, { bytes, url });
    return url;
  }

  // The preview: the creative as it is now, run by the real runtime. It never outlives a project change.
  let preview: ReturnType<typeof mountPreview> | undefined;
  let previewLog: string[] = [];
  // The timeline's height, once its top edge is dragged or moved with the arrow keys (a row a press).
  let timelineHeight: number | undefined;
  let resizing: { y: number; h: number } | undefined;
  const footerHeight = (): number => timelineHeight ?? root.querySelector('.timeline-row')!.getBoundingClientRect().height;
  const resizeTimeline = (h: number): void => {
    timelineHeight = Math.round(Math.max(48, Math.min(h, window.innerHeight * 0.7)));
    draw();
  };
  /** In the Export menu: the hidden layers, by name, so a layer hidden and forgotten is not shipped without it being said. */
  const hiddenNote = (p: Project, inline = false) => {
    // a squeezeback's bands by the one name their row has
    const named = (l: Layer): string => {
      const e = p.creative.events.find(x => x.id === panelOf(l));
      return e ? w('{event} bands', { event: eventName(e) }) : l.name;
    };
    const names = [...new Set(p.creative.layers.filter(l => p.hidden?.includes(l.id)).map(named))];
    if (!names.length) return nothing;
    const list = names.join(w(', '));
    const text = names.length === 1 ? w('1 hidden layer won\'t be in the ad: {names}', { names: list }) : w('{n} hidden layers won\'t be in the ad: {names}', { n: names.length, names: list });
    return inline ? html`<span class="hint hidden-note">${text}</span>` : html`<p class="menu-note hidden-note">${text}</p>`;
  };
  /** A toolbar button and the popover it opens under itself (light-dismissed). A button pressed inside closes it. */
  /** A popover menu's body, opened under its button and shut by a pick. */
  const menuBody = (name: string, body: TemplateResult) => html`
    <div class="menu" id="menu-${name}" popover
      @toggle=${(e: Event) => {
        if ((e as Event & { newState?: string }).newState !== 'open') return;
        const at = root.querySelector(`[popovertarget="menu-${name}"]`)!.getBoundingClientRect();
        const pop = e.target as HTMLElement;
        Object.assign(pop.style, { top: `${at.bottom + 4}px`, left: `${Math.max(8, Math.min(at.left, window.innerWidth - pop.offsetWidth - 8))}px` });
      }}
      @click=${(e: Event) => { if ((e.target as Element).closest('button:not([data-keep])')) (e.currentTarget as HTMLElement & { hidePopover?: () => void }).hidePopover?.(); }}>
      ${body}
    </div>`;
  const saveButton = (label: TemplateResult) => html`
    <button data-action="save" class=${dirty() ? 'dirty' : ''} ?disabled=${rendering} title=${dirty() ? w('Save: there are unsaved changes') : w('Save the ad')} @click=${run(save)}>${label}</button>`;
  /** The keys' and the menus' actions on the selection, one of each: each key is shown beside its menu item. */
  const duplicateSelection = (): void => {
    const made = duplicateLayers(store.state, ui.selection);
    store.commit(() => made.project);
    setUi({ selection: made.ids });
  };
  const deleteSelection = (): void => {
    const { event, selection } = ui;
    if (event !== undefined) {
      // its layers stay, on the timeline where it showed them: shown, selected
      const bound = store.state.creative.layers.filter(l => 'event' in l.timing && l.timing.event === event && !l.band).map(l => l.id);
      store.commit(p => deleteEvent(p, event));
      setUi({ selection: bound, event: undefined });
    }
    else if (selection.length) store.commit(p => deleteLayers(p, selection));
  };
  const deselect = (): void => setUi({ selection: [], event: undefined });
  /** Every group the selection touches, in one step. The layers stay where they are. */
  const touchedGroups = () => store.state.groups.filter(g => g.layers.some(l => ui.selection.includes(l)));
  const ungroupSelection = (): void => {
    const touched = touchedGroups();
    if (touched.length) store.commit(p => touched.reduce((q, g) => ungroup(q, g.id), p));
  };
  /** ⌘G and the Layers menu's Group: the selection as one group, selected. */
  const groupSelection = (): void => {
    const made = groupLayers(store.state, ui.selection);
    if ('error' in made) return setUi({ error: made.error });
    store.commit(() => made.project);
    setUi({ selection: pressSelection(made.project, made.project.groups.find(g => g.id === made.id)!.layers[0]) });
  };
  const menu = (name: string, label: string | TemplateResult, title: string, body: TemplateResult, aria?: string) => html`
    <button data-menu=${name} popovertarget="menu-${name}" aria-haspopup="true" aria-label=${aria ?? nothing} title=${title}>${label}</button>
    ${menuBody(name, body)}`;
  const timelineEdge = () => html`
    <div class="tl-resize" role="separator" aria-orientation="horizontal" aria-label=${w('Timeline height')} tabindex="0"
      aria-valuenow=${timelineHeight ?? nothing}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation(); // not a nudge of the selection
        resizeTimeline(footerHeight() + (e.key === 'ArrowUp' ? 24 : -24));
      }}
      @pointerdown=${(e: PointerEvent) => {
        if (e.button !== 0) return;
        resizing = { y: e.clientY, h: footerHeight() };
        try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      }}
      @pointermove=${(e: PointerEvent) => { if (resizing) resizeTimeline(resizing.h - (e.clientY - resizing.y)); }}
      @pointerup=${() => { resizing = undefined; }} @pointercancel=${() => { resizing = undefined; }}></div>`;
  /** The "refusing player" switch. It can be set before a preview, for events that fire at the start. */
  let refusing = false;
  function stopPreview(): void {
    preview?.destroy();
    preview = undefined;
    if (ui.preview) ui = { ...ui, preview: false };
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); // the canvas would be left full screen, uneditable
  }
  /** The preview on the whole screen: the canvas column goes full screen and the player refits to it; Esc leaves. */
  /** The preview from the start of the video, running or not: a fresh player, a fresh log. */
  function restartPreview(): void {
    if (videoUrl() === null) return;
    preview?.destroy();
    preview = undefined;
    setUi({ preview: true, time: 0 });
    playPreview(0);
  }
  function fullScreenPreview(): void {
    if (videoUrl() === null) return;
    if (!ui.preview) togglePreview();
    root.querySelector<HTMLElement>('.canvas')!.requestFullscreen?.().catch(() => {}); // refused: it plays in the column
  }
  function togglePreview(): void {
    if (ui.preview) { stopPreview(); return draw(); }
    if (videoUrl() === null) return;
    setUi({ preview: true }); // drawn first: the canvas column is the preview's now
    // From the playhead; from the start when it is at the end (where the last preview left it). A slide show's
    // video is a frame a second, and Chrome ends it at once when it starts in its last frame: its end is a whole second.
    const end = store.state.creative.duration - (store.state.slides ? 1 : 0.5);
    playPreview(ui.time < end ? ui.time : 0);
  }
  function tryScan(): void {
    if (!ui.preview) togglePreview();
    preview?.scan();
  }
  /**
   * The playhead placed on the ruler while the preview runs: the player stops following the video while a press
   * is down (or the playhead would be pulled back), and the preview plays again from the playhead when it is let go.
   * A new frame size while it runs plays it again, from the playhead, in a player of that size.
   */
  function seekPreview(done: boolean): void {
    if (!ui.preview) return;
    preview?.destroy();
    preview = undefined;
    if (done) playPreview(ui.time);
  }
  /** A fresh player and log, from `start` seconds. */
  function playPreview(start: number): void {
    const url = videoUrl();
    if (url === null) return;
    previewLog = [];
    // The preview runs as the tag in view's VAST would (the selected tag, else the first): its text variables,
    // skip offset and click-through (what a QR layer's code encodes). With no tags, as written.
    const inView = tagInView(withTags(store.state), ui);
    preview = mountPreview(root.querySelector<HTMLElement>('.canvas')!, {
      creative: shownCreative(shippedCreative(store.state), assetUrl), // as it ships: without the hidden layers
      videoUrl: url,
      adParameters: JSON.stringify(inView ? tagAdParameters(inView, store.state) : adParameters(store.state)),
      clickThrough: inView ? tagClickThrough(inView) : store.state.clickThrough,
      log: line => { previewLog = [...previewLog.slice(-199), line]; draw(); },
      // The playhead follows the player's time, and stays where the preview stops.
      time: t => setUi({ time: Math.min(t, store.state.creative.duration) }),
      ended: () => { stopPreview(); draw(); }, // as if Stop was pressed: the playhead stays at the end
      start,
      placement: ui.place, // the preview's switch: a screen's player can't open links
      size: ui.frame === 'design' ? undefined : FRAME_SIZES[ui.frame], // a player of the size chosen
    });
    preview.refuse(refusing);
    draw(); // the log starts empty
  }

  /** A slide show whose slides changed since its video was made. */
  const stale = (): boolean => { const s = store.state.slides; return !!s && slidesKey(s) !== s.rendered; };
  /** A preview action, after the slide show's video is made again when it is stale. */
  const fresh = (f: () => void) => (): void => { if (stale()) run(async () => { await renderSlides(); f(); })(); else f(); };
  let rendering = false;
  /** The slide show's video, made, stored by the host and set as the reference, when the slides changed since the last. */
  async function renderSlides(): Promise<void> {
    const s = store.state.slides;
    if (!s || slidesKey(s) === s.rendered) return;
    if (!s.items.length) throw new Error(w('Add a slide first.'));
    const key = slidesKey(s), { width, height } = s.frame, duration = slideSpans(s.items).at(-1)!.out;
    rendering = true;
    draw(); // "Making the video…"
    try {
      const bytes = await encodeSlides(s, async src => createImageBitmap(new Blob([await fetchBytes(src) as BlobPart])));
      const c = await deps.uploadVideo!(bytes, `${store.state.name || 'Untitled'}.mp4`, { width, height, duration });
      usable({ ...c, width, height, duration }, true);
      // Slides changed meanwhile keep their new key: the next Save, Preview or Export makes the video again.
      if (store.state.slides) store.commit(p => { const q = setReference(p, { name: c.name, url: c.url, width, height, duration }); return { ...q, slides: { ...q.slides!, rendered: key } }; });
    } finally {
      rendering = false;
      draw();
    }
  }
  /** The slide show's frame, and the creative's with it: layers are placed on the frame the video will have. */
  const slideFrame = (frame: { width: number; height: number }): void =>
    store.commit(p => ({ ...setSlidesFrame(p, frame), creative: { ...p.creative, frame: { ...frame }, layers: refit(p.creative, frame) } }));
  /** The start card asks what the slide show starts from (the host's templates): the shape and group ('' is all) chosen, and each
   *  template's first slide in it, drawn by the player; `own` are those people keep, `urls` their pictures. */
  type Thumb = { el: HTMLElement; stage: Stage };
  let picking: {
    frame: { width: number; height: number }; group: string; urls: string[];
    thumbs: (Thumb & { template: SlideTemplate })[]; own: (Kept & Partial<Thumb>)[];
  } | undefined;
  /** The kept templates, as last listed (no project: it can't be read, only deleted); `listing` counts the asks, so a late
   *  answer to an older one is dropped. `waiting` for it, the picker shows only Blank, so nothing seen moves when it comes. */
  type Kept = { kept: SavedTemplate; project?: Project };
  let keeps: Kept[] = [], listing = 0, waiting = false;
  function closePicker(): void {
    for (const t of [...picking?.thumbs ?? [], ...picking?.own ?? []]) t.stage?.destroy();
    picking?.urls.forEach(u => URL.revokeObjectURL(u));
    picking = undefined;
  }
  async function listKept(): Promise<void> {
    const mine = ++listing;
    keeps = [];
    if (!deps.savedTemplates) return;
    waiting = true;
    const show = (): void => { if (mine === listing && picking) { waiting = false; openPicker(picking.frame); } };
    const slow = setTimeout(show, 1000); // a slow list holds the rest back no longer
    try {
      const list = await deps.savedTemplates.list();
      if (mine === listing) keeps = list.map(kept => {
        try {
          const { project } = cleanProject(parseProject(kept.project));
          return project.slides?.items.length ? { kept, project } : { kept };
        } catch { return { kept }; }
      });
    } finally {
      clearTimeout(slow);
      show();
    }
  }
  async function removeKept(kept: SavedTemplate): Promise<void> {
    if (!await deps.savedTemplates!.remove(kept)) return;
    keeps = keeps.filter(k => k.kept !== kept);
    if (!picking) return;
    openPicker(picking.frame);
    root.querySelector<HTMLElement>('[data-template]')?.focus(); // its button is gone
  }
  const OWN = 'yours'; // the group of the kept ones
  const layoutOf = (t: SlideTemplate, frame: { width: number; height: number }) => (frame.width > frame.height ? t.landscape : t.portrait);
  function openPicker(frame: { width: number; height: number }): void {
    const group = picking?.group ?? '';
    closePicker();
    const urls: string[] = [];
    const thumb = (creative: Creative, slide: Slide, assets: Project['assets']): Thumb => {
      const url = (path: string) => {
        if (!assets[path]) return '';
        const u = URL.createObjectURL(new Blob([assets[path] as BlobPart], { type: MIME[path.split('.').pop()!.toLowerCase()] ?? '' }));
        urls.push(u);
        return u;
      };
      const el = document.createElement('div');
      el.style.background = slideColor(slide);
      if (slide.src) el.appendChild(Object.assign(document.createElement('img'), { src: slide.src, alt: '' }));
      const stage = new Stage(shownCreative(creative, url), el);
      stage.update(1, () => 'before');
      return { el, stage };
    };
    const own = keeps.filter(k => !k.project || k.project.slides!.frame.width === frame.width);
    picking = {
      frame, urls, group: group === OWN && !own.length ? '' : group,
      thumbs: deps.templates!.map(template => {
        const { slides, layers } = layoutOf(template, frame);
        return { template, ...thumb({ ...emptyProject().creative, frame, duration: slides[0].seconds, layers }, slides[0], {}) };
      }),
      own: own.map(({ kept, project: p }) => ({ kept, project: p, ...p && thumb({ ...p.creative, layers: p.creative.layers.filter(l => !p.hidden?.includes(l.id)) }, p.slides!.items[0], p.assets) })),
    };
    draw();
  }
  /**
   * Slide `i`'s background picture, from the host's chooser. The project may change while the chooser is open
   * (an undo, a slide removed or moved): the picture goes to the slide that was clicked, wherever it is now, and
   * nowhere when it is gone. Slides have no ids, so a slide itself changed meanwhile counts as gone.
   */
  async function pickSlidePicture(i: number): Promise<void> {
    const slide = store.state.slides?.items[i];
    const c = await deps.chooseFile!('image');
    if (!c) return;
    if ([c.name, c.url.split(/[?#]/)[0]].some(n => /\.svg$/i.test(n))) throw new Error(w('Use a PNG, JPEG or WebP image for a slide.'));
    usable(c, false);
    const now = slide ? store.state.slides?.items.indexOf(slide) ?? -1 : -1;
    if (now >= 0) store.commit(p => setSlidePicture(p, now, c.url));
  }
  /** The slide at the playhead: new layers show for its seconds. */
  function currentSlide(p: Project): { in: number; out: number } | undefined {
    const items = p.slides?.items ?? [];
    return slideSpans(items)[slideAt(items, ui.time)];
  }
  const onSlide = (p: Project, id: string): Project => {
    const span = currentSlide(p);
    return span ? updateLayer(p, id, l => ({ ...l, timing: { ...span } })) : p;
  };

  function load(p: Project): void {
    dropLocal();
    ui = { selection: [], time: 0, frame: ui.frame, place: ui.place };
    store.reset(p);
    saved = store.state;
    draw();
  }
  function newProject(): void {
    if (discardOk()) load(emptyProject());
  }
  async function open(): Promise<void> {
    const file = await pickFile('.cuelay,application/json');
    if (file) await openFile(file);
  }
  async function openFile(file: File): Promise<void> {
    const text = await file.text();
    let parsed: Project;
    try {
      parsed = parseProject(text);
    } catch (e) {
      throw new Error(`${file.name} could not be opened. ${e instanceof Error ? e.message : e}`);
    }
    const { project, cleaned } = cleanProject(parsed);
    // Only the exact text this browser saved goes straight in; a file the cleaner changed is always shown.
    if (!cleaned.length && known.has(await fileHash(text))) {
      if (discardOk()) load(project);
      return;
    }
    pendingReview = { file: file.name, project, report: trustReport(project), cleaned };
    draw();
    root.querySelector<HTMLElement>('[data-action="review-cancel"]')?.focus();
  }
  /** Leaves the project, its unsaved changes and its undo history as they were. */
  function cancelReview(): void {
    pendingReview = undefined;
    draw();
  }
  function openReviewed(): void {
    const r = pendingReview;
    pendingReview = undefined;
    if (r && discardOk()) load(r.project); else draw();
  }
  /** `make`: a slide show's video is made first when its slides changed; an autosave keeps the slides alone (Preview and Export make it). */
  async function save(make = true): Promise<void> {
    if (make && stale()) await renderSlides(); // only then: a save with nothing to make doesn't wait
    const text = serializeProject(store.state);
    const name = `${store.state.name || 'Untitled'}.cuelay`;
    const at = store.state;
    if (deps.save) {
      const p = withTags(store.state);
      await deps.save(name, text, () => buildFiles(p));
      saved = at; // edits made while it was saving stay unsaved
      return draw();
    }
    download(name, text);
    saved = at;
    draw();
    known.add(await fileHash(text));
  }

  /** The files the export makes from `p`, with the curated fonts its `creative` uses, already subset. */
  const filesOf = (p: Project, creative: Creative, fonts: ExportFont[]): Map<string, string | Uint8Array> =>
    exportBundle({ baseUrl: deps.exportTo?.baseUrl ?? p.baseUrl, creative, tags: p.tags, assets: new Map(Object.entries(p.assets)), fonts, ad: { video: p.reference?.url ?? p.reference?.name, clickThrough: p.clickThrough, variables: p.variables, answers: p.answers, qr: p.qr, click: p.click } });
  /** Curated fonts are subset here and only here. Without one, nothing is awaited or loaded. */
  const fontsOf = (p: Project, creative: Creative): ExportFont[] | Promise<ExportFont[]> =>
    usedFonts(creative).length ? subsetter().then(subset => prepareFonts(creative, p.tags, { load: loadFont, subset }, p.variables)) : [];
  async function buildFiles(p: Project): Promise<Map<string, string | Uint8Array>> {
    const creative = shippedCreative(p); // the hidden layers are not in the ad
    return filesOf(p, creative, await fontsOf(p, creative));
  }

  /** The static bundle as one zip (§5.1). Not a save, and the tags' checks never stop it. */
  const exportLabel = (): string => { const l = deps.exportTo?.label ?? 'Export'; return typeof l === 'function' ? l(store.state) : l; };
  /** Sizes of a player inside a web page: no store screen is one. */
  const IN_PAGE: string[] = ['small', 'large'];
  let exporting = false;
  async function exportZip(): Promise<void> {
    if (exporting) return;
    exporting = true;
    try {
      draw(); // the button reads "Exporting…"
      if (stale()) await renderSlides();
      const p = withTags(store.state);
      const creative = shippedCreative(p); // the hidden layers are not in the ad
      const fonts = fontsOf(p, creative);
      const bundle = filesOf(p, creative, Array.isArray(fonts) ? fonts : await fonts);
      if (deps.exportTo) {
        await deps.exportTo.run(bundle);
        exporting = false;
        return draw();
      }
      const bytes = zip(bundle);
      exporting = false;
      draw();
      download(`${p.name || 'Untitled'}.zip`, bytes, 'application/zip');
    } catch (e) {
      exporting = false;
      setUi({ error: w('Couldn\'t finish “{action}”: {why}', { action: exportLabel(), why: e instanceof Error ? e.message : String(e) }) });
    }
  }
  function changeBaseUrl(e: Event): void {
    const r = setBaseUrl(store.state, value(e).trim());
    if ('error' in r) return setUi({ error: `Base URL: ${r.error}` }); // the redraw puts the old value back
    if (r.baseUrl === store.state.baseUrl) draw(); else store.commit(() => r);
  }

  function add(kind: Exclude<Content['kind'], 'image'> | 'scrim', shape?: ShapeName): void {
    const made = kind === 'scrim' ? addScrim(store.state, currentSlide(store.state)) : addLayer(store.state, kind, { shape });
    store.commit(() => onSlide(made.project, made.id));
    // A question is web-only and starts near the end: shown where and when it plays, not as an empty outline
    const t = store.state.creative.layers.find(l => l.id === made.id)?.timing;
    setUi({ selection: [made.id], ...(kind === 'card' && { place: 'web' as const, ...(t && 'in' in t && { time: t.in }) }) });
  }
  /** A Player event at the playhead, selected (a squeezeback: its bands). One that can't be there is refused with the reason. */
  function addPlayerEvent(type: Exclude<PlayerEvent['type'], 'scanned'> | 'squeezeback'): void {
    if (type === 'squeezeback') {
      const made = addSqueezeback(store.state, ui.time);
      if ('error' in made) return setUi({ error: made.error });
      store.commit(() => made.project);
      return setUi({ selection: made.layers, time: settled(made.id) });
    }
    const made = addEvent(store.state, type, ui.time);
    if ('error' in made) return setUi({ error: made.error });
    store.commit(() => made.project);
    setUi({ event: made.id, time: settled(made.id) });
  }
  /** Where a just-added event shows: a shrink once its transition is done (its start shows the full video), else its start. */
  function settled(id: string): number {
    const e = store.state.creative.events.find(x => x.id === id);
    if (!e || !('at' in e)) return ui.time;
    return e.type === 'shrink' ? Math.min(e.at + (e.transition ?? 0), e.at + e.duration) : e.at;
  }

  /** An image from the file dialog, as an asset named by its content: the same image twice is one asset. */
  async function pickImage(): Promise<(Image & { box?: Rect }) | null> {
    const file = await pickFile(Object.keys(IMAGE_EXT).join(','));
    return file && imageCropped(file);
  }
  /** `imageFrom`, then the crop; a cut file is read again, so what is stored is the cut. Null: the crop was cancelled. */
  async function imageCropped(file: File, at?: { x: number; y: number }): Promise<(Image & { box?: Rect }) | null> {
    const image = await imageFrom(file);
    const kept = await cropped(file, image, at);
    if (!kept) return null;
    return kept.file === file ? image : { ...(await imageFrom(kept.file)), box: kept.box };
  }
  /** Where an image of `size` lands: natural size shrunk to fit the frame, centred on `at` (or the frame), kept inside. */
  function placedBox(frame: { width: number; height: number }, size: { width: number; height: number }, at?: { x: number; y: number }): Rect {
    const k = Math.min(1, frame.width / size.width, frame.height / size.height);
    const width = size.width * k;
    const height = size.height * k;
    const inside = (v: number, len: number, room: number) => Math.min(Math.max(0, v - len / 2), Math.max(0, room - len));
    return { x: inside(at?.x ?? frame.width / 2, width, frame.width), y: inside(at?.y ?? frame.height / 2, height, frame.height), width, height };
  }
  /** Shows the image on the canvas with a crop box. Null: cancelled. An SVG (or no canvas) is not cropped. */
  async function cropped(file: File, size: { width: number; height: number }, at?: { x: number; y: number }): Promise<{ file: File; box?: Rect } | null> {
    if (file.type === 'image/svg+xml' || !canvas || !(size.width > 0 && size.height > 0)) return { file };
    const shown = placedBox(store.state.creative.frame, size, at);
    const url = URL.createObjectURL(file);
    let result;
    try {
      result = await canvas.cropImage(url, shown);
    } finally {
      URL.revokeObjectURL(url);
    }
    if (!result) return null;
    if (result === 'whole') return { file };
    return { file: await cutImage(file, toPixels(result, shown, size)), box: result };
  }
  type Image = { path: string; bytes: Uint8Array; width: number; height: number; notice?: string };
  async function imageFrom(file: File): Promise<Image> {
    const ext = IMAGE_EXT[file.type];
    if (!ext) throw new Error(`${file.name} is not a PNG, JPEG, WebP or SVG image.`);
    let size;
    try {
      size = await imageSize(file); // also proves the browser can show it
    } catch (e) {
      throw new Error(`${file.name}: ${e instanceof Error ? e.message : e}`);
    }
    let bytes = new Uint8Array(await file.arrayBuffer());
    // The same rules as Open (§6.4), or the saved project would not open again: a GIF named .png is shown by the browser.
    const problem = assetProblem(`assets/x.${ext}`, bytes);
    if (problem) throw new Error(`${file.name} ${problem}.`);
    let notice: string | undefined;
    if (ext === 'svg') {
      const { svg, removed } = cleanSvg(new TextDecoder().decode(bytes));
      if (removed.length) {
        bytes = new TextEncoder().encode(svg);
        notice = `${file.name}: removed ${removed.join(', ')}`;
      }
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = [...digest.subarray(0, 4)].map(b => b.toString(16).padStart(2, '0')).join('');
    return { path: `assets/${hash}.${ext}`, bytes, ...size, notice };
  }
  /** Said after the commit: a change to the project clears the banner. */
  const notify = (notice?: string): void => { if (notice) setUi({ error: notice }); };
  /** What a host's chosen file must have to be saved and opened again: an http(s) address and a real size (an SVG may report 0). */
  function usable(c: Chosen, video: boolean): void {
    const ok = (n: number | undefined, min: number) => Number.isFinite(n) && n! >= min;
    const min = video ? Number.MIN_VALUE : 0;
    if (!isHttpUrl(c.url) || !ok(c.width, min) || !ok(c.height, min) || (video && !ok(c.duration, min))) throw new Error(w('{name}: the chosen file has no usable URL or size.', { name: c.name }));
  }
  /** `p` with the member scan of the QR layer `qr` on; throws why it can't be. */
  function scanned(p: Project, qr: string): { project: Project; id: string } {
    const r = setMemberScan(p, qr, true);
    if ('error' in r) throw new Error(r.error);
    return r;
  }
  /** Picks an image; with `scan` (a QR layer) it shows when a member scans that code. */
  async function addImage(scan?: string): Promise<void> {
    if (scan !== undefined) scanned(store.state, scan); // refused before a file is asked for
    // The QR code may be deleted while the chooser is open: then nothing changes.
    const there = (): boolean => scan === undefined || store.state.creative.layers.some(l => l.id === scan);
    if (deps.chooseFile) {
      const c = await deps.chooseFile('image');
      if (c) usable(c, false);
      if (c && there()) placeImage({ path: c.url, width: c.width, height: c.height }, undefined, undefined, false, undefined, scan);
      return;
    }
    if (ui.frame !== 'design' || ui.preview) throw new Error(w('Choose Design in View to add an image.'));
    const image = await pickImage();
    if (image && there()) placeImage(image, undefined, image.notice, true, image.box, scan);
  }
  /** An image layer at natural size, shrunk to fit the frame, centred there or on `at` (in frame pixels) but inside it. */
  function placeImage(image: Pick<Image, 'path' | 'width' | 'height'> & Partial<Image>, at?: { x: number; y: number }, notice = image.notice, asset = true, box?: Rect, scan?: string): void {
    // An SVG without a size reports 0: addLayer's default then.
    const { frame } = store.state.creative;
    const k = Math.min(1, frame.width / image.width, frame.height / image.height);
    const sized = image.width > 0 && image.height > 0 ? { width: image.width * k, height: image.height * k } : {};
    const made = addLayer(asset ? addAsset(store.state, image.path, image.bytes!) : store.state, 'image', { src: image.path, ...sized });
    let p = onSlide(made.project, made.id);
    if (box) p = setBox(p, made.id, box);
    else if (at) {
      const { x, y } = placedBox(frame, p.creative.layers.find(l => l.id === made.id)!.box, at);
      p = setBox(p, made.id, { x, y });
    }
    if (scan !== undefined) {
      const on = scanned(p, scan);
      p = bindLayer(on.project, made.id, on.id);
    }
    store.commit(() => p);
    setUi({ selection: [made.id] });
    notify(notice);
  }

  /**
   * A file dropped on the canvas does what its button does, through the same checks: an image becomes a
   * layer where it lands, a video the reference, a .cuelay file opens (and a file from elsewhere is reviewed).
   * ponytail: one file per drop; several images at once can come when designers ask, each needs a place.
   */
  async function dropFiles(files: File[], at: { clientX: number; clientY: number }): Promise<void> {
    const [file] = files;
    if (pendingReview || !file) return; // the page behind the review takes nothing
    if (canvas?.cropping()) throw new Error(w('Finish the crop first.'));
    const take = deps.chooseFile && deps.takeFile;
    if (deps.chooseFile && !take && !/\.cuelay$/i.test(file.name)) throw new Error('Use the Video menu or the image button to add files.');
    // A value typed but not yet committed: a drag from outside takes no focus, so blur it to fire its change.
    const active = document.activeElement;
    if (active instanceof HTMLElement && root.contains(active)) active.blur();
    const more = files.length > 1 ? w('Only the first of the dropped files was used.') : '';
    const say = (m?: string) => [m, more].filter(Boolean).join(' ') || undefined;
    try {
      if (ui.preview) throw new Error(w('Stop the preview to drop a file.'));
      if (/\.cuelay$/i.test(file.name)) await openFile(file);
      else if (IMAGE_EXT[file.type]) {
        if (ui.frame !== 'design') throw new Error(w('Choose Design in View to drop an image.'));
        const where = canvas?.toFrame(at.clientX, at.clientY);
        if (take) {
          const size = await imageFrom(file); // the checks of a picked file (type, size, bytes), before any crop
          const kept = await cropped(file, size, where);
          if (!kept) return;
          const c = await take(kept.file, 'image');
          usable(c, false);
          return placeImage({ path: c.url, width: c.width, height: c.height }, where, say(), false, kept.box);
        }
        const image = await imageCropped(file, where);
        if (!image) return;
        return placeImage(image, where, say(image.notice), true, image.box);
      } else if (file.type.startsWith('video/')) await (take ? referChosen(await take(file, 'video')) : referenceFromFile(file));
      else throw new Error(w('{name}: drop an image (PNG, JPEG, WebP or SVG) or a video.', { name: file.name }));
    } catch (e) {
      throw new Error(say(e instanceof Error ? e.message : String(e)));
    }
    notify(say());
  }
  async function replaceImage(id: string): Promise<void> {
    // The layer may be deleted or undone away while the chooser is open: then nothing changes.
    const there = (): boolean => store.state.creative.layers.some(l => l.id === id && l.content.kind === 'image');
    if (deps.chooseFile) {
      const c = await deps.chooseFile('image');
      if (c) usable(c, false);
      if (c && there()) store.commit(p => setImage(p, id, c.url, c));
      return;
    }
    if (ui.frame !== 'design' || ui.preview) throw new Error(w('Choose Design in View to add an image.'));
    const image = await pickImage(); // the layer keeps its place: contained, its rectangle shrinks to the picture
    if (!image || !there()) return;
    store.commit(p => setImage(addAsset(p, image.path, image.bytes), id, image.path, image));
    notify(image.notice);
  }

  let cutting = false; // the picture and the dialog take a moment to load: a second press meanwhile opens no second one
  /** An image layer's picture, cut out, takes its place: the layer keeps its box, and the first picture stays where it was stored. */
  async function removeBackground(id: string): Promise<void> {
    if (cutting) return;
    const l = store.state.creative.layers.find(x => x.id === id);
    if (l?.content.kind !== 'image') return;
    const { src } = l.content;
    // The layer may be gone, or show another picture, by the time the cut-out is stored: then nothing changes.
    const there = (): boolean => store.state.creative.layers.some(x => x.id === id && x.content.kind === 'image' && x.content.src === src);
    cutting = true;
    try { await cutOut(store.state.assets[src] ?? await fetchBytes(src), async made => {
      const file = new File([made], `${[...l.name].slice(0, 60).join('')}-${made.name}`, { type: made.type });
      if (deps.takeFile) {
        const c = await deps.takeFile(file, 'image');
        usable(c, false);
        if (there()) store.commit(p => setImage(p, id, c.url));
        return;
      }
      const image = await imageFrom(file);
      if (there()) store.commit(p => setImage(addAsset(p, image.path, image.bytes), id, image.path));
    }); } finally { cutting = false; }
  }

  /** Picking the same video again (a local one, after opening the project) is not a change. */
  function refer(r: ReferenceVideo): void {
    const now = store.state.reference;
    const same = now && now.name === r.name && now.url === r.url && now.width === r.width && now.height === r.height && now.duration === r.duration;
    if (!same) store.commit(p => setReference(p, r));
  }
  async function referenceFile(): Promise<void> {
    if (deps.chooseFile) {
      const c = await deps.chooseFile('video');
      return c ? referChosen(c) : undefined;
    }
    const file = await pickFile('video/mp4,video/webm,video/*');
    if (file) await referenceFromFile(file);
  }
  function referChosen(c: Chosen): void {
    if (c.duration === undefined) throw new Error(w("{name}: the video's length is unknown.", { name: c.name }));
    usable(c, true);
    refer({ name: c.name, url: c.url, width: c.width, height: c.height, duration: c.duration });
  }
  async function referenceFromFile(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      refer({ name: file.name, ...(await probeVideo(url)) });
    } catch (e) {
      URL.revokeObjectURL(url);
      throw new Error(`${file.name}: ${e instanceof Error ? e.message : e}`);
    }
    dropLocal();
    local = { name: file.name, url };
    draw();
  }
  async function referenceUrl(url: string): Promise<void> {
    if (!url) return;
    if (!isHttpUrl(url)) throw new Error('The reference video URL must be an http(s) URL.');
    let size;
    try {
      size = await probeVideo(url);
    } catch (e) {
      throw new Error(`${url}: ${e instanceof Error ? e.message : e}`);
    }
    refer({ name: decodeURIComponent(new URL(url).pathname.split('/').pop() || url), url, ...size });
  }

  /**
   * The snapshot being taken for the tag in the panel (`tag` is ui.tag). Not undoable, and dropped when the
   * panel shows another tag. `pasted` gains a URL each time the browser could not fetch a level of the
   * wrapper chain and the user pasted that level's XML.
   */
  type Setup = { tag: string | undefined; busy: boolean; source?: Source; blocked?: string; pasted: Record<string, string>; url?: string };
  let setup: Setup = { tag: undefined, busy: false, pasted: {} };
  /** A new tag from its first snapshot (ui.tag is ''), or a re-sync that replaces only the tag's snapshot. One undo step. */
  async function snap(source: Source, pasted: Record<string, string> = {}): Promise<void> {
    const id = ui.tag;
    if (id === undefined || setup.busy) return;
    if ('url' in source && !isHttpUrl(source.url)) throw new Error('The VAST URL must be an http(s) URL.');
    if ('xml' in source && !source.xml.trim()) throw new Error('Paste the VAST XML first.');
    const before = setup;
    const mine: Setup = (setup = { tag: id, busy: true, source, pasted, url: before.url });
    draw();
    let s: Snapshot;
    try {
      s = await snapshot(source, { pasted });
    } catch (e) {
      if (setup !== mine) return; // the panel shows another tag by now
      // A level the browser can't fetch: ask for its XML. Anything else: back to where it was.
      setup = e instanceof FetchError ? { ...mine, busy: false, blocked: e.url } : { ...before, busy: false };
      throw e; // to the banner, with the reason
    }
    if (setup !== mine) return;
    setup = { tag: id, busy: false, pasted: {} };
    const made = id === '' ? addTag(store.state, s) : { project: store.state, id };
    // parseTag checks the agency's snapshot too, so a tag the saved file could not hold is never committed.
    const next = updateTag(made.project, made.id, t => ({ ...t, snapshot: s }));
    if ('error' in next) { draw(); throw new Error(`The snapshot can't be used: ${next.error}`); }
    store.commit(() => next);
    setUi({ tag: made.id });
  }
  function paste(xml: string): Promise<void> {
    const { source, blocked } = setup;
    if (!source || blocked === undefined) return Promise.resolve();
    if (!xml.trim()) throw new Error('Paste the VAST XML first.');
    return snap(source, { ...setup.pasted, [blocked]: xml });
  }

  function onKey(e: KeyboardEvent): void {
    if (pendingReview) { // the page behind the review takes no shortcuts
      if (e.key === 'Escape') cancelReview();
      return;
    }
    // ⌘S saves, from anywhere (a field first commits what is typed in it), instead of the browser's Save Page.
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!rendering) run(save)();
      return;
    }
    if (ui.preview || canvas?.cropping()) return; // nothing is edited while previewing or cropping
    // A field keeps its keys. A layer row's name is read-only until it is being renamed.
    if (e.target instanceof Element && e.target.closest('input:not([readonly]), select, textarea')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo(); else store.undo();
      return;
    }
    // The canvas view, not the page's zoom: = and + in, - out, 1 for 100%, 0 to fit.
    const zoomTo = mod && ({ '=': 'in', '+': 'in', '-': 'out', '1': 1, '0': 'fit' } as const)[e.key as '='];
    if (zoomTo) {
      e.preventDefault();
      canvas?.zoom(zoomTo);
      return;
    }
    // An open menu keeps the rest of its keys: Escape closes it (the browser does that after this listener), and
    // the arrows and Delete leave the selected layer alone.
    try { if (root.querySelector(':popover-open')) return; } catch { /* no :popover-open: no menu is open */ }
    if (e.key === 'Escape' && (ui.selection.length || ui.event !== undefined)) {
      deselect();
      return;
    }
    if (ui.event !== undefined && !mod && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deleteSelection();
      return;
    }
    const ids = ui.selection;
    if (!ids.length) return;
    if (mod && k === 'g') {
      e.preventDefault(); // the browser's "find next"
      if (e.shiftKey) ungroupSelection(); else groupSelection();
    } else if (mod && k === 'd') {
      e.preventDefault(); // the browser's bookmark shortcut
      duplicateSelection();
    } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deleteSelection();
    } else if (!mod && e.key in ARROWS) {
      e.preventDefault(); // or the page scrolls
      const [dx, dy] = ARROWS[e.key].map(d => d * (e.shiftKey ? 10 : 1));
      store.commit(p => moveLayers(p, ids, dx, dy));
    }
  }
  function onLeave(e: Event): void {
    // A value typed but not yet committed: blurring fires its change, which commits it.
    const active = document.activeElement;
    if (active instanceof HTMLElement && root.contains(active)) active.blur();
    if (!dirty() || deps.askBeforeLeaving === false) return;
    e.preventDefault(); // the browser asks before a reload or close
    (e as BeforeUnloadEvent).returnValue = ''; // Chromium before 119 needs this as well
  }

  const value = (e: Event): string => (e.target as HTMLInputElement | HTMLSelectElement).value;

  const panel: PanelEvents = {
    select: ids => setUi({ selection: ids }),
    commit: f => store.commit(f),
    amend: f => store.replace(f),
    replaceImage: id => run(() => replaceImage(id))(),
    // not where the host picks the images but can't store one
    ...(!deps.chooseFile || deps.takeFile ? { removeBackground: (id: string) => run(() => removeBackground(id))() } : {}),
    shapeOf: src => pictureShape(assetUrl(src)) ?? pictureShape(src),
    refuse: message => setUi({ error: message }),
    showThanks: thanks => setUi({ thanks }),
    answers: deps.answers,
    adUrls: deps.adUrls,
    scans: deps.scans,
    tryScan,
    addScanImage: qr => run(() => addImage(qr))(),
    pins: deps.pins,
  };
  const tagEvents: TagEvents = {
    select: tag => setUi({ tag }),
    commit: f => store.commit(f),
    url: url => { setup = { ...setup, url }; draw(); },
    snapshot: source => run(() => snap(source))(),
    paste: xml => run(async () => paste(xml))(),
    useReference: url => run(() => referenceUrl(url))(),
  };

  /** Slide `i`'s colour, shown as it is picked (`input`): the first value commits, the rest amend it, so a pick is one undo step (as properties.ts). */
  const pickColor = (i: number) => (e: Event): void => {
    const el = e.currentTarget as HTMLInputElement, f = (p: Project) => setSlideColor(p, i, el.value);
    if ('picking' in el.dataset) store.replace(f); else store.commit(f);
    if (e.type === 'input') el.dataset.picking = ''; else delete el.dataset.picking;
  };

  /** A slide show's pages, in order: each with its seconds, colour and picture; the one at the playhead is selected. */
  /** The slide being dragged by its picture in the Slides list (a drop on another slide moves it there). */
  let dragged: number | undefined;
  function slidesPanel(s: Slides) {
    const spans = slideSpans(s.items), at = slideAt(s.items, ui.time);
    const edit = (r: Project | { error: string }): void => { if ('error' in r) setUi({ error: r.error }); else store.commit(() => r); };
    const orient = (action: string, label: string, frame: { width: number; height: number }) => html`
      <button data-action="slides-${action}" aria-pressed=${String(s.frame.width === frame.width)} @click=${() => { if (s.frame.width !== frame.width) slideFrame(frame); }}>${label}</button>`;
    return html`
      <section class="slides" aria-label=${w('Slides')}>
        <header><h3>${w('Slides')}</h3>
          <span class="group" role="group" aria-label=${w('Orientation')}>${orient('landscape', w('Landscape'), SLIDE_FRAMES[0])}${orient('portrait', w('Portrait'), SLIDE_FRAMES[1])}</span></header>
        <ol class="slides-list">${s.items.map((it, i) => html`
          <li data-slide=${i} aria-current=${i === at ? 'true' : nothing}
            @dragover=${(e: DragEvent) => { if (dragged === undefined) return; e.preventDefault(); (e.currentTarget as HTMLElement).classList.add('drop-here'); }}
            @dragleave=${(e: DragEvent) => (e.currentTarget as HTMLElement).classList.remove('drop-here')}
            @drop=${(e: DragEvent) => {
              (e.currentTarget as HTMLElement).classList.remove('drop-here');
              const from = dragged;
              if (from === undefined) return;
              e.preventDefault();
              e.stopPropagation();
              dragged = undefined;
              if (from !== i) store.commit(p => moveSlide(p, from, i));
            }}>
            <button class="thumb" data-action="select-slide" aria-label=${w('Slide {n}', { n: i + 1 })} title=${w('Show this slide; new layers show for its seconds. Drag it to move it.')} style="background:${slideColor(it)}"
              draggable="true" @dragstart=${(e: DragEvent) => { dragged = i; e.dataTransfer?.setData('text/plain', `slide ${i + 1}`); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
              @dragend=${() => { dragged = undefined; }}
              @click=${() => setUi({ time: spans[i].in })}>${it.src === undefined ? nothing : html`<img src=${it.src} alt="">`}</button>
            <input type="number" min="1" max="30" step="1" data-field="slide-seconds" aria-label=${w('Seconds of slide {n}', { n: i + 1 })} .value=${live(String(it.seconds))}
              @change=${(e: Event) => edit(setSlideSeconds(store.state, i, Number(value(e))))}>${w('s')}
            <input type="color" data-field="slide-color" aria-label=${w('Colour of slide {n}', { n: i + 1 })} title=${w('Colour')} .value=${live(slideColor(it))}
              @input=${pickColor(i)} @change=${pickColor(i)}>
            ${it.src === undefined
              ? html`<button data-action="slide-picture" aria-label=${w('Background image for slide {n}', { n: i + 1 })} @click=${run(() => pickSlidePicture(i))}>${w('Image…')}</button>`
              : html`<button data-action="slide-no-picture" aria-label=${w('Remove image from slide {n}', { n: i + 1 })} @click=${() => store.commit(p => setSlidePicture(p, i, null))}>${w('Remove image')}</button>`}
            <button data-action="slide-up" aria-label=${w('Move slide {n} up', { n: i + 1 })} ?disabled=${i === 0} @click=${() => store.commit(p => moveSlide(p, i, i - 1))}>↑</button>
            <button data-action="slide-down" aria-label=${w('Move slide {n} down', { n: i + 1 })} ?disabled=${i === s.items.length - 1} @click=${() => store.commit(p => moveSlide(p, i, i + 1))}>↓</button>
            <button data-action="slide-remove" aria-label=${w('Remove slide {n}', { n: i + 1 })} @click=${() => store.commit(p => removeSlide(p, i))}>×</button>
          </li>`)}</ol>
        <button data-action="add-slide" ?disabled=${s.items.length >= MAX_SLIDES} @click=${() => edit(addSlide(store.state))}>${w('Add slide')}</button>
      </section>`;
  }

  function picker(open: NonNullable<typeof picking>) {
    const { frame, group, thumbs, own } = open;
    const groups = [...new Set(thumbs.flatMap(t => t.template.group ?? []))];
    const only = (id: string, label: string) => html`
      <button data-group=${id} aria-pressed=${String(group === id)} @click=${() => { open.group = id; draw(); }}>${label}</button>`;
    const shape = (action: string, label: string, to: { width: number; height: number }) => html`
      <button data-action="templates-${action}" aria-pressed=${String(frame.width === to.width)} @click=${() => openPicker(to)}>${label}</button>`;
    const face = (name: string, picture: unknown) => html`
        <span class="template-thumb" inert aria-hidden="true" style="aspect-ratio:${frame.width}/${frame.height}">${picture}</span><span class="template-name" title=${name}>${name}</span>`;
    const start = (f: (p: Project) => Project) => (): void => {
      store.commit(f);
      root.querySelector<HTMLElement>('[data-action="select-slide"]')?.focus(); // the button picked is gone
    };
    const choice = (id: string, name: string, picture: unknown, t?: SlideTemplate) => html`
      <button data-template=${id} @click=${start(p => startSlides(p, frame, t && layoutOf(t, frame)))}>${face(name, picture)}</button>`;
    const ownChoice = ({ kept, project, el }: (typeof own)[number]) => html`
      <span class="template-own">${project
        ? html`<button data-saved=${kept.id} @click=${start(p => startSaved(p, project))}>${face(kept.name, el)}</button>`
        : html`<button data-saved=${kept.id} disabled aria-label="${kept.name}: ${w("Can't be opened")}">${face(kept.name, html`<span>${w("Can't be opened")}</span>`)}</button>`}
        <button data-remove=${kept.id} aria-label="${kept.name}: ${w('Delete')}" @click=${run(() => removeKept(kept))}>${w('Delete')}</button></span>`;
    return html`
      <div class="canvas-start-card templates" ?data-waiting=${waiting} role="group" aria-label=${w('Pick a template')}>
        <header><strong>${w('Pick a template')}</strong>
          <span class="group" role="group" aria-label=${w('Orientation')}>${shape('landscape', w('Landscape'), SLIDE_FRAMES[0])}${shape('portrait', w('Portrait'), SLIDE_FRAMES[1])}</span></header>
        ${groups.length || own.length ? html`<div class="template-groups" role="group" aria-label=${w('Category')}>${only('', w('All'))}${own.length ? only(OWN, w('Yours')) : nothing}${groups.map(g => only(g, g))}</div>` : nothing}
        <div class="template-list">${choice('', w('Blank'), nothing)}${group && group !== OWN ? nothing : own.map(ownChoice)}${thumbs.filter(t => !group || t.template.group === group).map(t => choice(t.template.id, t.template.name, t.el, t.template))}</div>
        <button data-action="templates-back" @click=${() => { closePicker(); draw(); root.querySelector<HTMLElement>('[data-action="start-slides"]')?.focus(); }}>${w('Back')}</button>
      </div>`;
  }

  function view() {
    const p = store.state;
    const offerSlides = encodes !== undefined && !p.reference && !p.slides;
    const NO_ENCODE = w("This browser can't make videos; use a recent Chrome, Edge or Safari.");
    const makeSlides = (action: string) => html`
      <button data-action=${action} ?disabled=${!encodes} title=${encodes ? '' : NO_ENCODE} @click=${() => {
        if (action !== 'start-slides' || !deps.templates?.length) return slideFrame(SLIDE_FRAMES[0]);
        run(listKept)(); // first: it forgets the last list
        openPicker(SLIDE_FRAMES[0]);
        root.querySelector<HTMLElement>('[data-template]')?.focus();
      }}>${w('Make a slide show')}</button>
      ${encodes ? nothing : html`<p class="menu-note" data-field="no-encode">${NO_ENCODE}</p>`}`;
    const noVideo = videoUrl() === null && !p.slides?.items.length;
    const r = p.reference;
    const label = exportLabel();
    const behind = !!pendingReview; // the review is modal: everything else is inert
    /** Why export can't run yet (empty when it can): the button's title, and a direct export's note shows it. */
    // A QR code with no URL: the export refuses it, so say so before the press (with tags, each tag gives its own)
    const noUrl = withTags(p).tags.length ? undefined : p.creative.layers.find(l => l.content.kind === 'qr' && !clickUrl(l, p.clickThrough, p));
    const why = (!p.reference && !p.slides?.items.length && !withTags(p).tags.length ? (deps.tags === false ? w("Pick the ad's video first") : 'Pick a video or add a tag to export') : deps.chooseFile && p.reference && !p.reference.url ? w('Pick the video again') : withTags(p).tags.length && !deps.exportTo && !p.baseUrl ? 'Set the base URL to export' : '') || (noUrl ? w('QR "{name}" needs a URL', { name: noUrl.name }) : '');
    // The host's note under a direct export: fixed, or worked out from the ad as it would ship (what to check first)
    const noted = typeof deps.exportTo?.note === 'function' ? deps.exportTo.note({ name: p.name, creative: shippedCreative(p) }) : deps.exportTo?.note;
    const note = typeof noted === 'string' ? noted : noted?.text;
    const checks = typeof noted === 'string' ? undefined : noted?.items;
    const blocked = !!noUrl && why === w('QR "{name}" needs a URL', { name: noUrl.name });
    const toBlocker = (): void => { setUi({ selection: [noUrl!.id] }); root.querySelector<HTMLInputElement>('[data-field="click-url"]')?.focus(); };
    const exportButton = html`
      <button data-action="export" class="primary" ?disabled=${rendering || (!p.reference && !p.slides?.items.length && !withTags(p).tags.length) || (!!deps.chooseFile && !!p.reference && !p.reference.url) || (withTags(p).tags.length > 0 && !deps.exportTo && !p.baseUrl) || !!noUrl || exporting}
        title=${why} aria-describedby=${why || note ? 'export-note' : nothing} @click=${exportZip}>${exporting && !deps.exportTo ? w('Exporting…') : label}</button>`; // the host's run says its own progress, and may first ask
    return html`
      <header class="toolbar" ?inert=${behind}>
        <input class="name" data-field="name" aria-label=${w('Ad name')} .value=${p.name}
          @change=${(e: Event) => store.commit(q => ({ ...q, name: value(e).trim() || w('Untitled') }))}>
        <div class="group">
          ${deps.fileMenu === false
            // a host keeps its own files: Save alone, which it may hide (⌘S still runs it)
            ? saveButton(html`${w('Save')}`)
            : html`<button data-menu="file" popovertarget="menu-file" aria-haspopup="true" class=${dirty() ? 'dirty' : ''} title=${dirty() ? w('Save: there are unsaved changes') : 'New, open or save a project'}>File</button>
              ${menuBody('file', html`
                <button data-action="new" @click=${newProject}>New</button>
                <button data-action="open" @click=${run(open)}>Open…</button>
                ${saveButton(html`<span>${w('Save')}</span><kbd>${MOD}S</kbd>`)}`)}`}
        </div>
        <div class="group menubar">
          <!-- Like a Mac's menu bar: each menu one category, holding the functions of that kind -->
          ${menu('edit', w('Edit'), w('Edit'), html`
            <button data-action="undo" ?disabled=${!store.canUndo} @click=${() => store.undo()}><span>${w('Undo')}</span><kbd>${MOD}Z</kbd></button>
            <button data-action="redo" ?disabled=${!store.canRedo} @click=${() => store.redo()}><span>${w('Redo')}</span><kbd>⇧${MOD}Z</kbd></button>
            <hr>
            <button data-action="duplicate" ?disabled=${!ui.selection.length} @click=${duplicateSelection}><span>${w('Duplicate')}</span><kbd>${MOD}D</kbd></button>
            <button data-action="delete" ?disabled=${!ui.selection.length && ui.event === undefined} @click=${deleteSelection}><span>${w('Delete')}</span><kbd>⌫</kbd></button>
            <button data-action="deselect" ?disabled=${!ui.selection.length && ui.event === undefined} @click=${deselect}><span>${w('Deselect')}</span><kbd>Esc</kbd></button>
            ${deps.savedTemplates ? html`<hr>
            <button data-action="save-template" ?disabled=${!p.slides?.items.length} @click=${run(async () => {
              await deps.savedTemplates!.save(serializeProject(templateOf(store.state)));
              root.querySelector<HTMLElement>('[data-menu="edit"]')?.focus(); // the item closed with its menu
            })}><span>${w('Save as a template…')}</span></button>
            ${p.slides?.items.length ? nothing : html`<p class="menu-note" data-field="only-slides">${w('Only a slide show can be a template')}</p>`}` : nothing}`)}
          ${menu('view', w('View'), w('View'), html`
            ${([['design', w('Design {size}', { size: `${p.creative.frame.width}×${p.creative.frame.height}` })], ...Object.entries(FRAME_SIZES).filter(([k, f]) => (f.width !== p.creative.frame.width || f.height !== p.creative.frame.height) && !(ui.place === 'screen' && IN_PAGE.includes(k))).map(([k, f]) => [k, `${f.label} ${f.width}×${f.height}`])] as [FrameSize, string][]).map(([k, label]) => html`
              <button role="menuitemradio" aria-checked=${ui.frame === k} data-frame=${k} title=${w('See the design in a player of another size')} @click=${() => { setUi({ frame: k }); seekPreview(true); }}><span class="check">${ui.frame === k ? '✓' : ''}</span><span>${label}</span></button>`)}
            <hr>
            ${([['screen', w('Screen')], ['web', w('Web page')]] as [Placement, string][]).map(([v, label]) => html`
              <button role="menuitemradio" aria-checked=${ui.place === v} data-place=${v} title=${w('See and preview the ad as a screen that can\'t open links, or a web page, shows it')} @click=${() => { setUi({ place: v, frame: v === 'screen' && IN_PAGE.includes(ui.frame) ? 'design' : ui.frame }); seekPreview(true); }}><span class="check">${ui.place === v ? '✓' : ''}</span><span>${label}</span></button>`)}
            ${deps.devTools === false ? nothing : html`<hr><button role="menuitemcheckbox" aria-checked=${refusing} data-field="refuse" title=${w("Preview with a player that refuses every request (pause, shrink, …), to check each event's fallback")}
              @click=${() => { refusing = !refusing; preview?.refuse(refusing); draw(); }}><span class="check">${refusing ? '✓' : ''}</span><span>${w('Refusing player')}</span></button>`}`)}
          ${menu('add', w('Layers'), w('Add a layer'), html`
            <div class="add-list" role="group" aria-label=${w('Add a layer')}>
              <button data-action="add-text" aria-label=${w('Add text')} title=${w('Add text')} @click=${() => add('text')}>${TEXT}<span>${w('Text')}</span></button>
              <button data-action="add-box" aria-label=${w('Add a box')} title=${w("Add a box: a shape, a button's background")} @click=${() => add('box')}>${BOX}<span>${w('Box')}</span></button>
              <button data-action="add-scrim" title=${w('Add a scrim: a fade that keeps text readable over the video')} @click=${() => add('scrim')}>${SCRIM}<span>${w('Scrim')}</span></button>
              <button data-action="add-image" aria-label=${w('Add an image')} title=${w('Add an image (or drop one on the canvas)')} @click=${run(() => addImage())}>${IMAGE}<span>${w('Image')}</span></button>
              <button data-action="add-card" aria-label=${w('Add a question')} title=${w('Add a question: a brand-lift card the viewer answers')} @click=${() => add('card')}>${QUESTION}<span>${w('Question')}</span></button>
              <button data-action="add-marquee" aria-label=${w('Add a marquee')} title=${w('Add a marquee: text that scrolls across')} @click=${() => add('marquee')}>${MARQUEE}<span>${w('Marquee')}</span></button>
              <button data-action="add-qr" aria-label=${w('Add a QR code')} title=${w('Add a QR code: scanning it opens the click-through')} @click=${() => add('qr')}>${QR}<span>${w('QR code')}</span></button>
              ${([['line', w('Straight line')], ['arrow', w('Arrow')], ['oval', w('Oval')], ['star', w('Star')], ['bubble', w('Speech bubble')]] as [ShapeName, string][]).map(([v, label]) => html`
                <button data-action="add-${v}" @click=${() => add('shape', v)}>${SHAPE_ICONS[v]}<span>${label}</span></button>`)}
            </div>
            <button data-action="group" ?disabled=${ui.selection.length < 2} title=${w('Shift-click two or more layers, then group them')} @click=${groupSelection}><span>${w('Group')}</span><kbd>${MOD}G</kbd></button>
            <button data-action="ungroup" ?disabled=${!touchedGroups().length} @click=${ungroupSelection}><span>${w('Ungroup')}</span><kbd>⇧${MOD}G</kbd></button>`)}
          <!-- Not layers: what the player does with the video, added at the playhead -->
          ${menu('events', w('Playback'), w('Change the playback at the playhead'), html`
            <div class="event-list" role="group" aria-label=${w('Playback')}>${EVENT_TYPES().map(([v, text]) => html`
              <button data-add-event=${v} @click=${() => addPlayerEvent(v)}><span>${text}</span><small>${EVENT_HINTS()[v]}</small></button>`)}</div>`)}
        </div>
        <div class="group">
          ${deps.chooseFile
            // a host's picker is the one thing to do: no menu around it
            ? html`<button data-action="reference-file" ?disabled=${!!p.slides} title=${p.slides ? w('This one is made from the slides.') : (r ? r.name + '\n' : '') + w('The ad\'s video: your layers go on top of it')} @click=${run(referenceFile)}>${r ? w('Video: {name}', { name: r.name }) : w('Pick a video file…')}</button>`
            : menu('video', w('Video'), (r ? r.name + '\n' : '') + w('The ad\'s video: your layers go on top of it'), html`
            ${r ? html`<p class="menu-note" data-field="video-name"><b>${r.name}</b></p>` : nothing}
            <p class="menu-note">${w("Your layers go on top of it.")}</p>
            ${p.slides ? html`<p class="menu-note">${w('This one is made from the slides.')}</p>` : html`<button data-action="reference-file" @click=${run(referenceFile)}>${w('Pick a video file…')}</button>`}
            ${offerSlides ? makeSlides('make-slides') : nothing}
            <input class="url" type="url" data-field="reference-url" aria-label="Reference video URL" placeholder="or paste an MP4 URL"
              .value=${r?.url ?? ''} @change=${(e: Event) => run(() => referenceUrl(value(e).trim()))()}>`)}
          ${r && videoUrl() === null ? html`<span class="hint">${w('Pick {name} again to see it', { name: r.name })}</span>` : nothing}
          ${rendering ? html`<span class="hint" data-field="rendering" role="status">${w('Making the video…')}</span>` : nothing}
          <button data-action="preview" aria-label=${ui.preview ? w('Stop preview') : w('Preview')} ?disabled=${noVideo || rendering}
            title=${noVideo ? w('Pick the ad\'s video to preview') : ui.preview ? w('Stop the preview') : w('Play the ad as a player would, from the playhead')}
            @click=${fresh(togglePreview)}>${ui.preview ? STOP : PLAY}<span class="label">${ui.preview ? w('Stop preview') : w('Preview')}</span></button>
          <!-- Used often, so on the bar beside Preview, not in View -->
          <button data-action="restart-preview" aria-label=${w('Preview from the start')} ?disabled=${noVideo || rendering}
            title=${noVideo ? w('Pick the ad\'s video to preview') : w('Preview from the start of the video')}
            @click=${fresh(restartPreview)}>${RESTART}</button>
          <button data-action="preview-full-screen" aria-label=${w('Preview full screen')} ?disabled=${noVideo || rendering}
            title=${noVideo ? w('Pick the ad\'s video to preview') : w('Preview on the whole screen (Esc to leave)')}
            @click=${fresh(fullScreenPreview)}>${FULL_SCREEN}</button>
          ${deps.scans && p.creative.events.some(e => e.type === 'scanned') ? html`<button data-action="simulate-scan" ?disabled=${videoUrl() === null}
            title=${w('Show the reply a screen shows when a member scans the QR code, from now')} @click=${tryScan}>${w('Simulate a scan')}</button>` : nothing}
        </div>
        <div class="group end">
          ${deps.exportTo?.direct ? html`${hiddenNote(p, true)}<span class="export-direct">${exportButton}${blocked && !checks?.length ? html`<button class="export-note" id="export-note" data-field="export-note" title=${why} data-blocked @click=${toBlocker}>${why}</button>`
              // The checks go on being listed under a blocker, it first, so clearing it brings no surprise.
              : (blocked || !why) && checks?.length ? html`<button class="export-note" id="export-note" data-field="export-note" popovertarget="menu-checks" aria-haspopup="true" ?data-blocked=${blocked} title=${blocked ? `${why}\n${note}` : nothing}>${blocked ? why : note}</button>${menuBody('checks', html`
                ${blocked ? html`<button data-check="blocked" data-blocked @click=${toBlocker}>${why}</button>` : nothing}${checks.map(c => html`<button data-check=${c.layer ?? 'name'} @click=${() => { if (c.layer) setUi({ selection: [c.layer] }); else root.querySelector<HTMLInputElement>('.toolbar [data-field="name"]')?.focus(); }}>${c.text}</button>`)}`)}`
              : why || note ? html`<small class="export-note" id="export-note" data-field="export-note" title=${why || note} ?data-blocked=${!!why}>${why || note}</small>` : nothing}</span>` : menu('export', exporting ? 'Exporting…' : label, 'Export the ad: ad.json for <cuelay-video>, and with tags the overlay and a VAST tag for each place it runs', html`
            ${deps.exportTo ? nothing : html`<label class="field stack"><span>Hosted at: the URL the exported files will be served from</span>
              <input class="url" type="url" data-field="base-url" aria-label="Base URL"
                placeholder="https://cdn.example/campaign/" .value=${live(p.baseUrl)} @change=${changeBaseUrl}></label>`}
            ${hiddenNote(p)}
            ${exportButton}`)}
          ${deps.devTools === false ? nothing : html`<span class="build" data-field="build" title=${w('The commit this editor was built from')}>${__BUILD__}</span>`}
        </div>
      </header>
      <main class="columns" ?inert=${behind}>
        ${p.reference || p.slides || ui.preview ? nothing : p.creative.layers.length ? html`
          <div class="canvas-need" role="status">
            <span>${w('No video yet: the ad needs one')}</span>
            <button class="primary" data-action="need-reference-file" @click=${run(referenceFile)}>${w('Pick a video file…')}</button>
          </div>` : html`
          <div class="canvas-start">${picking ? picker(picking) : html`
            <div class="canvas-start-card" role="group" aria-label=${w('Start with the ad\'s video')}>
              <p><strong>${w('Start with the ad\'s video')}</strong><br>${w("Your layers go on top of it.")}</p>
              <button class="primary" data-action="start-reference-file" @click=${run(referenceFile)}>${w('Pick a video file…')}</button>
              ${offerSlides ? makeSlides('start-slides') : nothing}
              ${deps.chooseFile ? nothing : html`<input class="url" type="url" data-field="start-reference-url" aria-label="Reference video URL" placeholder="or paste an MP4 URL"
                @change=${(e: Event) => run(() => referenceUrl(value(e).trim()))()}>`}
            </div>`}
          </div>`}
        ${ui.hint && ui.frame !== 'design' && !ui.preview && (p.reference || p.slides) ? html`
          <div class="canvas-need" role="status"><span>${ui.hint}</span></div>` : nothing}
        ${ui.error === undefined ? nothing : html`
          <div class="error" role="alert">
            <span>${ui.error}</span>
            <button data-action="dismiss-error" aria-label=${w('Dismiss')} @click=${() => setUi({ error: undefined })}>×</button>
          </div>`}
        <aside class="panel layers" aria-label=${w('Layers')} ?inert=${!!ui.preview || rendering}>${p.slides ? slidesPanel(p.slides) : nothing}${layersPanel(p, ui, panel)}${deps.tags === false ? nothing : tagsList(p, ui, tagEvents)}</aside>
        <section class="canvas" aria-label=${w('Canvas')} data-drop=${w('Drop an image or a video')} ?data-previewing=${!!ui.preview}></section>
        ${ui.preview && deps.debug ? html`<ol class="preview-log" aria-label="What the player did">${previewLog.map(line => html`<li>${line}</li>`)}</ol>` : nothing}
        <aside class="panel properties" aria-label=${w('Properties')} ?inert=${!!ui.preview}>${ui.tag === undefined || deps.tags === false ? properties(withTags(p), ui, panel) : tagPanel(p, ui, setup, tagEvents)}</aside>
      </main>
      ${timelineEdge()}
      <footer class="timeline-row" aria-label=${w('Timeline')} ?inert=${behind} ?data-previewing=${!!ui.preview}
        style=${timelineHeight === undefined ? '' : `height:${timelineHeight}px;min-height:0;max-height:none`}></footer>
      ${pendingReview ? review(pendingReview, { open: openReviewed, cancel: cancelReview }) : nothing}`;
  }
  let canvas: ReturnType<typeof mountCanvas> | undefined;
  let timeline: ReturnType<typeof mountTimeline> | undefined;
  function draw(): void {
    if (setup.tag !== ui.tag) setup = { tag: ui.tag, busy: false, pasted: {} }; // another tag: a snapshot still running is dropped
    render(view(), root);
    canvas?.update();
    timeline?.update();
    const log = root.querySelector('.preview-log');
    if (log) log.scrollTop = log.scrollHeight; // newest last, and in view
  }

  const off = store.subscribe(() => {
    // A selection never names a layer, an event or a tag that is gone (undo, delete), the playhead never
    // passes the end, and a message about something that failed does not outlive the next change.
    const { layers, events, duration } = store.state.creative;
    stopPreview();
    if (store.state.slides || store.state.reference || store.state.creative.layers.length) closePicker(); // picked, or the ad got a video or a layer
    ui = {
      ...ui, selection: ui.selection.filter(id => layers.some(l => l.id === id)), event: events.some(e => e.id === ui.event) ? ui.event : undefined,
      tag: ui.tag === '' || store.state.tags.some(t => t.id === ui.tag) ? ui.tag : undefined,
      time: Math.min(ui.time, duration), error: undefined,
    };
    draw();
  });
  // Autosave: a moment after the last edit, and at once when the page is hidden (a closed lid, another tab).
  // A failed one says so (the host's words) and tries again when the connection is back, or in a while; the
  // next edit tries too. Its message goes once one succeeds.
  let autosaving: ReturnType<typeof setTimeout> | undefined;
  let autosaveFailed: string | undefined;
  const autosave = (): void => {
    clearTimeout(autosaving);
    if (!(deps.save && deps.autosave && alive && dirty())) return;
    // Busy (a preview, a render, an export): try again in a moment, so it isn't left unsaved.
    if (rendering || exporting || ui.preview) { autosaving = setTimeout(autosave, deps.autosave); return; }
    save(false).then(
      () => { if (autosaveFailed !== undefined && ui.error === autosaveFailed) setUi({ error: undefined }); autosaveFailed = undefined; },
      e => { report(e); autosaveFailed = ui.error; autosaving = setTimeout(autosave, AUTOSAVE_RETRY_MS); },
    );
  };
  const offAutosave = deps.save && deps.autosave ? store.subscribe(() => { clearTimeout(autosaving); autosaving = setTimeout(autosave, deps.autosave); }) : () => {};
  const onHidden = (): void => { if (document.visibilityState === 'hidden') autosave(); };
  if (deps.autosave) { document.addEventListener('visibilitychange', onHidden); window.addEventListener('online', autosave); }
  document.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', onLeave);
  root.classList.add('cuelay-editor');
  draw();
  canvas = mountCanvas(root.querySelector<HTMLElement>('.canvas')!, { store, ui: () => ui, setUi, assetUrl, videoUrl, forTags: withTags });
  const undrop = mountDrop(root.querySelector<HTMLElement>('.canvas')!, (files, at) => run(() => dropFiles(files, at))());
  timeline = mountTimeline(root.querySelector<HTMLElement>('.timeline-row')!, { store, ui: () => ui, setUi, seek: seekPreview });

  return {
    store,
    ui: () => ui,
    destroy() {
      alive = false;
      off();
      offAutosave();
      clearTimeout(autosaving);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('online', autosave);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
      stopPreview();
      closePicker();
      canvas?.destroy();
      undrop();
      timeline?.destroy();
      dropLocal();
      for (const a of shown.values()) URL.revokeObjectURL(a.url);
      shown.clear();
      render(nothing, root);
    },
  };
}
