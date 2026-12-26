// Every change the editor makes to a project: pure functions that return a new project and share
// what did not change (undo keeps the old one).
import { bandsOf, fitInBand, hasPlace, syncBands } from '../creative/bands';
import { drawnIn, MIN_SIZE } from './turn';
import type { BandLayout, BandPiece, Box, Content, Corner, Creative, Layer, Orientation, Placement, PlayerEvent, TextStyle } from '../creative/creative';
import { follows, meets, whereOf, type Where } from '../creative/orientation';
import { baseUrlProblem } from '../export/export';
import type { Group, Project, ReferenceVideo } from '../project/project';
import { answerLinkProblem, urlProblem } from '../creative/ad-parameters';
import { NAME } from '../creative/variables';
import { isHttpUrl } from '../protocol/messages';
import type { Snapshot } from '../vast/snapshot';
import { parseTag, TagError, type Tag } from '../vast/tag';
import { w } from './words';
import { syncBoxes } from '../creative/boxes';
import { BOX_KINDS, L_KINDS } from '../creative/creative';

export { MIN_SIZE } from './turn';
const DUPLICATE_OFFSET = 16;

/** Every change to the layers comes through here: a squeezeback's bands stay under every other layer, whatever is
 *  added or moved later, and every card stays whole (syncBoxes). */
export const withLayers = (p: Project, layers: Layer[]): Project =>
  cardGroups({ ...p, creative: { ...p.creative, layers: syncBoxes(p.creative.layers, [
    ...layers.filter(l => l.band), ...layers.filter(l => !l.band && l.throughL), ...layers.filter(l => !l.band && !l.throughL),
  ]) } });

/** What is in a box is in exactly its box's group, so a card is never grouped apart. */
export function cardGroups(p: Project): Project {
  if (!p.groups.length) return p;
  const { layers } = p.creative;
  const held = layers.filter(l => l.inBox);
  // Seen through the L, itself or as its box is: such layers stay at the bottom, so a group (one run) can't mix them.
  const through = new Set(layers.filter(l => l.throughL || (l.inBox && layers.find(b => b.id === l.inBox)?.throughL)).map(l => l.id));
  const groups = p.groups
    .map(g => {
      let ids = [...g.layers.filter(id => !held.some(l => l.id === id)), ...held.filter(l => g.layers.includes(l.inBox!)).map(l => l.id)];
      // Mixed: it keeps whichever kind most of it is (a tie keeps the layers that are not seen through the L).
      const t = ids.filter(id => through.has(id));
      if (t.length && t.length < ids.length) ids = t.length * 2 > ids.length ? t : ids.filter(id => !through.has(id));
      return { ...g, layers: ids };
    })
    .filter(g => g.layers.length);
  return { ...p, groups };
}

/** One past the highest number any of these ids ends with, so an id is never handed out twice. */
export const nextNumber = (items: { id: string }[]): number =>
  1 + Math.max(0, ...items.map(l => Number(/-(\d+)$/.exec(l.id)?.[1] ?? 0)));
/** Timeline times are tenths of a second. */
export const tenth = (s: number): number => Math.round(s * 10) / 10;

/** The frame the defaults below are drawn for; a new layer is scaled from it to the creative's frame, so it reads
 *  the same on a 1920×1080 screen as on this one. */
const DEFAULT_FRAME = { width: 640, height: 360 };
const DEFAULTS = {
  text: { width: 240, height: 60 },
  box: { width: 200, height: 120 },
  image: { width: 200, height: 200 },
  card: { width: 280, height: 200 },
  marquee: { width: 0, height: 48 }, // as wide as the frame
  qr: { width: 200, height: 200 },
  shape: { width: 160, height: 120 },
};
export type ShapeName = Extract<Content, { kind: 'shape' }>['shape'];
/** A line or an arrow: drawn by its outline alone, and placed by its two ends. */
export const isLine = (c: Content): boolean => c.kind === 'shape' && (c.shape === 'line' || c.shape === 'arrow');
const shapeName = (shape: ShapeName, n: number): string => ({
  line: w('Line {n}', { n }), arrow: w('Arrow {n}', { n }), oval: w('Oval {n}', { n }), star: w('Star {n}', { n }), bubble: w('Speech bubble {n}', { n }),
})[shape];
/** A new layer's name: its kind and number. */
const layerName = (kind: Exclude<Content['kind'], 'shape'>, n: number): string => ({
  text: w('Text {n}', { n }), box: w('Box {n}', { n }), image: w('Image {n}', { n }), card: w('Question {n}', { n }), marquee: w('Marquee {n}', { n }), qr: w('QR code {n}', { n }),
})[kind];
const BODY: TextStyle = { family: 'system-ui, sans-serif', size: 18, weight: 600, color: '#111827', align: 'left', lineHeight: 1.3 };

function newContent(kind: Content['kind'], src: string, shape: ShapeName): Content {
  switch (kind) {
    case 'box': return { kind };
    case 'shape': return { kind, shape };
    case 'text': return { kind, text: w('Text'), style: { family: 'system-ui, sans-serif', size: 32, weight: 700, color: '#ffffff', align: 'center', lineHeight: 1.2 } };
    case 'image': return { kind, src, fit: 'contain' };
    case 'card': return { kind, question: w('Have you heard of this brand?'), choices: [w('Yes'), w('No')], skip: w('Skip'), text: BODY, choice: { fill: '#2563eb', color: '#ffffff', radius: 6 } };
    case 'marquee': return { kind, text: w('Your message here'), style: { ...BODY, size: 24, color: '#ffffff', lineHeight: 1.2 } };
    case 'qr': return { kind, color: '#000000', background: '#ffffff' };
  }
}

/**
 * A new layer on top, where that kind usually goes: a QR code in the bottom-right corner, text in the
 * upper part, the rest centred; taken, the nearest free place, so the first few don't pile up.
 * Shown for the whole video, but a question asks in the last 10 s (over the whole video it hides it)
 * and a marquee is a band along the bottom that crosses in the first 10 s.
 */
export function addLayer(p: Project, kind: Content['kind'], o: { src?: string; width?: number; height?: number; shape?: ShapeName } = {}): { project: Project; id: string } {
  const { frame, duration, layers } = p.creative;
  const n = nextNumber(layers);
  const k = Math.min(frame.width / DEFAULT_FRAME.width, frame.height / DEFAULT_FRAME.height);
  const content = newContent(kind, o.src ?? '', o.shape ?? 'oval');
  const line = isLine(content);
  const d = line ? { width: 200, height: 24 } : o.shape === 'star' ? { width: 120, height: 120 } : DEFAULTS[kind]; // a line's height is what a finger can press
  const marquee = kind === 'marquee';
  const width = Math.max(MIN_SIZE, Math.round(o.width ?? (marquee ? frame.width : d.width * k)));
  const height = Math.max(MIN_SIZE, Math.round(o.height ?? d.height * k));
  // Its usual spot; taken, the nearest spot (on a grid of margins) that overlaps no layer and keeps the margin;
  // none, 16 px down and right of any layer already there, while it still fits the frame.
  const margin = Math.round(Math.min(frame.width, frame.height) * 0.05);
  let x = kind === 'qr' ? frame.width - width - margin : Math.round((frame.width - width) / 2);
  let y = kind === 'qr' ? frame.height - height - margin
    : kind === 'text' ? Math.round(frame.height * 0.15) : Math.round((frame.height - height) / 2);
  x = Math.max(0, x);
  y = Math.max(0, y);
  const free = (fx: number, fy: number): boolean =>
    !layers.some(({ box: b }) => fx < b.x + b.width && b.x < fx + width && fy < b.y + b.height && b.y < fy + height);
  if (!marquee && !free(x, y)) {
    const step = Math.max(8, margin);
    let best: { x: number; y: number; d: number } | undefined;
    for (let gy = margin; gy + height <= frame.height - margin; gy += step) {
      for (let gx = margin; gx + width <= frame.width - margin; gx += step) {
        const d = (gx - x) ** 2 + (gy - y) ** 2;
        if (free(gx, gy) && (!best || d < best.d)) best = { x: gx, y: gy, d };
      }
    }
    if (best) ({ x, y } = best);
  }
  while (!marquee && layers.some(l => l.box.x === x && l.box.y === y) && x + 16 + width <= frame.width && y + 16 + height <= frame.height) {
    x += 16;
    y += 16;
  }
  const layer: Layer = {
    id: `${kind}-${n}`, name: content.kind === 'shape'
      ? shapeName(content.shape, 1 + layers.filter(l => l.content.kind === 'shape' && l.content.shape === content.shape).length)
      : layerName(content.kind, 1 + layers.filter(l => l.content.kind === kind && !l.band).length), // numbered among its kind, as the rows show
    box: marquee
      ? { x: 0, y: frame.height - height, width, height, h: 'both', v: 'end' }
      : { x, y, width, height, ...(kind === 'qr' ? { h: 'end', v: 'end' } : { h: 'start', v: 'start' }) }, // a QR keeps to its corner
    timing: { in: kind === 'card' ? Math.max(0, duration - 10) : 0, out: marquee ? Math.min(duration, 10) : duration },
    enter: marquee ? 'none' : 'fade', exit: marquee ? 'none' : 'fade',
    style: { box: { fill: '#2563eb', radius: 8 }, card: { fill: '#ffffff', radius: 12 }, marquee: { fill: '#111827' }, text: {}, image: {}, qr: {},
      shape: line ? { borderWidth: 4, borderColor: '#ffffff' } : { fill: '#2563eb' } }[kind],
    content,
    ...(kind === 'card' && { placement: 'web' as const }), // nobody answers a question on a store screen
  };
  // Type, corners and borders as the box: drawn for DEFAULT_FRAME (the box is already sized).
  const { box: _, ...rest } = scaled(layer, k);
  return { project: withLayers(p, [...layers, { ...layer, ...rest }]), id: layer.id };
}

/** A scrim: a box whose fill fades out, so words over the video stay readable. Its fill alone says it is one, and which way. */
const SCRIMS = {
  bottom: 'linear-gradient(to top, C, T)', top: 'linear-gradient(to bottom, C, T)', left: 'linear-gradient(to right, C, T)', right: 'linear-gradient(to left, C, T)',
  center: 'radial-gradient(C, T)', edges: 'radial-gradient(T, C)',
};
export type ScrimFrom = keyof typeof SCRIMS;
/** T is the same colour, unseen: `transparent` is black, which greys a light fade in older Safari. */
export const scrimFill = (from: ScrimFrom, color: string): string => SCRIMS[from].replace('C', color).replace('T', `${color}00`);
/** Where a scrim's fill is solid, and its colour; undefined: not a scrim's. */
export function scrimOf(fill: string | undefined): { from: ScrimFrom; color: string } | undefined {
  const color = /^(?:linear|radial)-gradient\(.*?(#[0-9a-f]{6})/i.exec(fill ?? '')?.[1];
  const from = color && (Object.keys(SCRIMS) as ScrimFrom[]).find(k => scrimFill(k, color) === fill);
  return from ? { from, color: color! } : undefined;
}
/** The half of the frame a scrim covers (all of it, from the centre or the edges), stretching with the player. */
export function scrimBox({ width, height }: { width: number; height: number }, from: ScrimFrom): Box {
  const w2 = Math.round(width / 2), h2 = Math.round(height / 2);
  const all: Box = { x: 0, y: 0, width, height, h: 'both', v: 'both' };
  return from === 'bottom' ? { ...all, y: height - h2, height: h2, v: 'end' } : from === 'top' ? { ...all, height: h2, v: 'start' }
    : from === 'left' ? { ...all, width: w2, h: 'start' } : from === 'right' ? { ...all, x: width - w2, width: w2, h: 'end' } : all;
}
/** A scrim still where its direction puts it goes to that place again, on this frame and from this side; one moved, sized or put in something by hand stays. */
export function placeScrim(l: Layer, was: { width: number; height: number }, to = was, from = scrimOf(l.style.fill)?.from): Box | undefined {
  const at = scrimOf(l.style.fill), b = at && scrimBox(was, at.from);
  return b && from && (Object.keys(b) as (keyof Box)[]).every(k => b[k] === l.box[k]) ? scrimBox(to, from) : undefined;
}
/** A new scrim, up from the bottom, under the first words shown while it is (with their group), over any picture they are on. */
export function addScrim(p: Project, span = { in: 0, out: p.creative.duration }): { project: Project; id: string } {
  const { project, id } = addLayer(p, 'box');
  const rest = project.creative.layers.filter(l => l.id !== id), n = 1 + rest.filter(l => scrimOf(l.style.fill)).length;
  const scrim: Layer = { ...project.creative.layers.find(l => l.id === id)!, name: w('Scrim {n}', { n }), timing: { ...span }, box: scrimBox(p.creative.frame, 'bottom'), style: { fill: scrimFill('bottom', '#000000'), opacity: 0.7 } };
  const words = rest.find(l => (l.content.kind === 'text' || l.content.kind === 'marquee') && !l.inBox && 'in' in l.timing && l.timing.in < span.out && l.timing.out > span.in);
  const block = p.groups.find(g => words && g.layers.includes(words.id))?.layers ?? [words?.id];
  const at = rest.findIndex(l => block.includes(l.id));
  return { project: withLayers(project, at < 0 ? [...rest, scrim] : [...rest.slice(0, at), scrim, ...rest.slice(at)]), id };
}

/** A web address as typed: a bare domain (shop.example/spring) gets https://, anything else is left as it is. */
export const withScheme = (s: string): string => (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(s) ? `https://${s}` : s);

export function updateLayer(p: Project, id: string, f: (l: Layer) => Layer): Project {
  return withLayers(p, p.creative.layers.map(l => (l.id === id ? f(l) : l)));
}

/** Whole pixels, and never smaller than MIN_SIZE. */
export function setBox(p: Project, id: string, box: Partial<Box>): Project {
  return updateLayer(p, id, l => {
    const b = { ...l.box, ...box };
    return { ...l, box: { ...b, x: Math.round(b.x), y: Math.round(b.y), width: Math.max(MIN_SIZE, Math.round(b.width)), height: Math.max(MIN_SIZE, Math.round(b.height)) } };
  });
}

/**
 * An image layer shows `src` (of `size`, when known). Contained, its rectangle shrinks to the picture's shape,
 * as big as fits in the old one around the same centre: no empty space beside the picture.
 */
export function setImage(p: Project, id: string, src: string, size?: { width: number; height: number }): Project {
  const l = p.creative.layers.find(x => x.id === id);
  if (l?.content.kind !== 'image') return p;
  const q = updateLayer(p, id, x => ({ ...x, content: { ...l.content, src } as typeof l.content }));
  return l.content.fit === 'contain' && size && size.width > 0 && size.height > 0 ? packed(q, id, size.width / size.height) : q;
}

/** The layer's rectangle at shape `r` (width over height), as big as fits in it, around the same centre. */
export function packed(p: Project, id: string, r: number): Project {
  const b = p.creative.layers.find(x => x.id === id)?.box;
  if (!b || !(r > 0)) return p;
  const width = Math.min(b.width, b.height * r), height = width / r;
  return setBox(p, id, { x: b.x + (b.width - width) / 2, y: b.y + (b.height - height) / 2, width, height });
}

/** A contained image keeps its picture's shape (when known): never space between the picture and its rectangle. */
export function keptShape(l: Layer, shapeOf: (src: string) => number | undefined): number | undefined {
  return l.content.kind === 'image' && l.content.fit === 'contain' ? shapeOf(l.content.src) : undefined;
}

/** A locked layer stays put: a drag and a nudge leave it out; so does a band, placed by its shrink. */
const movable = (p: Project, ids: string[]): string[] =>
  ids.filter(id => !p.locked?.includes(id) && !p.creative.layers.some(l => l.id === id && (l.band || (l.inBox && p.locked?.includes(l.inBox)))));

export function moveLayers(p: Project, all: string[], dx: number, dy: number): Project {
  const ids = movable(p, all);
  return withLayers(p, p.creative.layers.map(l =>
    ids.includes(l.id) ? { ...l, box: { ...l.box, x: Math.round(l.box.x + dx), y: Math.round(l.box.y + dy) } } : l));
}

// Groups (project.ts): every action here leaves a group's layers next to each other in the order, and
// leaves no group empty or naming a layer that is gone.

/** Whether a layer shows with this event. */
const showsWith = (l: Layer, eventId: string): boolean => 'event' in l.timing && l.timing.event === eventId;

/** `p` without the member scans whose last reply layer went since `was`: a scan with nothing to show is no scan. */
const silenced = (was: Project, p: Project): Project => p.creative.events
  .filter(e => e.type === 'scanned' && was.creative.layers.some(l => showsWith(l, e.id)) && !p.creative.layers.some(l => showsWith(l, e.id)))
  .reduce((q, e) => deleteEvent(q, e.id), p);

/** A group loses its deleted layers, and goes with its last one. */
export function deleteLayers(p: Project, ids: string[]): Project {
  // its QR code goes, so its member scan and the reply layers go too (one scan per shape: maybe several)
  for (const scan of p.creative.events.filter(e => e.type === 'scanned' && ids.includes(e.qr))) p = deleteEvent(p, scan.id);
  // a squeezeback's bands all go, so the squeezeback goes: they are all it has
  for (const s of p.creative.events.filter(e => e.type === 'shrink')) {
    const bands = bandsOf(p.creative, s.id);
    if (bands.length && bands.every(l => ids.includes(l.id))) p = deleteEvent(p, s.id);
  }
  const groups = p.groups.some(g => g.layers.some(l => ids.includes(l)))
    ? p.groups.map(g => ({ ...g, layers: g.layers.filter(l => !ids.includes(l)) })).filter(g => g.layers.length)
    : p.groups;
  let out: Project = { ...withLayers(p, p.creative.layers.filter(l => !ids.includes(l.id))), groups };
  for (const list of ['hidden', 'locked'] as const) out = setList(out, list, (p[list] ?? []).filter(id => !ids.includes(id)));
  return silenced(p, synced(out));
}

/** `hidden` or `locked`, as given; the key goes when the list is empty, so a file never holds an empty one. */
function setList(p: Project, key: 'hidden' | 'locked', ids: string[]): Project {
  const { [key]: _, ...rest } = p;
  return ids.length ? { ...rest, [key]: ids } : rest;
}
const toggle = (p: Project, key: 'hidden' | 'locked', id: string): Project => {
  if (!p.creative.layers.some(l => l.id === id)) return p;
  const now = p[key] ?? [];
  return setList(p, key, now.includes(id) ? now.filter(x => x !== id) : [...now, id]);
};
/** Hidden: not drawn in the editor, and left out of the preview and the export. */
export const toggleHidden = (p: Project, id: string): Project => toggle(p, 'hidden', id);
/** Locked: the canvas does not pick or move it. Still exported. */
export const toggleLocked = (p: Project, id: string): Project => toggle(p, 'locked', id);
/** The creative the preview plays and the export ships: without the hidden layers. */
export function shippedCreative(p: Project): Creative {
  // A hidden band or box hides what is in it, before scans are looked for: a QR in a hidden card takes its scan along.
  let hidden = p.hidden ?? [];
  hidden = [...hidden, ...p.creative.layers.filter(l => hidden.includes(l.inBand ?? l.inBox ?? '')).map(l => l.id)];
  // A hidden QR code ships without its member scan, and so without the reply layers.
  const scans = p.creative.events.filter(e => e.type === 'scanned' && hidden.includes(e.qr)).map(e => e.id);
  if (scans.length) {
    hidden = [...hidden, ...p.creative.layers.filter(l => 'event' in l.timing && scans.includes(l.timing.event)).map(l => l.id)];
    p = { ...p, creative: { ...p.creative, events: p.creative.events.filter(e => !scans.includes(e.id)) } };
  }
  return hidden.length ? { ...p.creative, layers: p.creative.layers.filter(l => !hidden.includes(l.id)) } : p.creative;
}

/**
 * Each copy sits right above its source, offset so it can be seen, and in its source's group. A group duplicated
 * whole is copied as a new group, its block right above the original's.
 */
export function duplicateLayers(p: Project, ids: string[]): { project: Project; ids: string[] } {
  let n = nextNumber(p.creative.layers);
  let g = nextNumber(p.groups);
  const made: string[] = [];
  const copies = new Map<string, Layer>();
  for (const l of p.creative.layers) {
    if (!ids.includes(l.id)) continue;
    const id = `${l.content.kind}-${n++}`;
    made.push(id);
    copies.set(l.id, { ...l, id, name: w('{name} copy', { name: l.name }), box: { ...l.box, x: l.box.x + DUPLICATE_OFFSET, y: l.box.y + DUPLICATE_OFFSET } });
  }
  // A copy of what is in a box goes in the box's copy when there is one, else in the same box.
  for (const [id, c] of copies) if (c.inBox && copies.has(c.inBox)) copies.set(id, { ...c, inBox: copies.get(c.inBox)!.id });
  const whole = p.groups.filter(x => x.layers.every(l => copies.has(l)));
  const wholeOf = (id: string) => whole.find(x => x.layers.includes(id));
  const top = new Map(whole.map(x => [x, p.creative.layers.filter(l => x.layers.includes(l.id)).at(-1)!.id]));
  const layers = p.creative.layers.flatMap(l => {
    if (!copies.has(l.id)) return [l];
    const w = wholeOf(l.id);
    if (!w) return [l, copies.get(l.id)!];
    // The whole group's copies come after its top member, in the group's own order.
    return top.get(w) === l.id ? [l, ...p.creative.layers.filter(x => w.layers.includes(x.id)).map(x => copies.get(x.id)!)] : [l];
  });
  const groups = [
    ...p.groups.map(x => (whole.includes(x) || !x.layers.some(l => copies.has(l)) ? x
      : { ...x, layers: x.layers.flatMap(l => (copies.has(l) ? [l, copies.get(l)!.id] : [l])) })),
    ...whole.map(x => ({ id: `group-${g++}`, name: w('{name} copy', { name: x.name }), layers: p.creative.layers.filter(l => x.layers.includes(l.id)).map(l => copies.get(l.id)!.id) })),
  ];
  return { project: { ...withLayers(p, layers), groups }, ids: made };
}

/** Swaps the block holding layer `id` (its group's layers, or the layer alone, a box with what is in it) with the block
 *  above or below. `inside` a group, its members are the blocks, and none leaves it. */
export function moveBlock(p: Project, id: string, to: 'up' | 'down', inside?: Group): Project {
  const blocks: Layer[][] = [];
  let open: Group | undefined; // the group of the block being filled
  for (const l of p.creative.layers) {
    const g = p.groups.find(x => x.layers.includes(l.id));
    if ((g && g === open && g !== inside) || l.inBox) blocks[blocks.length - 1].push(l); // what is in a box steps with it
    else blocks.push([l]);
    open = g;
  }
  const from = blocks.findIndex(b => b.some(l => l.id === id));
  const target = from + (to === 'up' ? 1 : -1);
  if (from < 0 || target < 0 || target >= blocks.length || (inside && !inside.layers.includes(blocks[target][0].id))) return p;
  [blocks[from], blocks[target]] = [blocks[target], blocks[from]];
  return withLayers(p, blocks.flat());
}

/**
 * Layers are bottom-to-top: `up` is towards the viewer. A grouped layer moves only inside its group;
 * any other layer steps over a whole group at once. A box steps with what is in it; what is in a box
 * moves only among the box's other contents (the spec: a content row reorders only within its run).
 */
export function reorder(p: Project, id: string, to: 'up' | 'down' | 'top' | 'bottom'): Project {
  const layers = p.creative.layers;
  const from = layers.findIndex(l => l.id === id);
  if (from < 0) return p;
  const group = p.groups.find(g => g.layers.includes(id));
  if (to === 'up' || to === 'down') {
    const box = layers[from].inBox, next = from + (to === 'up' ? 1 : -1);
    if (!box) return moveBlock(p, id, to, group);
    if (layers[next]?.inBox !== box) return p; // the card's edge
    return withLayers(p, layers.map((l, i) => (i === from ? layers[next] : i === next ? layers[from] : l)));
  }
  const members = layers.flatMap((l, i) => (!group || group.layers.includes(l.id) ? [i] : []));
  const target = to === 'top' ? members[members.length - 1] : members[0];
  if (target === from) return p;
  const rest = layers.filter(l => l.id !== id);
  return withLayers(p, [...rest.slice(0, target), layers[from], ...rest.slice(target)]);
}

/**
 * The layers of a creative, placed on another frame as they looked on its own: sizes, type, corners and borders scale
 * by the smaller ratio (a QR stays square), and each centre keeps its place. Without this, layers added before the
 * video stay at the size they had on the default frame.
 */
export function refit(c: Creative, to: { width: number; height: number }): Layer[] {
  const sx = to.width / c.frame.width, sy = to.height / c.frame.height, k = Math.min(sx, sy);
  if (sx === 1 && sy === 1) return c.layers;
  return c.layers.map(l => {
    const s = scaled(l, k);
    const x = Math.round((l.box.x + l.box.width / 2) * sx - s.box.width / 2), y = Math.round((l.box.y + l.box.height / 2) * sy - s.box.height / 2);
    return { ...s, box: placeScrim(l, c.frame, to) ?? { ...s.box, x, y } };
  });
}

/** A layer `k` times the size: its box (not where it is), type, corners and borders. */
function scaled(l: Layer, k: number): Layer {
  if (k === 1) return l;
  const px = (n: number) => Math.round(n * k), size = (n: number) => Math.max(1, Math.round(n * k));
  const text = (t: TextStyle): TextStyle => ({ ...t, size: size(t.size), ...(t.outlineWidth && { outlineWidth: size(t.outlineWidth) }) });
  const c = l.content;
  const content: Content = c.kind === 'text' || c.kind === 'marquee' ? { ...c, style: text(c.style) }
    : c.kind === 'card' ? { ...c, text: text(c.text), choice: { ...c.choice, radius: px(c.choice.radius) } }
      : c;
  const style = { ...l.style, ...(typeof l.style.radius === 'number' && { radius: px(l.style.radius) }), ...(l.style.borderWidth !== undefined && { borderWidth: px(l.style.borderWidth) }), ...(l.style.shadow && { shadow: size(l.style.shadow) }) };
  return { ...l, box: { ...l.box, width: Math.max(MIN_SIZE, px(l.box.width)), height: Math.max(MIN_SIZE, px(l.box.height)) }, style, content };
}

/** The creative is designed against this video: it takes its frame and duration, its layers are refitted to the
 *  frame, and no layer outlasts it. */
export function setReference(p: Project, r: ReferenceVideo): Project {
  const layers = refit(p.creative, r).map(l => {
    if (!('out' in l.timing) || l.timing.out <= r.duration) return l;
    // A layer that started after the new end keeps a last 0.1 s rather than an empty window.
    return { ...l, timing: { in: Math.max(0, Math.min(l.timing.in, r.duration - 0.1)), out: r.duration } };
  });
  return { ...p, reference: r, creative: syncBands({ ...p.creative, frame: { width: r.width, height: r.height }, duration: r.duration, layers }) };
}

export function addAsset(p: Project, path: string, bytes: Uint8Array): Project {
  return { ...p, assets: { ...p.assets, [path]: bytes } };
}

// Player-track events. An action that can refuse returns `{ error }` (a message for the designer) instead
// of a project, so no project that parseCreative would reject is ever committed.

const withEvents = (p: Project, events: PlayerEvent[]): Project => ({ ...p, creative: { ...p.creative, events } });
const EVENT_SECONDS = 3;

/** When an event's layers show: its span, for an extend the last `by` seconds, and for a member scan
 *  when it can be scanned: its QR code's time (a scan at its very end shows a little past it). */
export function eventWindow(p: Project, e: PlayerEvent): { in: number; out: number } {
  const { duration } = p.creative;
  if (e.type === 'scanned') {
    const t = p.creative.layers.find(l => l.id === e.qr)?.timing;
    const by = t && 'event' in t ? p.creative.events.find(x => x.id === t.event && x.type !== 'scanned') : undefined;
    return t && 'in' in t ? { in: t.in, out: t.out } : by ? eventWindow(p, by) : { in: 0, out: 0 };
  }
  return e.type === 'extend' ? { in: Math.max(0, tenth(duration - e.by)), out: duration } : { in: e.at, out: tenth(e.at + e.duration) };
}

/** Why `e` can't be in the project beside its other events (the one with its id is the one it replaces). */
export function eventProblem(p: Project, e: PlayerEvent): string | undefined {
  // Only what can play in the same ad counts: a landscape-only and a portrait-only event never meet, nor a screens-only and a web-only.
  const others = p.creative.events.filter(o => o.id !== e.id && meets(own(o), own(e)));
  if (e.type === 'extend') return others.some(o => o.type === 'extend') ? w('The ad already has an extend') : undefined;
  if (e.type === 'scanned') return undefined;
  // A shrink's video keeps easing back for its transition after `duration`; that tail counts as its span.
  const tail = (x: PlayerEvent) => (x.type === 'shrink' ? x.transition ?? 0 : 0);
  const end = e.at + e.duration;
  for (const o of others) {
    if (o.type === 'extend' || o.type === 'scanned') continue;
    if (o.type === e.type && e.at < o.at + o.duration + tail(o) && o.at < end + tail(e)) {
      return w('Overlaps {event} ({from}–{to} s)', { event: eventName(o), from: o.at.toFixed(1), to: (o.at + o.duration).toFixed(1) });
    }
  }
  return end > p.creative.duration + 1e-9 ? w('Ends after the video ({n} s)', { n: p.creative.duration }) : undefined;
}

/** A 3 s event at `at` (moved back to fit before the end); an extend adds 5 s. */
/** "Pause 2": what the editor calls an event. Its time changes as it moves; its name does not. */
export function eventName(e: PlayerEvent): string {
  if (e.type === 'scanned') return w('Member scan'); // an ad has one: it needs no number
  const m = new RegExp(`^${e.type}-(\\d+)$`).exec(e.id);
  const n = m ? m[1] : e.id;
  switch (e.type) {
    case 'shrink': return e.layout ? w('Squeezeback {n}', { n }) : w('Shrink {n}', { n }); // its bands: a squeezeback
    case 'pause': return w('Pause {n}', { n });
    case 'mute': return w('Mute {n}', { n });
    case 'extend': return w('Extend {n}', { n });
  }
}

/** Turns the member scan on or off for the QR layer `qr` (the QR panel's switch). On makes a scanned event owned
 *  by that code, unless another code has it; off deletes the event and its reply layers. */
export function setMemberScan(p: Project, qr: string, on: boolean): { project: Project; id: string } | { error: string } {
  const mine = p.creative.events.find(e => e.type === 'scanned' && e.qr === qr);
  if (!on) return { project: mine ? deleteEvent(p, mine.id) : p, id: mine?.id ?? '' };
  if (mine) return { project: p, id: mine.id };
  const id = `scanned-${nextNumber(p.creative.events)}`;
  const q = withEvents(p, [...p.creative.events, { id, type: 'scanned', duration: 5, qr }]);
  const clash = scanClash(q);
  return clash ? { error: clash } : { project: q, id };
}

/** The message a screen shows when a member scans the QR layer `qr`: a box with its words, to be typed over (`id`). */
export function addScanMessage(p: Project, qr: string): { project: Project; id: string } | { error: string } {
  const scan = setMemberScan(p, qr, true);
  if ('error' in scan) return scan;
  const { frame } = p.creative;
  const box = addLayer(scan.project, 'box', { // clear of the QR code
    width: Math.min(frame.width * 0.9, Math.max(frame.width, frame.height) * 0.6), height: Math.min(frame.width, frame.height) * 0.2,
  });
  const words = addLayer(box.project, 'text');
  const inside = putInBox(words.project, words.id, box.id);
  if ('error' in inside) return inside;
  const b = box.project.creative.layers.find(l => l.id === box.id)!.box;
  const pad = Math.round(b.height * 0.1);
  const width = b.width - 2 * pad, height = b.height - 2 * pad;
  const size = Math.floor(Math.min(width / 16, height / 2.4)); // two lines of 16 full-width characters
  const q = updateLayer(updateLayer(inside.project, box.id, l => ({ ...l, name: w('Scan message') })), words.id, l => (l.content.kind !== 'text' ? l : {
    ...l, box: { ...l.box, x: b.x + pad, y: b.y + pad, width, height },
    content: { ...l.content, text: `${w('Coupon sent ✓')}\n${w('Check your phone')}`, style: { ...l.content.style, size } },
  }));
  return { project: bindLayer(q, box.id, scan.id), id: words.id };
}

/** Where an event shows by its own mark (a member scan has none: it follows its QR code). */
const own = (e: PlayerEvent): Where => (e.type === 'scanned' ? {} : { orientation: e.orientation, placement: e.placement });

/** Why the ad's member scans can't all be: two that can play in the same ad (one per shape and placement). */
export function scanClash(p: Project): string | undefined {
  const c = p.creative;
  const scans = c.events.filter((e): e is Extract<PlayerEvent, { type: 'scanned' }> => e.type === 'scanned');
  const clash = scans.find((s, i) => scans.slice(0, i).some(o => meets(whereOf(c, o), whereOf(c, s))));
  const first = clash && scans.find(o => o !== clash && meets(whereOf(c, o), whereOf(c, clash)));
  return first && w('{name} already replies to member scans', { name: c.layers.find(l => l.id === first.qr)?.name ?? first.qr });
}

/** Marks `x` on one axis (`undefined`: both); what follows something is left as it is. The clash is re-checked. */
function mark(p: Project, id: string, key: 'orientation' | 'placement', v: Orientation | Placement | undefined): Project | { error: string } {
  const c = p.creative;
  const x = c.layers.find(l => l.id === id) ?? c.events.find(e => e.id === id);
  if (!x || follows(c, x) || ('type' in x && x.type === 'scanned')) return p;
  const set = <T extends object>(t: T): T => {
    const { [key]: _, ...rest } = t as Record<string, unknown>;
    return (v ? { ...rest, [key]: v } : rest) as T;
  };
  const q = 'type' in x ? updateEvent(p, id, e => (e.type === 'scanned' ? e : set(e))) : updateLayer(p, id, set);
  if ('error' in q) return q;
  const clash = scanClash(q);
  return clash ? { error: clash } : q;
}

/**
 * Marks a layer or event for one shape (`undefined`: both). What follows something (a bound layer, a band's
 * content, a member scan) is left as it is: it takes its shape from what it follows.
 */
export const setOrientation = (p: Project, id: string, o: Orientation | undefined) => mark(p, id, 'orientation', o);

/** Marks a layer or event for screens or the web only (`undefined`: both); the twin of setOrientation. */
export const setPlacement = (p: Project, id: string, pl: Placement | undefined) => mark(p, id, 'placement', pl);

/** A member scan is turned on from its QR code (setMemberScan), never added at a time. */
export function addEvent(p: Project, type: Exclude<PlayerEvent['type'], 'scanned'>, at: number, orientation?: Orientation): { project: Project; id: string } | { error: string } {
  const { events, duration: length } = p.creative;
  const id = `${type}-${nextNumber(events)}`;
  const fallback = 'showAnyway';
  const duration = Math.min(EVENT_SECONDS, length);
  // Floored, not rounded: a video's length is rarely a round number, and the event must end inside it.
  const span = { at: Math.max(0, Math.min(tenth(at), Math.floor((length - duration) * 10) / 10)), duration };
  const shape = orientation && { orientation };
  const e: PlayerEvent = type === 'extend' ? { id, type, by: 5, fallback, ...shape }
    : type === 'shrink' ? { id, type, ...span, scale: 0.6, corner: 'top-left', fallback, ...shape }
    : { id, type, ...span, fallback, ...shape };
  const error = eventProblem(p, e);
  return error ? { error } : { project: withEvents(p, [...events, e]), id };
}

/** Where a shrink puts the video in a frame of `size`, as the runtime asks the player to (player-track.ts). */
export function shrunk(size: { width: number; height: number }, scale: number, corner: Corner): { x: number; y: number; width: number; height: number } {
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  return { x: corner.endsWith('right') ? size.width - width : 0, y: corner.startsWith('bottom') ? size.height - height : 0, width, height };
}

/** A band's name: the piece, which side of the video the horizontal one lies on, and its number. */
const bandName = (piece: BandPiece, corner: Corner, n: string): string =>
  piece === 'vertical' ? w('Side band {n}', { n }) : piece === 'corner' ? w('Corner band {n}', { n }) : corner.startsWith('bottom') ? w('Top band {n}', { n }) : w('Bottom band {n}', { n });

/** One placeholder colour for every piece: the panels are coloured as one (the properties set them together). */
const BAND_FILL = '#334155';

/** A new band layer bound to the shrink; its box is set by syncBands. */
function addBand(p: Project, shrink: Extract<PlayerEvent, { type: 'shrink' }>, piece: BandPiece): { project: Project; id: string } {
  const l = addLayer(p, 'box');
  const n = /-(\d+)$/.exec(l.id)![1];
  const project = updateLayer(l.project, l.id, x => ({
    ...x, name: bandName(piece, shrink.corner, n), band: piece, timing: { event: shrink.id }, enter: 'none', exit: 'none', style: { fill: BAND_FILL },
  }));
  return { project, id: l.id };
}

const synced = (p: Project): Project => ({ ...p, creative: syncBands(p.creative) });
const dropBand = ({ band: _, inBand: __, inBox: ___, throughL: ____, ...l }: Layer): Layer => l;
/** A layer that now follows an event or a band: it takes its shape and placement, so carries none of its own. */
const following = ({ orientation: _, placement: __, ...l }: Layer): Layer => l;
/** A layer let go of what it followed: out of its band, and still for the shape and placement it showed in. */
/** Out of its box (if any), where it is drawn: a turned box's turn stays on it. */
const unboxed = (p: Project, l: Layer): Layer => drawnIn(l, l.inBox ? p.creative.layers.find(b => b.id === l.inBox) : undefined, undefined);

function freed(p: Project, l: Layer): Layer {
  const { orientation, placement } = whereOf(p.creative, l);
  return { ...dropBand(unboxed(p, l)), ...(orientation && { orientation }), ...(placement && { placement }) };
}

/** Whether the layer is, or holds, the QR code that starts this member scan: shown on it, the code would never
 *  show to be scanned. */
export const startsScan = (c: Creative, l: Layer, eventId: string): boolean => {
  const e = c.events.find(x => x.id === eventId);
  return e?.type === 'scanned' && c.layers.some(x => x.id === e.qr && (x.id === l.id || x.inBox === l.id));
};

/**
 * Shows a layer in a band: bound to the band's shrink, its box fitted inside the band's (synced) box, which is
 * where it shows once the video has shrunk. Not for a marquee or a band, nor into what is not a band.
 */
/** The boxes `l` may go in: a box layer that is not a band, in a band or in a box. None for what a box can't hold. */
export const boxesFor = (c: Creative, l: Layer): Layer[] =>
  (BOX_KINDS as readonly string[]).includes(l.content.kind) && !l.band && !l.inBand
    ? c.layers.filter(b => b.id !== l.id && b.content.kind === 'box' && !b.band && !b.inBand && !b.inBox
      && !('event' in b.timing && startsScan(c, l, b.timing.event))) : [];

/**
 * Puts a layer in a box: it takes the box's timing and where it shows (withLayers). A text or image gives up its
 * click: to the box when the box has none, else it is dropped and returned as `dropped` to say so. It stays where
 * it is, but from wholly outside the box, where the box would hide it, it goes to the box's middle.
 */
export function putInBox(p: Project, layerId: string, boxId: string): { project: Project; dropped?: string } | { error: string } {
  const l = p.creative.layers.find(x => x.id === layerId);
  const b = l && boxesFor(p.creative, l).find(x => x.id === boxId);
  if (!l || !b) return { error: w('Only text, an image, a QR code or a shape can go in a box.') };
  const keepsClick = l.content.kind === 'qr';
  const moved = !keepsClick && l.click && !b.click;
  const dropped = !keepsClick && l.click && b.click ? l.click.url : undefined;
  const layers = p.creative.layers.map(x => {
    if (x.id === layerId) {
      const inside = following(dropBand(drawnIn(x, x.inBox ? p.creative.layers.find(y => y.id === x.inBox) : undefined, b))), { click: _, ...rest } = inside, i = inside.box, o = b.box;
      // ponytail: compared unturned, so a turned layer just past an edge may count as touching (or not).
      const outside = i.x >= o.x + o.width || i.x + i.width <= o.x || i.y >= o.y + o.height || i.y + i.height <= o.y;
      const box = outside ? { ...i, x: Math.round(o.x + (o.width - i.width) / 2), y: Math.round(o.y + (o.height - i.height) / 2) } : i;
      return { ...(keepsClick ? inside : rest), box, inBox: boxId };
    }
    return x.id === boxId && moved ? { ...x, click: l.click } : x;
  });
  return { project: silenced(p, withLayers(p, layers)), ...(dropped && { dropped }) };
}

/** What to say of a link `putInBox` dropped. */
export const droppedLink = (p: Project, url: string, boxId: string): string =>
  w('Its link ({url}) was dropped: {box} already opens a page.', { url, box: p.creative.layers.find(x => x.id === boxId)!.name });

/** Shows a text, image, QR code or box only through a shrink's L: bound to it, fixed on the frame, under all but the bands. */
export function seeThroughL(p: Project, layerId: string, shrinkId: string): Project | { error: string } {
  const l = p.creative.layers.find(x => x.id === layerId);
  const e = p.creative.events.find(x => x.id === shrinkId);
  if (!l || e?.type !== 'shrink' || l.band || !L_KINDS.includes(l.content.kind)) {
    return { error: w('Only text, an image, a QR code, a shape or a box can be seen through the L.') };
  }
  return synced(updateLayer(p, layerId, x => ({ ...following(dropBand(x)), timing: { event: shrinkId }, throughL: true })));
}

export function placeInBand(p: Project, layerId: string, bandId: string): Project {
  const l = p.creative.layers.find(x => x.id === layerId);
  const b = p.creative.layers.find(x => x.id === bandId);
  if (!l || !b?.band || l.band || l.content.kind === 'marquee' || !('event' in b.timing) || !hasPlace(p.creative, b)) return p;
  const box = fitInBand(l.box, b.box);
  return synced(updateLayer(p, layerId, x => ({ ...following(x), box, inBand: bandId, timing: { event: (b.timing as { event: string }).event } })));
}

/**
 * A squeezeback: a shrink at `at` that moves the video into a corner, and three boxes bound to it that
 * fill the L it leaves. The bands are placed by their shrink (syncBands) and kept in step with it.
 */
export function addSqueezeback(p: Project, at: number): { project: Project; id: string; layers: string[] } | { error: string } {
  const made = addEvent(p, 'shrink', at, 'landscape'); // a squeezeback doesn't work in a portrait player (the spec)
  if ('error' in made) return made;
  const e = made.project.creative.events.find(x => x.id === made.id) as Extract<PlayerEvent, { type: 'shrink' }>;
  const shrink = { ...e, transition: 1, layout: 'corner' as const, fallback: 'skip' as const };
  const error = eventProblem(made.project, shrink); // with its transition, the tail may reach a later shrink
  if (error) return { error };
  let q = withEvents(made.project, made.project.creative.events.map(x => (x === e ? shrink : x)));
  const ids: string[] = [];
  for (const piece of ['vertical', 'horizontal', 'corner'] as const) {
    const b = addBand(q, shrink, piece);
    q = b.project;
    ids.push(b.id);
  }
  return { project: synced(q), id: shrink.id, layers: ids };
}

/** Changes how a shrink's bands tile the L. The corner band stays under every layout (with no size outside 'corner'); one is added only when the shrink has none. */
export function setLayout(p: Project, shrinkId: string, layout: BandLayout): Project {
  const s = p.creative.events.find(x => x.id === shrinkId);
  if (s?.type !== 'shrink') return p;
  const { layout: _, ...rest } = s;
  const shrink = layout === 'vertical' ? rest : { ...rest, layout };
  let q = withEvents(p, p.creative.events.map(x => (x === s ? shrink : x)));
  // The corner band stays a corner band under every layout (without size outside 'corner'), so switching
  // back and forth leaves nothing behind; one is added only when the shrink has none.
  if (layout === 'corner' && !bandsOf(q.creative, shrinkId).some(l => l.band === 'corner')) q = addBand(q, shrink, 'corner').project;
  return synced(q);
}

export function updateEvent(p: Project, id: string, f: (e: PlayerEvent) => PlayerEvent): Project | { error: string } {
  const old = p.creative.events.find(e => e.id === id);
  if (!old) return p;
  const e = f(old);
  const error = eventProblem(p, e);
  return error ? { error } : synced(withEvents(p, p.creative.events.map(o => (o === old ? e : o))));
}

/** Layers bound to the event keep showing when it did: a layer never names a missing event. A scanned event's
 *  layers go with it: shown on every play they would tell every viewer a coupon was sent. */
export function deleteEvent(p: Project, id: string): Project {
  const e = p.creative.events.find(x => x.id === id);
  if (!e) return p;
  // A scan's replies and a squeezeback's bands go with it; other layers stay where it showed them.
  // The event first: deleteLayers would otherwise come back here.
  const bound = (l: Layer) => 'event' in l.timing && l.timing.event === id;
  const gone = p.creative.layers.filter(l => bound(l) && (e.type === 'scanned' || l.band)).map(l => l.id);
  // What is in a box stays in it: withLayers gives it the box's new timing.
  const layers = p.creative.layers.map(l => (bound(l) && !l.inBox && !gone.includes(l.id) ? { ...freed(p, l), timing: eventWindow(p, e) } : l));
  const q = synced(withLayers({ ...p, creative: { ...p.creative, events: p.creative.events.filter(x => x !== e) } }, layers));
  return gone.length ? deleteLayers(q, gone) : q;
}

/** Tenths of a second, inside the video, at least 0.1 s long. */
export function setTiming(p: Project, layerId: string, t: { in: number; out: number }): Project {
  const { duration } = p.creative;
  const id = p.creative.layers.find(l => l.id === layerId)?.inBox ?? layerId; // a card's timing is its box's
  // Floored: in a 29.97 s video the last start is 29.8, so that out (29.9) is still inside it.
  const start = Math.max(0, Math.min(tenth(t.in), Math.floor((duration - 0.1) * 10 + 1e-6) / 10));
  const out = Math.max(tenth(start + 0.1), Math.min(tenth(t.out), duration));
  return synced(updateLayer(p, id, l => ({ ...freed(p, l), timing: { in: start, out } })));
}

/** Binds a layer to an event, or (null) puts a bound layer back on the timeline where its event is. */
export function bindLayer(p: Project, id: string, eventId: string | null): Project {
  const event = (x: string) => p.creative.events.find(e => e.id === x);
  return silenced(p, synced(updateLayer(p, id, l => {
    if (l.inBox !== undefined && eventId === null) { // out of its box, on the timeline where the card showed
      const e = 'event' in l.timing ? event(l.timing.event) : undefined;
      return { ...freed(p, l), ...(e && { timing: eventWindow(p, e) }) };
    }
    if (eventId !== null) return l.content.kind === 'marquee' || !event(eventId) || startsScan(p.creative, l, eventId) ? l : { ...following(dropBand(unboxed(p, l))), timing: { event: eventId } };
    const e = 'event' in l.timing ? event(l.timing.event) : undefined;
    return e ? { ...freed(p, l), timing: eventWindow(p, e) } : l;
  })));
}

// Tags. A tag exists only once its first snapshot worked, and every edit is checked with parseTag, so the
// saved file always reopens.

export function addTag(p: Project, s: Snapshot): { project: Project; id: string } {
  const n = nextNumber(p.tags);
  const tag: Tag = { id: `tag-${n}`, name: `Tag ${n}`, snapshot: s, extraImpressions: [] };
  return { project: { ...p, tags: [...p.tags, tag] }, id: tag.id };
}

export function updateTag(p: Project, id: string, f: (t: Tag) => Tag): Project | { error: string } {
  const old = p.tags.find(t => t.id === id);
  if (!old) return p;
  const tag = f(old);
  try {
    parseTag(tag, 'tag');
  } catch (e) {
    if (!(e instanceof TagError)) throw e;
    return { error: e.message.slice(e.message.indexOf(': ') + 2) };
  }
  // The export's own rule, stricter than parseTag's prefix test (kept lenient so older files still open).
  if (tag.clickThrough !== undefined && !isHttpUrl(tag.clickThrough)) return { error: 'Click-through: must be an http(s) URL' };
  const bad = tag.extraImpressions.findIndex(u => !isHttpUrl(u));
  if (bad >= 0) return { error: `Extra impression ${bad + 1}: must be an http(s) URL` };
  // The id is the exported file name.
  if (p.tags.some(t => t !== old && t.id === tag.id)) return { error: `Another tag already uses the file name vast/${tag.id}.xml` };
  return { ...p, tags: p.tags.map(t => (t === old ? tag : t)) };
}

export function deleteTag(p: Project, id: string): Project {
  return { ...p, tags: p.tags.filter(t => t.id !== id) };
}

/** '' (not chosen yet) or a URL the export accepts. */
export function setBaseUrl(p: Project, url: string): Project | { error: string } {
  const error = url ? baseUrlProblem(url) : undefined;
  return error ? { error } : { ...p, baseUrl: url };
}

/** answerLinkProblem's reasons, said in the host's words. */
const ANSWER_PROBLEMS = (): Record<string, string> => ({
  'must be an http(s) URL': w('Answer link: must be an http(s) URL'),
  'must be https (http only for localhost)': w('Answer link: must be https (http only for localhost)'),
  'must contain {choice}': w('Answer link: must contain {choice}'),
});
/** The ad's own settings; '' or {} removes one. */
export function setAd(p: Project, change: Partial<Record<'clickThrough' | 'answers' | 'qr' | 'click', string>> & { variables?: Record<string, string> }): Project | { error: string } {
  if (change.clickThrough && !isHttpUrl(change.clickThrough)) return { error: w('Click-through: must be an http(s) URL') };
  const why = change.answers ? answerLinkProblem(change.answers) : undefined;
  if (why) return { error: ANSWER_PROBLEMS()[why] ?? `Answer link: ${why}` };
  const qrWhy = change.qr ? urlProblem(change.qr) : undefined;
  if (qrWhy) return { error: w('QR URL: {why}', { why: qrWhy }) };
  const clickWhy = change.click ? urlProblem(change.click) : undefined;
  if (clickWhy) return { error: w('Click URL: {why}', { why: clickWhy }) };
  const bad = Object.keys(change.variables ?? {}).find(k => !NAME.test(k));
  if (bad !== undefined) return { error: w('Text variables: "{name}" is not a variable name', { name: bad }) };
  const out: Project = { ...p };
  for (const k of ['clickThrough', 'answers', 'qr', 'click'] as const) {
    if (change[k] === undefined) continue;
    if (change[k]) out[k] = change[k]; else delete out[k];
  }
  if (change.variables) { if (Object.keys(change.variables).length) out.variables = change.variables; else delete out.variables; }
  return out;
}
