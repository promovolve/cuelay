// The canvas (§6.1): the design frame over the reference video's frame at the playhead. Layers are drawn
// by the runtime's Stage (one render path); this file adds the backdrop, the selection overlay and the
// pointer gestures. A gesture is one undo step: the first move commits, the rest replace.
import { html, nothing, render } from 'lit-html';
import { clearFrame, FROM, TO, travels, type Box, type Corner, type Creative, type Layer, type Offset, type Orientation, type Placement, type PlayerEvent } from '../creative/creative';
import { forPlayer, playerShape, shapeOf, whereOf } from '../creative/orientation';
import type { Where } from '../creative/orientation';
import { hasPlace } from '../creative/bands';
import { fontFile, type CuratedFont } from '../fonts/catalogue';
import { usedFonts } from '../fonts/export-fonts';
import type { Project } from '../project/project';
import { outlineCss, pictureShape, Stage } from '../runtime/stage';
import { clickUrl as qrClickUrl } from '../runtime/qr';
import { qrFor } from '../qr/draw';
import { layerPhase, shrinkScaleAt, windowPhase, type Phase } from '../runtime/timing';
import { videoFrac } from '../creative/bands';
import { eventName, eventWindow, isLine, keptShape, MIN_SIZE, moveLayers, setBox, shippedCreative, shrunk, updateLayer } from './actions';
import type { FrameSize, Ui } from './app';
import { tagClickThrough } from '../vast/tag';
import { tagInView } from './tags';
import { pressSelection, toggleSelection } from './groups';
import { slideAt, slideColor } from './slides';
import { HANDLES, mountCrop } from './crop';
import { snap, type Guide, type Rect } from './snap';
import { lineEnd, toLocal, turnAngle, turnCss, turnedBounds, turnedResize } from './turn';
import type { Store } from './store';
import { w } from './words';

/** Preview sizes of the frame-size switcher (§6.1); `design` is the creative's own frame. Labels are read when shown, in the host's words. */
export const FRAME_SIZES: Record<Exclude<FrameSize, 'design'>, { width: number; height: number; readonly label: string }> = {
  small: { width: 320, height: 180, get label() { return w('Small, in page'); } },
  large: { width: 1280, height: 720, get label() { return w('Large, in page'); } },
  fullscreen: { width: 1920, height: 1080, get label() { return w('Fullscreen'); } },
  vertical: { width: 360, height: 640, get label() { return w('Portrait'); } },
};

/** Which viewer the canvas shows at a frame size: undefined on Design, which shows everything to edit. */
export const viewShape = (frame: FrameSize): Orientation | undefined => (frame === 'design' ? undefined : playerShape(FRAME_SIZES[frame]));
/** Which viewer the editor shows: the frame size's shape and the place switch's placement (absent: both). */
export const viewer = (ui: Pick<Ui, 'frame' | 'place'>): Where => ({ orientation: viewShape(ui.frame), placement: ui.place });
/** How a placement is named, and its glyph. */
export const PLACE_NAMES: Readonly<Record<Placement, string>> = { get screen() { return w('Screens only'); }, get web() { return w('Web only'); } };
/** A layer's or event's one placement, as a glyph beside the shape's; its words on hover. */
export const placeBadge = (place: Placement | undefined) => (place
  ? html`<span class="shape-badge" role="img" title=${PLACE_NAMES[place]} aria-label=${PLACE_NAMES[place]}>${place === 'screen' ? '▣' : '◎'}</span>`
  : nothing);
/** How a shape is named on the canvas, in the panels and on the timeline. */
export const SHAPE_NAMES: Readonly<Record<Orientation, string>> = { get landscape() { return w('Landscape only'); }, get portrait() { return w('Portrait only'); } };
/** A layer's kind, as the properties' title and the layers panel's badge name it. */
export const KIND_NAMES: Readonly<Record<Layer['content']['kind'], string>> = {
  get text() { return w('text'); }, get box() { return w('box'); }, get image() { return w('image'); },
  get shape() { return w('shape'); }, get card() { return w('question'); }, get marquee() { return w('marquee'); }, get qr() { return w('QR code'); },
};
/** A layer's or event's one shape, as a glyph (the timeline's label column is narrow); its words on hover. */
export const shapeBadge = (shape: Orientation | undefined) => (shape
  ? html`<span class="shape-badge" role="img" title=${SHAPE_NAMES[shape]} aria-label=${SHAPE_NAMES[shape]}>${shape === 'landscape' ? '▭' : '▯'}</span>`
  : nothing);

export type CanvasOptions = {
  store: Store<Project>;
  ui: () => Ui;
  setUi: (u: Partial<Ui>) => void;
  /** The URL an `assets/…` path is shown from (an object URL the app owns). */
  assetUrl: (path: string) => string;
  /** The reference video to show, or null when there is none to show. */
  videoUrl: () => string | null;
  /** The project as the tag in view is chosen from it (the host may hide tags). */
  forTags?: (p: Project) => Project;
};

const MARGIN = 24; // px around the fitted frame
type Handle = (typeof HANDLES)[number] | 'from' | 'to' | 'turn';
/** Where a single selection can be turned, Figma's way: just outside its corners. */
const TURNS = ['nw', 'ne', 'se', 'sw'] as const;
/** The turn cursor: a curved arrow with a head at each end (it turns both ways), drawn for the top-left corner, turned `deg` to face the way that spot turns. */
const turnCursor = (deg: number): string => {
  const a = Math.round((((deg % 360) + 360) % 360) * 10) / 10;
  // One outline: a band round the corner, a head on each end (it turns both ways), black with a white edge, like the system's other pointers.
  const arrow = 'M2.5 17L6.5 22L10.5 17H8A9 9 0 0 1 17 8V10.5L22 6.5L17 2.5V5A12 12 0 0 0 5 17Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path transform="rotate(${a} 12 12)" d="${arrow}" fill="black" stroke="white" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  return `url('data:image/svg+xml,${encodeURIComponent(svg)}') 12 12`;
};
/** Where each turn spot's arrow faces, before the layer's own turn: the knob sits between nw and ne. */
const TURN_AT = { nw: 0, ne: 90, se: 180, sw: 270, knob: 45 } as const;
type Gesture = {
  pointer: number; x: number; y: number;
  /** The project when the gesture began: every move is computed from it, not from the last move. */
  base: Project; ids: string[]; handle?: Handle; moved: boolean;
  /** A pan (Space or the middle button): where the frame was when it began. */
  pan?: { zoom: number; x: number; y: number };
  /** A press on empty space: where it began, in frame units, and the selection Shift keeps. */
  band?: { x: number; y: number; keep: string[] };
  /** A turn: where the pressed spot's arrow faced before the layer's turn (TURN_AT). */
  turnAt?: number;
};

const ASSET = /^assets\//;

/**
 * The creative as the editor shows it; the project keeps what it has. Asset paths become the app's object URLs,
 * and each curated font in use gets a face from the editor's own full file (only the export subsets).
 */
export function shownCreative(c: Creative, assetUrl: (path: string) => string, fontUrl: (f: CuratedFont) => string = f => fontFile(f).href): Creative {
  const url = (src: string) => (ASSET.test(src) ? assetUrl(src) : src);
  const curated = usedFonts(c).filter(f => !c.fonts.some(own => own.family === f.family));
  return {
    ...c,
    fonts: [
      ...c.fonts.map(f => ({ ...f, src: url(f.src) })),
      ...curated.map(f => ({ family: f.family, src: fontUrl(f), weights: [...f.weights] as [number, number] })),
    ],
    layers: c.layers.map(l => (l.content.kind === 'image' ? { ...l, content: { ...l.content, src: url(l.content.src) } } : l)),
  };
}

const CORNER_NAMES = (): Record<Corner, string> => ({ 'top-left': w('top left'), 'top-right': w('top right'), 'bottom-left': w('bottom left'), 'bottom-right': w('bottom right') });
/** One line on what a Player event does while the playhead is inside it. */
function playerNote(e: PlayerEvent): string {
  const name = eventName(e);
  switch (e.type) {
    case 'shrink': return w('{name}: the video at {scale}%, {corner}', { name, scale: Math.round(e.scale * 100), corner: CORNER_NAMES()[e.corner] });
    case 'pause': return w('{name}: the video paused', { name });
    case 'scanned': return w("{name}: shown when a member scans", { name });
    case 'mute': return w('{name}: the sound off', { name });
    case 'extend': return w('{name}: the ad kept on after the video', { name });
  }
}

/** Sizes `el` to `size` and scales and centres it in `host`; returns the scale. A host with no size yet (or in a test DOM) shows it 1:1. */
export function fitFrame(host: HTMLElement, el: HTMLElement, size: { width: number; height: number }): number {
  const fit = Math.min((host.clientWidth - 2 * MARGIN) / size.width, (host.clientHeight - 2 * MARGIN) / size.height);
  const scale = fit > 0 ? fit : 1;
  place(el, size, { zoom: scale, x: Math.max(MARGIN, (host.clientWidth - size.width * scale) / 2), y: Math.max(MARGIN, (host.clientHeight - size.height * scale) / 2) });
  return scale;
}

/** How the frame sits in the canvas: its scale, and its top-left corner in the canvas's pixels. */
type View = { zoom: number; x: number; y: number };
function place(el: HTMLElement, size: { width: number; height: number }, v: View): void {
  Object.assign(el.style, { width: `${size.width}px`, height: `${size.height}px`, transform: `scale(${v.zoom})`, left: `${v.x}px`, top: `${v.y}px` });
  el.style.setProperty('--k', String(v.zoom));
}
/** The steps the zoom buttons and keys go through. A pinch can stop anywhere between the ends. */
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
/** How a shortcut's modifier is written in a tooltip: ⌘ on a Mac, Ctrl+ elsewhere. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+';

function union(boxes: Rect[]): Rect {
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}

export function mountCanvas(host: HTMLElement, o: CanvasOptions): {
  update(): void;
  /** A point in the window, in the frame's own pixels. */
  toFrame(clientX: number, clientY: number): { x: number; y: number };
  /** A scale (1 = 100%), the next step in or out, or back to fit; about the client point given, or the canvas's middle. */
  zoom(to: number | 'in' | 'out' | 'fit', at?: { clientX: number; clientY: number }): void;
  /** Show an image (placed at `shown`, in frame pixels) with a crop box over it; the canvas holds still until it resolves. */
  cropImage(url: string, shown: Rect): Promise<Rect | 'whole' | null>;
  cropping(): boolean;
  destroy(): void;
} {
  const { store } = o;
  const frame = host.appendChild(document.createElement('div'));
  frame.className = 'cuelay-frame';
  let slide: HTMLDivElement | undefined; // a slide show's page at the playhead (its colour, and its picture if any), there only while it shows
  const video = frame.appendChild(document.createElement('video'));
  video.className = 'cuelay-backdrop';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const stageRoot = frame.appendChild(document.createElement('div'));
  stageRoot.className = 'cuelay-stage-root';
  const overlay = frame.appendChild(document.createElement('div'));
  overlay.className = 'cuelay-overlay';

  let stage: Stage | undefined;
  let drawn: Creative | undefined;
  let drawnHidden: string[] | undefined;
  let drawnClick: string | undefined;
  let drawnViewer: string | undefined;
  let scale = 1;
  /** Zoomed or panned; fitted to the canvas when not. Editor-only, never saved; a new frame size fits again. */
  let view: View | undefined;
  let viewSize = '';
  let spaceHeld = false;

  const control = host.appendChild(document.createElement('div'));
  control.className = 'zoom-control';
  control.setAttribute('role', 'group');
  control.setAttribute('aria-label', w('Zoom'));
  const button = (zoom: string, text: string, title: string, label?: string): HTMLButtonElement => {
    const b = Object.assign(control.appendChild(document.createElement('button')), { type: 'button', title, textContent: text });
    b.dataset.zoom = zoom;
    if (label) b.setAttribute('aria-label', label);
    return b;
  };
  button('out', '−', w('Zoom out ({key})', { key: `${MOD}−` }), w('Zoom out'));
  button('fit', '', w('Zoom to fit ({key})', { key: `${MOD}0` }));
  button('in', '+', w('Zoom in ({key})', { key: `${MOD}+` }), w('Zoom in'));
  const fitButton = control.querySelector<HTMLButtonElement>('[data-zoom="fit"]')!;
  control.addEventListener('click', e => {
    const z = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-zoom]')?.dataset.zoom : undefined;
    if (z) zoom(z as 'in' | 'out' | 'fit');
  });

  /** Where the frame is now, fitted or not. */
  const current = (): View => view ?? { zoom: scale, x: parseFloat(frame.style.left) || 0, y: parseFloat(frame.style.top) || 0 };
  function zoom(to: number | 'in' | 'out' | 'fit', at?: { clientX: number; clientY: number }): void {
    if (to === 'fit') { view = undefined; return update(); }
    const z = to === 'in' ? ZOOMS.find(s => s > scale + 1e-6) ?? ZOOMS.at(-1)!
      : to === 'out' ? [...ZOOMS].reverse().find(s => s < scale - 1e-6) ?? ZOOMS[0]
      : Math.min(ZOOMS.at(-1)!, Math.max(ZOOMS[0], to));
    const h = host.getBoundingClientRect();
    const hx = at ? at.clientX - h.left : host.clientWidth / 2;
    const hy = at ? at.clientY - h.top : host.clientHeight / 2;
    const v = current();
    // The frame point under (hx, hy) stays under it.
    view = { zoom: z, x: hx - (hx - v.x) * z / v.zoom, y: hy - (hy - v.y) * z / v.zoom };
    update();
  }
  function onWheel(e: WheelEvent): void {
    if (o.ui().preview) return;
    e.preventDefault(); // neither the page's zoom nor a scroll
    const line = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) return zoom(scale * Math.exp(-Math.max(-50, Math.min(50, e.deltaY * line)) / 100), e);
    const v = current();
    view = { ...v, x: v.x - e.deltaX * line, y: v.y - e.deltaY * line };
    update();
  }
  /** Space held over the canvas (not in a field or a button) turns a drag into a pan. */
  function onSpace(e: KeyboardEvent): void {
    if (e.key !== ' ') return;
    const own = e.target instanceof Element && host.contains(e.target) && !e.target.closest('button, a, input, select, textarea, [role=button]');
    if (e.type === 'keyup' || !(e.target === document.body || own)) {
      spaceHeld = false;
    } else {
      e.preventDefault(); // or the page scrolls
      spaceHeld = true;
    }
    host.toggleAttribute('data-pan', spaceHeld);
  }
  const offSpace = (): void => { spaceHeld = false; host.removeAttribute('data-pan'); };
  let gesture: Gesture | null = null;
  let guides: Guide[] = [];
  /** The shrink at the playhead: a drag snaps to the shrunk video's edges, to lay out an L around it. */
  let shrinkOn: Extract<PlayerEvent, { type: 'shrink' }> | undefined;
  /** The selection band being dragged, in frame units. */
  let band: Rect | undefined;
  /** The text layer whose words are being typed on the canvas; Esc drops what was typed. */
  let typing: string | undefined;
  let dropTyping = false;
  /** The editor's blur: what was typed is one undo step, unless Esc dropped it or nothing changed. */
  function doneTyping(text: string): void {
    const id = typing;
    const drop = dropTyping;
    typing = undefined;
    dropTyping = false;
    const l = store.state.creative.layers.find(x => x.id === id);
    if (!drop && l?.content.kind === 'text' && l.content.text !== text) {
      store.commit(p => updateLayer(p, l.id, x => (x.content.kind === 'text' ? { ...x, content: { ...x.content, text } } : x)));
    } else update();
  }
  /** Double-click a text layer: its words in an editor over it. */
  function onDouble(e: MouseEvent): void {
    if (endCrop) return;
    const hit = editing() ? hitAt(e) : undefined;
    if (hit?.content.kind !== 'text') return;
    typing = hit.id;
    o.setUi({ selection: [hit.id] });
    update();
    const t = overlay.querySelector<HTMLTextAreaElement>('textarea.cuelay-text-edit');
    t?.focus();
    t?.select();
  }

  const editing = (): boolean => o.ui().frame === 'design' && !o.ui().preview;
  /** In the editor every Player event is granted: its layers show for its window, as the timeline draws them.
   *  A member scan has no time: its reply layers show while the designer works on it (its QR code, the scan or
   *  a reply layer selected), as a store screen shows them once someone scans. */
  const eventPhase = (id: string): Phase => {
    const e = store.state.creative.events.find(x => x.id === id);
    if (!e) return 'after';
    if (e.type === 'scanned') {
      const { selection, event } = o.ui();
      const reply = (l: Layer) => 'event' in l.timing && l.timing.event === e.id;
      const working = event === e.id || selection.includes(e.qr)
        || store.state.creative.layers.some(l => reply(l) && selection.includes(l.id));
      return working ? 'on' : 'before';
    }
    const w = eventWindow(store.state, e);
    return windowPhase(o.ui().time, w.in, w.out);
  };
  /** The shrink's video is smaller than the frame at the playhead: its window and the transitions out of it. */
  const shrunkNow = (e: PlayerEvent | undefined): boolean => e?.type === 'shrink' && shrinkScaleAt(e, o.ui().time) < 1;
  /** A band is shown while its video is smaller, as the Stage does; any other layer by its timing. */
  const visible = (l: Layer): boolean => l.inBand
    ? inBandVisible(l.inBand)
    : (l.band || l.throughL) && 'event' in l.timing // seen through the L: while the L is
    ? shrunkNow(store.state.creative.events.find(x => x.id === (l.timing as { event: string }).event))
    : layerPhase(l, o.ui().time, eventPhase) === 'on' && !settling(l);
  /** Bound to a squeezeback whose video is still shrinking: the Stage holds it back until the video is at its size. */
  const settling = (l: Layer): boolean => {
    const e = 'event' in l.timing ? store.state.creative.events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
    return e?.type === 'shrink' && shrinkScaleAt(e, o.ui().time) > e.scale + 1e-6;
  };
  /** A layer in a band shows exactly when its band does and the layout gives the band a place. */
  const inBandVisible = (id: string): boolean => {
    const b = store.state.creative.layers.find(x => x.id === id);
    return !!b && visible(b) && placed(b);
  };
  const placed = (l: Layer): boolean => hasPlace(store.state.creative, l);
  /** A point (design px) on the shrunk video at the playhead: a layer seen through the L is not there to press. */
  const onVideo = (l: Layer, x: number, y: number): boolean => {
    const { events, frame: f } = store.state.creative;
    const e = l.throughL && 'event' in l.timing ? events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
    if (e?.type !== 'shrink') return false;
    const s = shrinkScaleAt(e, o.ui().time);
    if (s >= 1) return false; // the video whole: no L, and selected it shows whole (dimmed) to be placed
    const v = videoFrac(e.corner, s);
    return x >= v.x * f.width && x < (v.x + v.w) * f.width && y >= v.y * f.height && y < (v.y + v.h) * f.height;
  };
  /** What a press or the band can pick: shown now (or selected; it shows dimmed, saying when), and neither hidden, locked nor a band without a place. */
  const pressable = (l: Layer): boolean => {
    const p = store.state;
    const held = l.inBox && (p.hidden?.includes(l.inBox) || p.locked?.includes(l.inBox)); // a card hides and locks as one
    if (held || p.hidden?.includes(l.id) || p.locked?.includes(l.id) || (l.inBand && p.hidden?.includes(l.inBand)) || !placed(l)) return false;
    return visible(l) || o.ui().selection.includes(l.id);
  };
  const seconds = (t: number): string => String(Math.round(t * 10) / 10);
  function shownWhen(l: Layer): string {
    const t = l.timing;
    const e = 'event' in t ? store.state.creative.events.find(x => x.id === t.event) : undefined;
    if (e?.type === 'scanned') return w('Shown for {s} s when a member scans', { s: seconds(e.duration) });
    const span = e ? eventWindow(store.state, e) : 'in' in t ? t : undefined;
    return span ? w('Shown {in}–{out} s', { in: seconds(span.in), out: seconds(span.out) }) : w('Not shown');
  }

  let cropFrame: unknown; // the frame size the open crop was shown on
  let endCrop: (() => void) | undefined; // set while a crop is open; ends it with null
  function update(): void {
    const p = store.state;
    const ui = o.ui();
    const size = ui.frame === 'design' ? p.creative.frame : FRAME_SIZES[ui.frame];
    if (!editing() || store.state.creative.frame !== cropFrame) endCrop?.();

    const key = `${size.width}x${size.height}`;
    if (key !== viewSize) { viewSize = key; view = undefined; }
    if (view) { place(frame, size, view); scale = view.zoom; } else scale = fitFrame(host, frame, size);
    const percent = `${Math.round(scale * 100)}%`;
    // the place being looked at, beside the zoom: otherwise only a ✓ in View says it
    fitButton.textContent = ui.place ? `${ui.place === 'screen' ? w('Screen') : w('Web page')} · ${percent}` : percent;
    fitButton.setAttribute('aria-label', w('Zoom {percent}. Zoom to fit', { percent }));
    fitButton.toggleAttribute('data-fit', !view);

    // A slide show on the design frame shows the slide at the playhead: its video lags the slides until made again.
    const items = ui.frame === 'design' ? p.slides?.items ?? [] : [];
    const page = items.length ? items[slideAt(items, ui.time)] : null;
    if (page === null) { slide?.remove(); slide = undefined; }
    else {
      slide ??= frame.insertBefore(Object.assign(document.createElement('div'), { className: 'cuelay-slide' }), video);
      slide.style.backgroundColor = slideColor(page);
      let picture = slide.querySelector('img');
      if (page.src === undefined) picture?.remove();
      else {
        picture ??= slide.appendChild(Object.assign(document.createElement('img'), { alt: '' }));
        if (picture.getAttribute('src') !== page.src) picture.setAttribute('src', page.src);
      }
    }
    const src = page === null ? o.videoUrl() : null;
    if (src === null) video.removeAttribute('src');
    else if (video.getAttribute('src') !== src) video.setAttribute('src', src);
    // While the preview plays, the hidden backdrop is not seeked along with it; it catches up when the preview stops.
    if (src !== null && !ui.preview && Math.abs(video.currentTime - ui.time) > 0.01) video.currentTime = ui.time;

    // ponytail: the Stage is rebuilt on every project change (each move of a drag). Stage has no
    // per-layer update; add one there if a creative with many images makes dragging stutter.
    const tag = tagInView(o.forTags?.(p) ?? p, ui);
    const clickThrough = tag ? tagClickThrough(tag) : p.clickThrough; // as the preview: the tag's, else the ad's
    // Another frame size shows one viewer's ad: what is for the other shape is not drawn, nor played.
    const seen = viewer(ui);
    const shipped = shippedCreative(p); // hidden layers are not drawn
    const shown = forPlayer(shipped, seen);
    if (drawn !== p.creative || drawnHidden !== p.hidden || drawnClick !== clickThrough || drawnViewer !== `${seen.orientation}/${seen.placement}`) {
      stage?.destroy();
      stage = new Stage(shownCreative(shown, o.assetUrl), stageRoot, {}, { clickThrough });
      drawn = p.creative;
      drawnHidden = p.hidden;
      drawnClick = clickThrough;
      drawnViewer = `${seen.orientation}/${seen.placement}`;
      // A QR code the player won't draw (no URL, not http, too long) is an empty box: say so here, in the editor only.
      for (const l of shown.layers) {
        if (l.content.kind !== 'qr') continue;
        const r = qrFor(qrClickUrl(l, clickThrough));
        if ('modules' in r) continue;
        const el = stageRoot.querySelector(`.cuelay-layer[data-layer="${CSS.escape(l.id)}"]`);
        el?.appendChild(document.createElement('div')).append(r.problem === 'no-url' ? w('QR code: set a URL') : w("QR code: can't be shown"));
        el?.lastElementChild!.classList.add('qr-missing');
      }
    }
    // The video eases over a shrink's transitions, which run past its window: the bands follow its scale.
    const scales = new Map<string, number>();
    for (const e of shown.events) if (e.type === 'shrink') { const s = shrinkScaleAt(e, ui.time); scales.set(e.id, s); stage!.video(e.id, s); }
    stage!.update(ui.time, eventPhase);

    const selected = editing() ? p.creative.layers.filter(l => ui.selection.includes(l.id)) : [];
    const ghosts = new Set(selected.filter(l => !visible(l)).map(l => l.id));
    /** What a selected layer's outline says: when it shows, if not now, and the one shape and placement it is for. */
    const note = (l: Layer): string => {
      const shape = l.band ? undefined : shapeOf(p.creative, l); // a squeezeback's panels: their shrink's badge says it, once
      const place = whereOf(p.creative, l).placement;
      return [ghosts.has(l.id) ? shownWhen(l) : '', shape ? SHAPE_NAMES[shape] : '', place ? PLACE_NAMES[place] : ''].filter(Boolean).join(' · ');
    };
    const typed = editing() ? p.creative.layers.find(l => l.id === typing) : undefined;
    const words = typed?.content.kind === 'text' ? typed.content : undefined;
    if (!words) typing = undefined;
    for (const el of stageRoot.querySelectorAll<HTMLElement>('.cuelay-layer[data-layer]')) {
      el.toggleAttribute('data-ghost', ghosts.has(el.dataset.layer!));
      // A layer seen through the L, selected outside its time: shown whole (dimmed) to be placed, not cut to the L.
      if (ghosts.has(el.dataset.layer!)) { const h = el.closest<HTMLElement>('.cuelay-l'); if (h) h.style.clipPath = 'none'; }
      el.toggleAttribute('data-editing', el.dataset.layer === typing); // the words show in the editor over it instead
    }
    for (const l of p.creative.layers) if (l.content.kind === 'card') stage!.thank(l.id, !!ui.thanks && selected.includes(l));

    // What the player is doing at the playhead (granted, as in the editor): a shrink moves the video.
    const playing = ui.preview ? [] : shown.events.filter(e => e.type !== 'extend' && (eventPhase(e.id) === 'on' || shrunkNow(e)));
    const shrink = playing.find(e => e.type === 'shrink');
    shrinkOn = shrink?.type === 'shrink' ? shrink : undefined;
    const eased = ui.preview ? undefined : shown.events.find((e): e is Extract<PlayerEvent, { type: 'shrink' }> => e.type === 'shrink' && (scales.get(e.id) ?? 1) < 1);
    const r = eased && shrunk(size, scales.get(eased.id)!, eased.corner);
    for (const el of slide ? [video, slide] : [video]) Object.assign(el.style, r ? { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` } : { left: '', top: '', width: '', height: '' });
    video.toggleAttribute('data-shrunk', !!r && editing()); // the edge is editing chrome, as the outlines are
    // A squeezeback's bands, selected, are one L: one outline round it (its outer edge and the video's), not a cross of panels.
    const ls = new Map<string, Layer[]>();
    for (const l of selected) if (l.band && 'event' in l.timing) ls.set(l.timing.event, [...(ls.get(l.timing.event) ?? []), l]);
    const lOutline = ([id, bands]: [string, Layer[]]) => {
      const e = p.creative.events.find(x => x.id === id);
      if (e?.type !== 'shrink') return nothing;
      const x = Math.min(...bands.map(b => b.box.x)), y = Math.min(...bands.map(b => b.box.y));
      const o = { x, y, w: Math.max(...bands.map(b => b.box.x + b.box.width)) - x, h: Math.max(...bands.map(b => b.box.y + b.box.height)) - y };
      const v = shrunk(p.creative.frame, e.scale, e.corner);
      const rect = (rx: number, ry: number, rw: number, rh: number) => `M${rx - o.x} ${ry - o.y}h${rw}v${rh}h${-rw}Z`;
      return html`
        <div class="cuelay-outline" data-l=${id} ?data-ghost=${bands.some(b => ghosts.has(b.id))} style="left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px">
          <svg viewBox="0 0 ${o.w} ${o.h}"><path d=${rect(o.x, o.y, o.w, o.h) + rect(v.x, v.y, v.width, v.height)}></path></svg>
          ${note(bands[0]) ? html`<span class="cuelay-when">${note(bands[0])}</span>` : nothing}
        </div>`;
    };
    /** A slide's or rise's way in and way out: a line from the layer's center to each dot, dragged to move it. */
    const trail = (l: Layer) => {
      // The way in and out are in the frame's directions; the outline is turned with the layer: turned back to draw them.
      const a = -(((l.rotate ?? 0) + (p.creative.layers.find(b => b.id === l.inBox)?.rotate ?? 0)) * Math.PI) / 180;
      const back = (d: Offset): Offset => ({ x: d.x * Math.cos(a) - d.y * Math.sin(a), y: d.x * Math.sin(a) + d.y * Math.cos(a) });
      const ends = ([['from', l.enter, back(l.from ?? FROM)], ['to', l.exit, back(l.to ?? TO)]] as const).filter(([, p]) => travels(p));
      const cx = l.box.width / 2, cy = l.box.height / 2;
      return ends.length ? html`
        <svg class="cuelay-path"><path d=${ends.map(([, , d]) => `M${cx} ${cy}l${d.x} ${d.y}`).join('')}></path></svg>
        ${ends.map(([k, , d]) => html`<i data-handle=${k} title=${k === 'from' ? w('Where it comes from') : w('Where it leaves to')} style="left:${cx + d.x}px;top:${cy + d.y}px"></i>`)}` : nothing;
    };
    /** The layer's turn as drawn: its own and its box's. */
    const turnOf = (l: Layer) => (l.rotate ?? 0) + (p.creative.layers.find(b => b.id === l.inBox)?.rotate ?? 0);
    render(html`
      ${[...ls].map(lOutline)}
      ${selected.filter(l => !(l.band && 'event' in l.timing)).map(l => html`
        <div class="cuelay-outline" data-selected=${l.id} ?data-ghost=${ghosts.has(l.id)} ?data-locked=${!!p.locked?.includes(l.id)}
          style="left:${l.box.x}px;top:${l.box.y}px;width:${l.box.width}px;height:${l.box.height}px;transform-origin:0 0;transform:${turnCss(l, p.creative.layers)}">
          ${selected.length === 1 && pressable(l) && !l.band ? isLine(l.content) ? [(['w', 'e'] as const).map(h => html`<i data-handle=${h} data-end title=${w('Drag to set the length and angle (Shift: by 15°)')}></i>`), trail(l)] : [
            TURNS.map(c => html`<i data-handle="turn" data-corner=${c} title=${w('Turn (Shift: by 15°)')} style="--cuelay-turn:${turnCursor(TURN_AT[c] + turnOf(l))}"></i>`), // under the resize handles
            html`<i data-handle="turn" data-knob title=${w('Turn (Shift: by 15°)')} style="--cuelay-turn:${turnCursor(TURN_AT.knob + turnOf(l))}"></i>`, // the one to see: above the top edge
            HANDLES.map(h => html`<i data-handle=${h}></i>`), trail(l)] : nothing}
          ${note(l) ? html`<span class="cuelay-when">${note(l)}</span>` : nothing}
        </div>`)}
      ${guides.map(g => html`<div class="cuelay-guide" data-axis=${g.axis} data-at=${g.at} style="${g.axis === 'x' ? 'left' : 'top'}:${g.at}px"></div>`)}
      ${playing.length ? html`<div class="cuelay-player">${playing.map(e => html`<p>${playerNote(e)}</p>`)}</div>` : nothing}
      ${typed && words ? html`<textarea class="cuelay-text-edit" aria-label=${w('Text')} spellcheck="false" .value=${words.text}
        style="left:${typed.box.x}px;top:${typed.box.y}px;width:${typed.box.width}px;height:${typed.box.height}px;transform-origin:0 0;transform:${turnCss(typed, p.creative.layers)};font-family:${words.style.family};font-size:${words.style.size}px;font-weight:${words.style.weight};color:${words.style.color};text-align:${words.style.align};line-height:${words.style.lineHeight};text-shadow:${outlineCss(words.style) || 'none'}"
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Escape') { dropTyping = true; (e.target as HTMLElement).blur(); }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.target as HTMLElement).blur();
        }}
        @blur=${(e: Event) => doneTyping((e.target as HTMLTextAreaElement).value)}></textarea>` : nothing}
      ${band ? html`<div class="cuelay-band" style="left:${band.x}px;top:${band.y}px;width:${band.width}px;height:${band.height}px"></div>` : nothing}
    `, overlay);
  }

  /** The top layer under the pointer, by the boxes: the DOM is scaled and the overlay covers the stage. */
  function hitAt(e: MouseEvent): Layer | undefined {
    if (!(e.target instanceof Node && frame.contains(e.target))) return undefined;
    const r = frame.getBoundingClientRect();
    const x = (e.clientX - r.left) / scale;
    const y = (e.clientY - r.top) / scale;
    const all = store.state.creative.layers;
    const inside = (l: Layer) => {
      if (!pressable(l) || onVideo(l, x, y)) return false; // seen through the L: not where the shrunk video is
      const q = toLocal(l, all, { x, y }); // where the press is in the layer's unturned frame
      return q.x >= l.box.x && q.x < l.box.x + l.box.width && q.y >= l.box.y && q.y < l.box.y + l.box.height;
    };
    const top = [...all].reverse();
    const hit = top.find(inside);
    return hit?.band ? top.find(l => l.inBand === hit.id && inside(l)) ?? hit : hit; // under a band's press, what is in it first
  }

  function onDown(e: PointerEvent): void {
    if (endCrop) return;
    if (e.target instanceof Element && e.target.closest('.zoom-control')) return;
    if (e.target instanceof Element && e.target.closest('.cuelay-text-edit')) return; // the words being typed: a press places the caret
    // A field's pending change (the words typed on the canvas most of all) commits now, before this press
    // takes the project it works from; the browser's own blur would come after, and the drag would undo it.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches('input, textarea, select')) active.blur();
    if (!o.ui().preview && !gesture && (e.button === 1 || (e.button === 0 && spaceHeld))) {
      e.preventDefault(); // a middle press would start the browser's autoscroll
      gesture = { pointer: e.pointerId, x: e.clientX, y: e.clientY, base: store.state, ids: [], moved: false, pan: current() };
      try { frame.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      return;
    }
    // Another size is for checking only: a press there says so, or the canvas just seems not to work.
    if (!editing() && !o.ui().preview && e.button === 0) o.setUi({ hint: w('This size is for checking only. To move layers, choose Design in View.') });
    if (!editing() || e.button !== 0 || gesture) return;
    const p = store.state;
    const ui = o.ui();
    const begin = (ids: string[], handle?: Handle, turnAt?: number): void => {
      gesture = { pointer: e.pointerId, x: e.clientX, y: e.clientY, base: p, ids, handle, moved: false, ...(turnAt !== undefined && { turnAt }) };
      // A captured pointer keeps reporting outside the frame and the window. Synthetic pointers can't be captured.
      try { frame.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      // No preventDefault: the press must still take focus out of a field, or Delete would edit the field.
    };

    const handle = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-handle]')?.dataset.handle : undefined;
    if (handle && ui.selection.length === 1) {
      const corner = (e.target as Element).closest<HTMLElement>('[data-handle]')?.dataset.corner as (typeof TURNS)[number] | undefined;
      return begin(ui.selection, handle as Handle, handle === 'turn' ? TURN_AT[corner ?? 'knob'] : undefined);
    }

    const r = frame.getBoundingClientRect();
    const x = (e.clientX - r.left) / scale;
    const y = (e.clientY - r.top) / scale;
    const hit = hitAt(e);
    if (!hit) {
      if (!e.shiftKey && ui.selection.length) o.setUi({ selection: [] });
      begin([]);
      gesture!.band = { x, y, keep: e.shiftKey ? ui.selection : [] };
    } else if (e.shiftKey) {
      o.setUi({ selection: toggleSelection(ui.selection, pressSelection(p, hit.id)) });
    } else {
      // Pressing an unselected layer selects it, with the rest of its group, and the same press can drag
      // them. A selected layer keeps the selection: a group's member picked in the panel moves alone.
      const ids = ui.selection.includes(hit.id) ? ui.selection : pressSelection(p, hit.id);
      if (ids !== ui.selection) o.setUi({ selection: ids });
      begin(ids);
    }
  }

  function onMove(e: PointerEvent): void {
    const g = gesture;
    if (!g || e.pointerId !== g.pointer) return;
    if (g.pan) {
      view = { ...g.pan, x: g.pan.x + e.clientX - g.x, y: g.pan.y + e.clientY - g.y };
      return update();
    }
    let dx = (e.clientX - g.x) / scale;
    let dy = (e.clientY - g.y) / scale;
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 3) return; // a click (with jitter) is not an edit
    const layers = g.base.creative.layers;
    if (g.band) {
      // Every layer the band touches, each with the rest of its group, after what Shift kept. Not an edit.
      g.moved = true;
      const x = g.band.x + dx;
      const y = g.band.y + dy;
      band = { x: Math.min(x, g.band.x), y: Math.min(y, g.band.y), width: Math.abs(dx), height: Math.abs(dy) };
      const b = band;
      // A band wholly on the shrunk video touches nothing seen through the L.
      const touched = layers.filter(l => {
        const t = turnedBounds(l, layers); // as drawn
        return pressable(l) && !(onVideo(l, b.x, b.y) && onVideo(l, b.x + b.width, b.y + b.height)) && t.x < b.x + b.width && b.x < t.x + t.width && t.y < b.y + b.height && b.y < t.y + t.height;
      });
      const ids = new Set(touched.flatMap(l => pressSelection(g.base, l.id)));
      o.setUi({ selection: [...g.band.keep, ...layers.map(l => l.id).filter(id => ids.has(id) && !g.band!.keep.includes(id))] });
      return;
    }
    let next: Project;
    if (g.handle) {
      const l = layers.find(l => l.id === g.ids[0]);
      if (!l) return end();
      const k = g.handle;
      if (k === 'from' || k === 'to') {
        const d: Offset = l[k] ?? (k === 'from' ? FROM : TO);
        let x = Math.round(d.x + dx), y = Math.round(d.y + dy);
        if (e.shiftKey) { if (Math.abs(x) >= Math.abs(y)) y = 0; else x = 0; } // straight across or up and down
        const at = clearFrame(l.box, { x, y }, g.base.creative.frame, l.rotate);
        next = updateLayer(g.base, l.id, x => ({ ...x, [k]: at }));
      } else if (k === 'turn') {
        const r = frame.getBoundingClientRect();
        const at = (cx: number, cy: number) => ({ x: (cx - r.left) / scale, y: (cy - r.top) / scale });
        const a = Math.round(turnAngle(l, layers, at(g.x, g.y), at(e.clientX, e.clientY), e.shiftKey) * 10) / 10;
        next = updateLayer(g.base, l.id, x => { const { rotate: _, ...rest } = x; return a ? { ...rest, rotate: a } : rest; });
        // The arrow keeps facing the way it turns: on the frame, as the pointer is captured there.
        frame.dataset.turning = '';
        frame.style.setProperty('--cuelay-turn', turnCursor((g.turnAt ?? TURN_AT.knob) + a + (layers.find(b => b.id === l.inBox)?.rotate ?? 0)));
      } else if (isLine(l.content)) {
        next = updateLayer(g.base, l.id, x => { const { rotate, box } = lineEnd(l, layers, k as 'w' | 'e', dx, dy, e.shiftKey), { rotate: _, ...rest } = x; return { ...rest, box, ...(rotate && { rotate }) }; });
      } else next = setBox(g.base, l.id, turnedResize(l, layers, k, dx, dy, keptShape(l, src => pictureShape(o.assetUrl(src)) ?? pictureShape(src))));
    } else {
      const moving = layers.filter(l => g.ids.includes(l.id) && !g.base.locked?.includes(l.id)); // a locked layer stays put
      if (!moving.length) return end();
      // All held by one turned box that stays: they move along the box, the drag turned into its frame; no snapping.
      const holder = layers.find(b => b.id === moving[0].inBox);
      if (holder?.rotate && !g.ids.includes(holder.id) && moving.every(l => l.inBox === holder.id)) {
        const a = (-holder.rotate * Math.PI) / 180;
        store[g.moved ? 'replace' : 'commit'](() => moveLayers(g.base, g.ids, dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)));
        g.moved = true;
        return;
      }
      const rect = union(moving.map(l => turnedBounds(l, layers)));
      const { frame: designed } = g.base.creative;
      const others = [...layers.filter(l => !g.ids.includes(l.id) && visible(l)).map(l => turnedBounds(l, layers)), ...(shrinkOn ? [shrunk(designed, shrinkOn.scale, shrinkOn.corner)] : [])];
      const s = snap({ ...rect, x: rect.x + dx, y: rect.y + dy }, others, designed, 4 / scale); // 4 screen px
      dx += s.dx;
      dy += s.dy;
      guides = s.guides;
      next = moveLayers(g.base, g.ids, dx, dy);
    }
    if (g.moved) store.replace(() => next); else store.commit(() => next);
    g.moved = true;
  }

  /** pointerup, pointercancel and a lost capture all end the gesture the same way: nothing stays in drag mode. */
  function end(e?: PointerEvent): void {
    if (!gesture || (e && e.pointerId !== gesture.pointer)) return;
    const { pointer } = gesture;
    gesture = null;
    guides = [];
    delete frame.dataset.turning;
    frame.style.removeProperty('--cuelay-turn');
    band = undefined;
    try { frame.releasePointerCapture(pointer); } catch { /* already released */ }
    update();
  }

  host.addEventListener('pointerdown', onDown);
  host.addEventListener('dblclick', onDouble);
  host.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('keydown', onSpace);
  document.addEventListener('keyup', onSpace);
  window.addEventListener('blur', offSpace);
  frame.addEventListener('pointermove', onMove);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) frame.addEventListener(type, end);
  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => update());
  resize?.observe(host);
  update();

  return {
    update,
    toFrame(clientX, clientY) {
      const r = frame.getBoundingClientRect();
      return { x: (clientX - r.left) / scale, y: (clientY - r.top) / scale };
    },
    zoom,
    cropping: () => !!endCrop,
    cropImage(url, shown) {
      if (endCrop || !editing()) return Promise.resolve(null); // one crop at a time; the open one is left alone
      const size = cropFrame = store.state.creative.frame;
      const ctl = new AbortController();
      endCrop = () => ctl.abort();
      return mountCrop(frame, { url, shown, frame: size, scale: () => scale, signal: ctl.signal }).then(v => { endCrop = undefined; return v; });
    },
    destroy() {
      endCrop?.();
      resize?.disconnect();
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('dblclick', onDouble);
      host.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onSpace);
      document.removeEventListener('keyup', onSpace);
      window.removeEventListener('blur', offSpace);
      control.remove();
      stage?.destroy();
      frame.remove();
    },
  };
}
