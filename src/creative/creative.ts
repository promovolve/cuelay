// The creative format: what overlay.html carries, the editor saves and the export writes.
import { isHttpUrl } from '../protocol/messages';
import { meets, type Where } from './orientation';

export type Seconds = number;
/** Per axis: start = left/top, end = right/bottom, both = stretch, center, scale with the frame. */
export type Pin = 'start' | 'end' | 'both' | 'center' | 'scale';
/** Design-frame px. */
export type Box = { x: number; y: number; width: number; height: number; h: Pin; v: Pin };
export type Preset = 'none' | 'fade' | 'slide' | 'pop' | 'rise' | 'stamp';
export const PRESETS: readonly Preset[] = ['none', 'fade', 'slide', 'pop', 'rise', 'stamp'];
/** Where a slide or rise is when hidden: design px from where the layer rests. */
export type Offset = { x: number; y: number };
export const FROM: Offset = { x: 0, y: 20 }; // absent: up from just below
export const TO: Offset = { x: 0, y: -20 };
export const travels = (p: Preset) => p === 'slide' || p === 'rise';

type Rect = { x: number; y: number; width: number; height: number };
/** The outer bounds of the box turned `rotate` degrees about its centre: what is drawn. */
const drawn = (b: Rect, rotate = 0): Rect => {
  if (!rotate) return b;
  const a = (rotate * Math.PI) / 180, w = Math.abs(b.width * Math.cos(a)) + Math.abs(b.height * Math.sin(a)), h = Math.abs(b.width * Math.sin(a)) + Math.abs(b.height * Math.cos(a));
  return { x: b.x + (b.width - w) / 2, y: b.y + (b.height - h) / 2, width: w, height: h };
};

/** Whether the box (turned `rotate` about its centre), moved by `d`, is wholly outside the frame. */
export const offFrame = (box: Rect, d: Offset, f: { width: number; height: number }, rotate = 0): boolean => {
  const b = drawn(box, rotate);
  return b.x + d.x >= f.width || b.x + b.width + d.x <= 0 || b.y + d.y >= f.height || b.y + b.height + d.y <= 0;
};

/** `d`, or, when it puts the box's center off the frame, `d` stretched until no edge of the box (as drawn) shows. */
export function clearFrame(box: Rect, d: Offset, f: { width: number; height: number }, rotate = 0): Offset {
  const b = drawn(box, rotate);
  const cx = b.x + b.width / 2 + d.x, cy = b.y + b.height / 2 + d.y;
  if ((cx >= 0 && cx <= f.width && cy >= 0 && cy <= f.height) || offFrame(b, d, f)) return d;
  const need = (v: number, at: number, size: number, frame: number) => (v > 0 ? (frame - at) / v : v < 0 ? -(at + size) / v : Infinity);
  const t = Math.min(need(d.x, b.x, b.width, f.width), need(d.y, b.y, b.height, f.height));
  const out = (v: number) => v && Math.sign(v) * Math.ceil(Math.abs(v * t) - 1e-6);
  return { x: out(d.x), y: out(d.y) };
}
/** outlineWidth: design px round every letter; absent or 0 = none. */
export type TextStyle = { family: string; size: number; weight: number; color: string; align: 'left' | 'center' | 'right'; lineHeight: number; outlineWidth?: number; outlineColor?: string };
/** radius: design px, or 'pill' (round ends, whatever the size). shadow: how soft, in design px; absent or 0 = none. */
export type BoxStyle = { fill?: string; radius?: number | 'pill'; borderWidth?: number; borderColor?: string; opacity?: number; shadow?: number; shadowColor?: string };
export type Content =
  | { kind: 'box' }
  /** Drawn to fill the box, from left to right: its outline (a line's own line) is the style's border. */
  | { kind: 'shape'; shape: (typeof SHAPES)[number]; dashed?: true }
  | { kind: 'text'; text: string; style: TextStyle }
  | { kind: 'image'; src: string; fit: 'contain' | 'cover' | 'fill' }
  /** Draws, at play time, the URL a click on the layer opens: its own click URL, else the ad's click-through. */
  | { kind: 'qr'; color: string; background: string }
  /** A band: the text crosses it once, right to left, from the layer's in to its out. */
  | { kind: 'marquee'; text: string; style: TextStyle }
  /** `skip` is the skip button's label; absent means the card has no skip. */
  /** `thanks`: what the card turns to after a choice (not a skip), for a moment, before it goes. */
  | { kind: 'card'; question: string; choices: string[]; skip?: string; thanks?: string; text: TextStyle; choice: { fill: string; color: string; radius: number } };
/** On the timeline, or bound to a Player-track event. */
export type Timing = { in: Seconds; out: Seconds } | { event: string };
/** `click` present, or a QR layer = clickable; no `url` = the VAST click-through. */
export type Layer = {
  id: string; name: string; box: Box; timing: Timing; enter: Preset; exit: Preset;
  /** How long its enter and its exit take, 0.1–3 s; absent = 0.3 s. */
  transition?: Seconds;
  /** A slide's or rise's way in and way out; absent = FROM and TO. */
  from?: Offset; to?: Offset;
  style: BoxStyle; content: Content; click?: { url?: string };
  /** One piece of the L the shrunk video leaves; only on a layer bound to a shrink. Absent = a free layer. */
  band?: BandPiece;
  /** Turned this many degrees (−180..180, clockwise) about its centre; absent = 0. Never on a band: it fills its L. */
  rotate?: number;
  /** Shown in this band: revealed and clipped with it. The box is in the frame, where it shows once the video has shrunk. */
  inBand?: string;
  /** In this box: shown, moved and clipped with it, with its timing. The box is in the frame, like any layer's. */
  inBox?: string;
  /** Seen only through the L of the shrink it is bound to: fixed on the frame, cut to the L as the video shrinks. */
  throughL?: true;
  /** Only for players of this shape; absent = both. Not on a layer that follows an event or a band (orientation.ts). */
  orientation?: Orientation;
  /** Only for screens or only for the web; absent = both. Follows like orientation. */
  placement?: Placement;
};
/** Where an ad plays: a screen can't open links, the web can (orientation.ts). */
export type Placement = 'screen' | 'web';
/** A player taller than wide is portrait, any other landscape (orientation.ts). */
export type Orientation = 'landscape' | 'portrait';
export type BandPiece = 'vertical' | 'horizontal' | 'corner';
/** Which piece owns the corner square: `vertical` (full height), `horizontal` (full width), `corner` (its own piece). */
export type BandLayout = BandPiece;
export type Fallback = 'showAnyway' | 'skip';
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type PlayerEvent =
  /** `transition`: seconds the video takes to shrink, and again to grow back (0–2); absent jumps. */
  | { id: string; type: 'shrink'; at: Seconds; duration: Seconds; scale: number; corner: Corner; transition?: Seconds; layout?: BandLayout; fallback: Fallback; orientation?: Orientation; placement?: Placement }
  | { id: string; type: 'pause' | 'mute'; at: Seconds; duration: Seconds; fallback: Fallback; orientation?: Orientation; placement?: Placement }
  | { id: string; type: 'extend'; by: Seconds; fallback: Fallback; orientation?: Orientation; placement?: Placement }
  /** A scan of this ad reached the player (a store screen's host feeds it): its layers show for `duration`, from
   *  the latest scan. No player asks for anything; in IMA or SIMID nothing feeds it, so they never show.
   *  `qr`: the QR layer the member scans. One per ad: a scan does not say which code it came from. */
  | { id: string; type: 'scanned'; duration: Seconds; qr: string };
/** `duration` is the reference video's length; layers are bottom-to-top. */
export type Creative = {
  version: 1; frame: { width: number; height: number }; duration: Seconds;
  fonts: { family: string; src: string; weights?: [number, number] }[]; layers: Layer[]; events: PlayerEvent[];
};

export class CreativeError extends Error {}

type Obj = Record<string, unknown>;
const fail = (path: string, problem: string): never => { throw new CreativeError(`${path}: ${problem}`); };
const obj = (v: unknown, p: string): Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : fail(p, 'must be an object');
const arr = (v: unknown, p: string): unknown[] => (Array.isArray(v) ? v : fail(p, 'must be an array'));
const str = (v: unknown, p: string): string => (typeof v === 'string' ? v : fail(p, 'must be a string'));
/**
 * A CSS colour (or gradient): it becomes `background` / `color`, so nothing in it may load a resource. A backslash
 * is refused because CSS reads `u\72l(` as `url(`.
 */
const colour = (v: unknown, p: string): string =>
  /\\|url\s*\(|image(-set)?\s*\(|element\s*\(|cross-fade\s*\(/i.test(str(v, p)) ? fail(p, 'must be a colour, not an image or a URL') : (v as string);
const num = (v: unknown, p: string, min?: 'pos' | 'nonneg'): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(p, 'must be a finite number');
  if (min === 'pos' && v <= 0) fail(p, 'must be > 0');
  if (min === 'nonneg' && v < 0) fail(p, 'must be >= 0');
  return v;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], p: string): T =>
  allowed.includes(v as T) ? (v as T) : fail(p, `must be one of ${allowed.join(', ')}`);
const optional = (o: Obj, k: string, check: (v: unknown, p: string) => unknown, p: string) => {
  if (o[k] !== undefined) check(o[k], `${p}.${k}`);
};

const PINS: readonly Pin[] = ['start', 'end', 'both', 'center', 'scale'];
const KINDS = ['box', 'shape', 'text', 'image', 'card', 'marquee', 'qr'] as const;
export const SHAPES = ['line', 'arrow', 'oval', 'star', 'bubble'] as const;
/** What a box can hold. */
export const BOX_KINDS = ['text', 'image', 'qr', 'shape'] as const;
/** What can be seen through a squeezeback's L. */
export const L_KINDS: readonly unknown[] = [...BOX_KINDS, 'box'];
const EVENT_TYPES = ['shrink', 'pause', 'mute', 'extend', 'scanned'] as const;
const CORNERS: readonly Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const FALLBACKS: readonly Fallback[] = ['showAnyway', 'skip'];
const BANDS: readonly BandPiece[] = ['vertical', 'horizontal', 'corner'];
const ORIENTATIONS: readonly Orientation[] = ['landscape', 'portrait'];
const PLACEMENTS: readonly Placement[] = ['screen', 'web'];

function textStyle(v: unknown, p: string): void {
  const s = obj(v, p);
  str(s.family, `${p}.family`);
  num(s.size, `${p}.size`, 'pos');
  num(s.weight, `${p}.weight`, 'pos');
  colour(s.color, `${p}.color`);
  oneOf(s.align, ['left', 'center', 'right'], `${p}.align`);
  num(s.lineHeight, `${p}.lineHeight`, 'pos');
  optional(s, 'outlineWidth', (x, q) => num(x, q, 'nonneg'), p);
  optional(s, 'outlineColor', colour, p);
}

function content(v: unknown, p: string): Obj {
  const c = obj(v, p);
  switch (oneOf(c.kind, KINDS, `${p}.kind`)) {
    case 'text':
    case 'marquee':
      str(c.text, `${p}.text`);
      textStyle(c.style, `${p}.style`);
      break;
    case 'image':
      if (!str(c.src, `${p}.src`)) fail(`${p}.src`, 'must not be empty');
      oneOf(c.fit, ['contain', 'cover', 'fill'], `${p}.fit`);
      break;
    case 'shape':
      oneOf(c.shape, SHAPES, `${p}.shape`);
      if (c.dashed !== undefined && c.dashed !== true) fail(`${p}.dashed`, 'must be true');
      break;
    case 'qr':
      colour(c.color, `${p}.color`);
      colour(c.background, `${p}.background`);
      break;
    case 'card': {
      str(c.question, `${p}.question`);
      const choices = arr(c.choices, `${p}.choices`);
      if (choices.length < 2 || choices.length > 6) fail(`${p}.choices`, 'must have 2-6 choices');
      choices.forEach((x, i) => { if (!str(x, `${p}.choices[${i}]`)) fail(`${p}.choices[${i}]`, 'must not be empty'); });
      optional(c, 'skip', str, p);
      optional(c, 'thanks', (v, q) => { if (!str(v, q)) fail(q, 'must not be empty'); }, p);
      textStyle(c.text, `${p}.text`);
      const ch = obj(c.choice, `${p}.choice`);
      colour(ch.fill, `${p}.choice.fill`);
      colour(ch.color, `${p}.choice.color`);
      num(ch.radius, `${p}.choice.radius`, 'nonneg');
      break;
    }
  }
  return c;
}

/** `shrinks` maps every event id to its layout when it is a shrink (`'vertical'` if absent), else undefined. */
function layer(v: unknown, p: string, shrinks: Map<string, BandLayout | undefined>): Obj {
  const l = obj(v, p);
  str(l.id, `${p}.id`);
  str(l.name, `${p}.name`);
  const b = obj(l.box, `${p}.box`);
  num(b.x, `${p}.box.x`);
  num(b.y, `${p}.box.y`);
  num(b.width, `${p}.box.width`, 'pos');
  num(b.height, `${p}.box.height`, 'pos');
  oneOf(b.h, PINS, `${p}.box.h`);
  oneOf(b.v, PINS, `${p}.box.v`);
  const t = obj(l.timing, `${p}.timing`);
  if ('event' in t) {
    if (!shrinks.has(str(t.event, `${p}.timing.event`))) fail(`${p}.timing.event`, `no event "${t.event}"`);
  } else {
    const start = num(t.in, `${p}.timing.in`, 'nonneg');
    if (num(t.out, `${p}.timing.out`) <= start) fail(`${p}.timing`, 'out must be > in');
  }
  if (l.band !== undefined) {
    oneOf(l.band, BANDS, `${p}.band`);
    // A corner band under another layout is fine: it has no size until the layout gives it the corner.
    if (!('event' in t && shrinks.get(t.event as string))) fail(`${p}.band`, 'must be bound to a shrink');
  }
  if (l.throughL !== undefined) {
    const q = `${p}.throughL`, kind = (l.content as { kind?: unknown }).kind;
    if (l.throughL !== true) fail(q, 'must be true');
    if (!('event' in t && shrinks.get(t.event as string))) fail(q, 'must be bound to a shrink');
    if (l.band !== undefined || l.inBand !== undefined || l.inBox !== undefined) fail(q, 'not for a band or what is in a band or a box');
    if (!L_KINDS.includes(kind)) fail(q, 'only text, an image, a QR code, a shape or a box');
  }
  if (l.orientation !== undefined) {
    oneOf(l.orientation, ORIENTATIONS, `${p}.orientation`);
    if (l.inBand !== undefined) fail(`${p}.orientation`, 'follows its band');
    if (l.inBox !== undefined) fail(`${p}.orientation`, 'follows its box');
    if ('event' in t) fail(`${p}.orientation`, 'follows its event');
  }
  if (l.placement !== undefined) {
    oneOf(l.placement, PLACEMENTS, `${p}.placement`);
    if (l.inBand !== undefined) fail(`${p}.placement`, 'follows its band');
    if (l.inBox !== undefined) fail(`${p}.placement`, 'follows its box');
    if ('event' in t) fail(`${p}.placement`, 'follows its event');
  }
  oneOf(l.enter, PRESETS, `${p}.enter`);
  oneOf(l.exit, PRESETS, `${p}.exit`);
  for (const k of ['from', 'to'] as const) optional(l, k, (x, q) => { const o = obj(x, q); num(o.x, `${q}.x`); num(o.y, `${q}.y`); }, p);
  optional(l, 'transition', (x, q) => { if (num(x, q) < 0.1 || (x as number) > 3) fail(q, 'must be 0.1-3'); }, p);
  optional(l, 'rotate', (x, q) => {
    if (Math.abs(num(x, q)) > 180) fail(q, 'must be -180 to 180');
    if (l.band !== undefined) fail(q, 'a band is not turned: it fills its L');
  }, p);
  const s = obj(l.style, `${p}.style`);
  optional(s, 'fill', colour, `${p}.style`);
  optional(s, 'radius', (x, q) => (x === 'pill' ? x : num(x, q, 'nonneg')), `${p}.style`);
  optional(s, 'borderWidth', (x, q) => num(x, q, 'nonneg'), `${p}.style`);
  optional(s, 'borderColor', colour, `${p}.style`);
  optional(s, 'opacity', (x, q) => { if (num(x, q) < 0 || (x as number) > 1) fail(q, 'must be 0-1'); }, `${p}.style`);
  optional(s, 'shadow', (x, q) => num(x, q, 'nonneg'), `${p}.style`);
  optional(s, 'shadowColor', colour, `${p}.style`);
  const c = content(l.content, `${p}.content`);
  if (c.kind === 'marquee' && 'event' in t) fail(`${p}.timing`, 'a marquee needs in/out timing');
  if (l.click !== undefined) {
    const k = obj(l.click, `${p}.click`);
    if (c.kind === 'card') fail(`${p}.click`, 'a card cannot be clickable');
    if (k.url !== undefined && !isHttpUrl(k.url)) fail(`${p}.click.url`, 'must be an http(s) URL');
  }
  return l;
}

type Span = { type: string; at: number; end: number; where: Where };

/** Validates one event; returns its id, type, shape and (except extend and scanned) its [at, end) span. */
function event(v: unknown, p: string): { id: string; type: string; layout?: BandLayout; where: Where; span?: Span } {
  const e = obj(v, p);
  const id = str(e.id, `${p}.id`);
  const type = oneOf(e.type, EVENT_TYPES, `${p}.type`);
  if (type === 'scanned') {
    num(e.duration, `${p}.duration`, 'pos');
    str(e.qr, `${p}.qr`);
    if (e.orientation !== undefined) fail(`${p}.orientation`, 'follows its QR code');
    if (e.placement !== undefined) fail(`${p}.placement`, 'follows its QR code');
    return { id, type, where: {} };
  }
  const orientation = e.orientation === undefined ? undefined : oneOf(e.orientation, ORIENTATIONS, `${p}.orientation`);
  const placement = e.placement === undefined ? undefined : oneOf(e.placement, PLACEMENTS, `${p}.placement`);
  const where = { orientation, placement };
  oneOf(e.fallback, FALLBACKS, `${p}.fallback`);
  if (type === 'extend') {
    num(e.by, `${p}.by`, 'pos');
    return { id, type, where };
  }
  const at = num(e.at, `${p}.at`, 'nonneg');
  const end = at + num(e.duration, `${p}.duration`, 'pos');
  if (type === 'shrink') {
    const scale = num(e.scale, `${p}.scale`);
    if (scale <= 0 || scale >= 1) fail(`${p}.scale`, 'must be between 0 and 1 (exclusive)');
    oneOf(e.corner, CORNERS, `${p}.corner`);
    optional(e, 'transition', (v, q) => { if (num(v, q, 'nonneg') > 2) fail(q, 'must be at most 2'); }, p);
    optional(e, 'layout', (v, q) => oneOf(v, BANDS, q), p);
  }
  return { id, type, layout: e.layout as BandLayout | undefined, where, span: { type, at, end, where } };
}

/** Validates a creative; throws CreativeError naming the first bad field. */
export function parseCreative(v: unknown): Creative {
  const c = obj(v, 'creative');
  if (c.version !== 1) fail('version', 'must be 1');
  const f = obj(c.frame, 'frame');
  num(f.width, 'frame.width', 'pos');
  num(f.height, 'frame.height', 'pos');
  num(c.duration, 'duration', 'pos');
  arr(c.fonts, 'fonts').forEach((x, i) => {
    const font = obj(x, `fonts[${i}]`);
    str(font.family, `fonts[${i}].family`);
    str(font.src, `fonts[${i}].src`);
    const w = font.weights;
    // Numbers only (they are written into CSS), and !(…) rather than its negation, so a NaN fails too.
    if (w !== undefined && !(Array.isArray(w) && w.length === 2 && w.every(x => typeof x === 'number') && 1 <= w[0] && w[0] <= w[1] && w[1] <= 1000))
      fail(`fonts[${i}].weights`, 'must be [min, max] with 1 ≤ min ≤ max ≤ 1000');
  });

  const shrinks = new Map<string, BandLayout | undefined>();
  const wheres = new Map<string, Where>(); // every event's own shape and placement
  const spans: (Span | undefined)[] = [];
  const extends_: Where[] = [];
  arr(c.events, 'events').forEach((x, i) => {
    const p = `events[${i}]`;
    const e = event(x, p);
    if (shrinks.has(e.id)) fail(`${p}.id`, `duplicate id "${e.id}"`);
    shrinks.set(e.id, e.type === 'shrink' ? e.layout ?? 'vertical' : undefined);
    wheres.set(e.id, e.where);
    // One extend, and no two of a type at once, among what can play in the same ad (one per shape and placement).
    if (e.type === 'extend') {
      if (extends_.some(o => meets(o, e.where))) fail(p, 'only one extend event is allowed');
      extends_.push(e.where);
    }
    const s = e.span;
    const clash = s && spans.findIndex(o => o && o.type === s.type && s.at < o.end && o.at < s.end && meets(o.where, s.where));
    if (s && clash !== undefined && clash >= 0) fail(p, `overlaps events[${clash}] of the same type`);
    spans.push(s);
  });

  const layerIds = new Set<string>();
  const parsed = arr(c.layers, 'layers').map((x, i) => {
    const l = layer(x, `layers[${i}]`, shrinks);
    if (layerIds.has(l.id as string)) fail(`layers[${i}].id`, `duplicate id "${l.id}"`);
    layerIds.add(l.id as string);
    return l;
  });
  // Needs every layer, so after the loop.
  parsed.forEach((l, i) => {
    if (l.inBand === undefined) return;
    const p = `layers[${i}].inBand`, id = str(l.inBand, p);
    if (l.band !== undefined) fail(p, 'a band cannot be in a band');
    if ((l.content as { kind?: unknown }).kind === 'marquee') fail(p, 'a marquee cannot be in a band');
    const t = l.timing as Record<string, unknown>, b = parsed.find(o => o.id === id);
    if (!('event' in t) || !b?.band || (b.timing as Record<string, unknown>).event !== t.event) fail(p, 'must name a band bound to the same shrink');
  });
  parsed.forEach((l, i) => {
    if (l.inBox === undefined) return;
    const p = `layers[${i}].inBox`, id = str(l.inBox, p), b = parsed.find(o => o.id === id);
    const kind = (x: Record<string, unknown>) => (x.content as { kind?: unknown }).kind;
    if (!b || b === l || kind(b) !== 'box') fail(p, 'must name a box');
    if (!(BOX_KINDS as readonly unknown[]).includes(kind(l))) fail(p, 'only text, an image, a QR code or a shape can be in a box');
    if (l.band !== undefined || l.inBand !== undefined) fail(p, 'a layer in a band cannot be in a box');
    if (b!.band !== undefined || b!.inBand !== undefined) fail(p, 'its box must not be a band or in one');
    if (l.click !== undefined && kind(l) !== 'qr') fail(`layers[${i}].click`, 'the box takes the clicks of what is in it');
  });
  // A member scan comes from the ad's QR code: without one, nothing could ever be scanned.
  const events = c.events as { type?: unknown; qr?: unknown }[];
  const scans = events.flatMap((e, i) => (e.type === 'scanned' ? [i] : []));
  // One member scan among what can play in the same ad: a scan has its QR code's shape and placement (its own, or its event's).
  const qrWhere = (i: number): Where => {
    const q = parsed.find(l => l.id === events[i].qr), t = q?.timing as Record<string, unknown> | undefined;
    return t && 'event' in t ? wheres.get(t.event as string) ?? {} : { orientation: q?.orientation as Orientation | undefined, placement: q?.placement as Placement | undefined };
  };
  scans.forEach((i, k) => { if (scans.slice(0, k).some(j => meets(qrWhere(j), qrWhere(i)))) fail(`events[${i}]`, 'an ad has one member scan'); });
  for (const i of scans) {
    if (!parsed.some(l => l.id === events[i].qr && (l.content as { kind?: unknown }).kind === 'qr')) fail(`events[${i}].qr`, 'must name a QR layer');
  }
  return v as Creative;
}
