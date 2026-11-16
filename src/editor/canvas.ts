// The canvas (§6.1): the design frame over the reference video's frame at the playhead. Layers are drawn
// by the runtime's Stage (one render path); this file adds the backdrop, the selection overlay and the
// pointer gestures. A gesture is one undo step: the first move commits, the rest replace.
import { html, nothing, render } from 'lit-html';
import type { Box, Corner, Creative, Layer, PlayerEvent } from '../creative/creative';
import { fontFile, type CuratedFont } from '../fonts/catalogue';
import { usedFonts } from '../fonts/export-fonts';
import type { Project } from '../project/project';
import { Stage } from '../runtime/stage';
import { layerPhase, windowPhase, type Phase } from '../runtime/timing';
import { eventName, eventWindow, MIN_SIZE, moveLayers, setBox, shippedCreative, updateLayer } from './actions';
import type { FrameSize, Ui } from './app';
import { pressSelection, toggleSelection } from './groups';
import { snap, type Guide, type Rect } from './snap';
import type { Store } from './store';

/** Preview sizes of the frame-size switcher (§6.1); `design` is the creative's own frame. */
export const FRAME_SIZES: Record<Exclude<FrameSize, 'design'>, { width: number; height: number; label: string }> = {
  small: { width: 320, height: 180, label: 'Small inline' },
  large: { width: 1280, height: 720, label: 'Large inline' },
  fullscreen: { width: 1920, height: 1080, label: 'Fullscreen' },
  vertical: { width: 360, height: 640, label: 'Vertical' },
};

export type CanvasOptions = {
  store: Store<Project>;
  ui: () => Ui;
  setUi: (u: Partial<Ui>) => void;
  /** The URL an `assets/…` path is shown from (an object URL the app owns). */
  assetUrl: (path: string) => string;
  /** The reference video to show, or null when there is none to show. */
  videoUrl: () => string | null;
};

const MARGIN = 24; // px around the fitted frame
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = (typeof HANDLES)[number];
type Gesture = {
  pointer: number; x: number; y: number;
  /** The project when the gesture began: every move is computed from it, not from the last move. */
  base: Project; ids: string[]; handle?: Handle; moved: boolean;
  /** A press on empty space: where it began, in frame units, and the selection Shift keeps. */
  band?: { x: number; y: number; keep: string[] };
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

/** Where a shrink puts the video in a frame of `size`, as the runtime asks the player to (player-track.ts). */
function shrunk(size: { width: number; height: number }, scale: number, corner: Corner): Rect {
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  return { x: corner.endsWith('right') ? size.width - width : 0, y: corner.startsWith('bottom') ? size.height - height : 0, width, height };
}

/** One line on what a Player event does while the playhead is inside it. */
function playerNote(e: PlayerEvent): string {
  const name = eventName(e);
  switch (e.type) {
    case 'shrink': return `${name}: the video at ${Math.round(e.scale * 100)}%, ${e.corner.replace('-', ' ')}`;
    case 'pause': return `${name}: the video paused`;
    case 'mute': return `${name}: the sound off`;
    case 'fullscreen': return `${name}: the player asked to go fullscreen`;
    case 'extend': return `${name}: the ad kept on after the video`;
  }
}

/** Sizes `el` to `size` and scales and centres it in `host`; returns the scale. A host with no size yet (or in a test DOM) shows it 1:1. */
export function fitFrame(host: HTMLElement, el: HTMLElement, size: { width: number; height: number }): number {
  const fit = Math.min((host.clientWidth - 2 * MARGIN) / size.width, (host.clientHeight - 2 * MARGIN) / size.height);
  const scale = fit > 0 ? fit : 1;
  Object.assign(el.style, {
    width: `${size.width}px`, height: `${size.height}px`, transform: `scale(${scale})`,
    left: `${Math.max(MARGIN, (host.clientWidth - size.width * scale) / 2)}px`,
    top: `${Math.max(MARGIN, (host.clientHeight - size.height * scale) / 2)}px`,
  });
  el.style.setProperty('--k', String(scale));
  return scale;
}

function union(boxes: Box[]): Rect {
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
}

/** A box resized from `handle` by (dx, dy), the opposite side staying where it is. */
function resized(b: Box, handle: Handle, dx: number, dy: number): Partial<Box> {
  const out: Partial<Box> = {};
  if (handle.includes('e')) out.width = Math.max(MIN_SIZE, Math.round(b.width + dx));
  if (handle.includes('w')) { out.width = Math.max(MIN_SIZE, Math.round(b.width - dx)); out.x = b.x + b.width - out.width; }
  if (handle.includes('s')) out.height = Math.max(MIN_SIZE, Math.round(b.height + dy));
  if (handle.includes('n')) { out.height = Math.max(MIN_SIZE, Math.round(b.height - dy)); out.y = b.y + b.height - out.height; }
  return out;
}

export function mountCanvas(host: HTMLElement, o: CanvasOptions): {
  update(): void;
  /** A point in the window, in the frame's own pixels. */
  toFrame(clientX: number, clientY: number): { x: number; y: number };
  destroy(): void;
} {
  const { store } = o;
  const frame = host.appendChild(document.createElement('div'));
  frame.className = 'cuelay-frame';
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
  let scale = 1;
  let gesture: Gesture | null = null;
  let guides: Guide[] = [];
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
  /** In the editor every Player event is granted: its layers show for its window, as the timeline draws them. */
  const eventPhase = (id: string): Phase => {
    const e = store.state.creative.events.find(x => x.id === id);
    if (!e) return 'after';
    const w = eventWindow(store.state, e);
    return windowPhase(o.ui().time, w.in, w.out);
  };
  const visible = (l: Layer): boolean => layerPhase(l, o.ui().time, eventPhase) === 'on';
  /** A selected layer is found and moved even outside its time: it shows dimmed, saying when it is shown. */
  /** What a press or the band can pick: shown now (or selected), and neither hidden nor locked. */
  const pressable = (l: Layer): boolean => {
    const p = store.state;
    if (p.hidden?.includes(l.id) || p.locked?.includes(l.id)) return false;
    return visible(l) || o.ui().selection.includes(l.id);
  };
  const seconds = (t: number): string => String(Math.round(t * 10) / 10);
  function shownWhen(l: Layer): string {
    const t = l.timing;
    const e = 'event' in t ? store.state.creative.events.find(x => x.id === t.event) : undefined;
    const w = e ? eventWindow(store.state, e) : 'in' in t ? t : undefined;
    return w ? `Shown ${seconds(w.in)}–${seconds(w.out)} s` : 'Not shown';
  }

  function update(): void {
    const p = store.state;
    const ui = o.ui();
    const size = ui.frame === 'design' ? p.creative.frame : FRAME_SIZES[ui.frame];

    scale = fitFrame(host, frame, size);

    const src = o.videoUrl();
    if (src === null) video.removeAttribute('src');
    else if (video.getAttribute('src') !== src) video.setAttribute('src', src);
    // While the preview plays, the hidden backdrop is not seeked along with it; it catches up when the preview stops.
    if (src !== null && !ui.preview && Math.abs(video.currentTime - ui.time) > 0.01) video.currentTime = ui.time;

    // ponytail: the Stage is rebuilt on every project change (each move of a drag). Stage has no
    // per-layer update; add one there if a creative with many images makes dragging stutter.
    if (drawn !== p.creative || drawnHidden !== p.hidden) {
      stage?.destroy();
      stage = new Stage(shownCreative(shippedCreative(p), o.assetUrl), stageRoot); // hidden layers are not drawn
      drawn = p.creative;
      drawnHidden = p.hidden;
    }
    stage!.update(ui.time, eventPhase);

    const selected = editing() ? p.creative.layers.filter(l => ui.selection.includes(l.id)) : [];
    const ghosts = new Set(selected.filter(l => !visible(l)).map(l => l.id));
    const typed = editing() ? p.creative.layers.find(l => l.id === typing) : undefined;
    const words = typed?.content.kind === 'text' ? typed.content : undefined;
    if (!words) typing = undefined;
    for (const el of stageRoot.querySelectorAll<HTMLElement>('.cuelay-layer[data-layer]')) {
      el.toggleAttribute('data-ghost', ghosts.has(el.dataset.layer!));
      el.toggleAttribute('data-editing', el.dataset.layer === typing); // the words show in the editor over it instead
    }
    for (const l of p.creative.layers) if (l.content.kind === 'card') stage!.thank(l.id, !!ui.thanks && selected.includes(l));

    // What the player is doing at the playhead (granted, as in the editor): a shrink moves the video.
    const playing = ui.preview ? [] : p.creative.events.filter(e => e.type !== 'extend' && eventPhase(e.id) === 'on');
    const shrink = playing.find(e => e.type === 'shrink');
    const r = shrink?.type === 'shrink' ? shrunk(size, shrink.scale, shrink.corner) : undefined;
    Object.assign(video.style, r ? { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` } : { left: '', top: '', width: '', height: '' });
    video.toggleAttribute('data-shrunk', !!r);
    render(html`
      ${selected.map(l => html`
        <div class="cuelay-outline" data-selected=${l.id} ?data-ghost=${ghosts.has(l.id)} ?data-locked=${!!p.locked?.includes(l.id)}
          style="left:${l.box.x}px;top:${l.box.y}px;width:${l.box.width}px;height:${l.box.height}px">
          ${selected.length === 1 && pressable(l) ? HANDLES.map(h => html`<i data-handle=${h}></i>`) : nothing}
          ${ghosts.has(l.id) ? html`<span class="cuelay-when">${shownWhen(l)}</span>` : nothing}
        </div>`)}
      ${guides.map(g => html`<div class="cuelay-guide" data-axis=${g.axis} data-at=${g.at} style="${g.axis === 'x' ? 'left' : 'top'}:${g.at}px"></div>`)}
      ${playing.length ? html`<div class="cuelay-player">${playing.map(e => html`<p>${playerNote(e)}</p>`)}</div>` : nothing}
      ${typed && words ? html`<textarea class="cuelay-text-edit" aria-label="Text" spellcheck="false" .value=${words.text}
        style="left:${typed.box.x}px;top:${typed.box.y}px;width:${typed.box.width}px;height:${typed.box.height}px;font-family:${words.style.family};font-size:${words.style.size}px;font-weight:${words.style.weight};color:${words.style.color};text-align:${words.style.align};line-height:${words.style.lineHeight}"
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
    return [...store.state.creative.layers].reverse().find(l => pressable(l) && x >= l.box.x && x < l.box.x + l.box.width && y >= l.box.y && y < l.box.y + l.box.height);
  }

  function onDown(e: PointerEvent): void {
    if (!editing() || e.button !== 0 || gesture) return;
    if (e.target instanceof Element && e.target.closest('.cuelay-text-edit')) return; // the words being typed: a press places the caret
    const p = store.state;
    const ui = o.ui();
    const begin = (ids: string[], handle?: Handle): void => {
      gesture = { pointer: e.pointerId, x: e.clientX, y: e.clientY, base: p, ids, handle, moved: false };
      // A captured pointer keeps reporting outside the frame and the window. Synthetic pointers can't be captured.
      try { frame.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
      // No preventDefault: the press must still take focus out of a field, or Delete would edit the field.
    };

    const handle = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-handle]')?.dataset.handle : undefined;
    if (handle && ui.selection.length === 1) return begin(ui.selection, handle as Handle);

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
      const touched = layers.filter(l => pressable(l) && l.box.x < b.x + b.width && b.x < l.box.x + l.box.width && l.box.y < b.y + b.height && b.y < l.box.y + l.box.height);
      const ids = new Set(touched.flatMap(l => pressSelection(g.base, l.id)));
      o.setUi({ selection: [...g.band.keep, ...layers.map(l => l.id).filter(id => ids.has(id) && !g.band!.keep.includes(id))] });
      return;
    }
    let next: Project;
    if (g.handle) {
      const l = layers.find(l => l.id === g.ids[0]);
      if (!l) return end();
      next = setBox(g.base, l.id, resized(l.box, g.handle, dx, dy));
    } else {
      const moving = layers.filter(l => g.ids.includes(l.id));
      if (!moving.length) return end();
      const rect = union(moving.map(l => l.box));
      const s = snap({ ...rect, x: rect.x + dx, y: rect.y + dy }, layers.filter(l => !g.ids.includes(l.id) && visible(l)).map(l => l.box), g.base.creative.frame, 4 / scale); // 4 screen px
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
    band = undefined;
    try { frame.releasePointerCapture(pointer); } catch { /* already released */ }
    update();
  }

  host.addEventListener('pointerdown', onDown);
  host.addEventListener('dblclick', onDouble);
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
    destroy() {
      resize?.disconnect();
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('dblclick', onDouble);
      stage?.destroy();
      frame.remove();
    },
  };
}
