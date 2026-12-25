// A layer's turn on the canvas: pure, in design-frame px. A layer is drawn turned about its own centre, inside its
// box's turn about the box's centre (what is in a box turns with it). Its `box` stays the unturned rectangle.
import type { Box, Layer } from '../creative/creative';
import type { Rect } from './snap';

/** The smallest a layer's side gets, in design px. */
export const MIN_SIZE = 8;

export type Point = { x: number; y: number };

/** Any angle into (−180, 180]. */
export const wrapAngle = (deg: number): number => {
  const r = (((deg % 360) + 540) % 360) - 180;
  return r === -180 ? 180 : r === 0 ? 0 : r; // no −0
};

const centre = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const turn = (p: Point, c: Point, deg: number): Point => {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
};
const holderOf = (l: Layer, layers: readonly Layer[]): Layer | undefined => (l.inBox ? layers.find(b => b.id === l.inBox) : undefined);
const holderTurn = (l: Layer, layers: readonly Layer[]): number => holderOf(l, layers)?.rotate ?? 0;

/** A point of `l`'s unturned frame, where it is drawn. */
export function toFrame(l: Layer, layers: readonly Layer[], p: Point): Point {
  const h = holderOf(l, layers);
  const q = turn(p, centre(l.box), l.rotate ?? 0);
  return h ? turn(q, centre(h.box), h.rotate ?? 0) : q;
}

/** A point on screen (frame px), in `l`'s unturned frame. */
export function toLocal(l: Layer, layers: readonly Layer[], p: Point): Point {
  const h = holderOf(l, layers);
  const q = h ? turn(p, centre(h.box), -(h.rotate ?? 0)) : p;
  return turn(q, centre(l.box), -(l.rotate ?? 0));
}

/**
 * `l` moved out of box `from` and into box `to` (either may be absent), staying where it is drawn: its centre and its
 * turn on screen are kept, its box and rotate made relative to `to`.
 */
export function drawnIn(l: Layer, from: Layer | undefined, to: Layer | undefined): Layer {
  const a = from?.rotate ?? 0, b = to?.rotate ?? 0;
  if (!a && !b) return l;
  const c = centre(l.box);
  const seen = from ? turn(c, centre(from.box), a) : c;
  const at = to ? turn(seen, centre(to.box), -b) : seen;
  const r = wrapAngle((l.rotate ?? 0) + a - b), { rotate: _, ...rest } = l;
  return { ...rest, ...(r && { rotate: Math.round(r * 10) / 10 }), box: { ...l.box, x: Math.round(at.x - l.box.width / 2), y: Math.round(at.y - l.box.height / 2) } };
}

/** The outer bounds of `l` as drawn. */
export function turnedBounds(l: Layer, layers: readonly Layer[]): Rect {
  const b = l.box;
  const ps = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]].map(([x, y]) => toFrame(l, layers, { x, y }));
  const x = Math.min(...ps.map(p => p.x)), y = Math.min(...ps.map(p => p.y));
  return { x, y, width: Math.max(...ps.map(p => p.x)) - x, height: Math.max(...ps.map(p => p.y)) - y };
}

/** A CSS transform (origin 0 0) that draws an element placed at `l.box` where `l` is drawn; '' when nothing turns. */
export function turnCss(l: Layer, layers: readonly Layer[]): string {
  const a = (l.rotate ?? 0) + holderTurn(l, layers);
  const at = toFrame(l, layers, { x: l.box.x, y: l.box.y });
  const tx = at.x - l.box.x, ty = at.y - l.box.y;
  return !a && !tx && !ty ? '' : `translate(${+tx.toFixed(3)}px,${+ty.toFixed(3)}px) rotate(${a}deg)`;
}

/**
 * A box resized from `handle` by (dx, dy), the opposite side staying where it is. With a shape `r` (width over height)
 * it keeps it: the side dragged most leads, and an edge handle grows the other side about its middle.
 */
export function resized(b: Box, handle: string, dx: number, dy: number, r?: number): Partial<Box> {
  const out: Partial<Box> = {};
  if (handle.includes('e')) out.width = Math.max(MIN_SIZE, Math.round(b.width + dx));
  if (handle.includes('w')) { out.width = Math.max(MIN_SIZE, Math.round(b.width - dx)); out.x = b.x + b.width - out.width; }
  if (handle.includes('s')) out.height = Math.max(MIN_SIZE, Math.round(b.height + dy));
  if (handle.includes('n')) { out.height = Math.max(MIN_SIZE, Math.round(b.height - dy)); out.y = b.y + b.height - out.height; }
  if (!r) return out;
  const across = /[ew]/.test(handle), down = /[ns]/.test(handle);
  const byWidth = across && (!down || Math.abs(dx) / b.width >= Math.abs(dy) / b.height);
  const width = byWidth ? out.width! : out.height! * r, height = byWidth ? out.width! / r : out.height!;
  return {
    width, height,
    x: handle.includes('w') ? b.x + b.width - width : across ? b.x : b.x + (b.width - width) / 2,
    y: handle.includes('n') ? b.y + b.height - height : down ? b.y : b.y + (b.height - height) / 2,
  };
}

/**
 * `l` resized from `handle` by a screen delta (dx, dy), along its own sides: the delta is turned into its frame, and the
 * box then shifted so the opposite corner (or the middle of the opposite edge) stays where it is drawn.
 */
export function turnedResize(l: Layer, layers: readonly Layer[], handle: string, dx: number, dy: number, r?: number): Partial<Box> {
  const a = (l.rotate ?? 0) + holderTurn(l, layers);
  const d = turn({ x: dx, y: dy }, { x: 0, y: 0 }, -a);
  const b = l.box;
  const nb = { ...b, ...resized(b, handle, d.x, d.y, r) };
  if (!a) return { x: nb.x, y: nb.y, width: nb.width, height: nb.height };
  const anchor = {
    x: handle.includes('e') ? b.x : handle.includes('w') ? b.x + b.width : b.x + b.width / 2,
    y: handle.includes('s') ? b.y : handle.includes('n') ? b.y + b.height : b.y + b.height / 2,
  };
  const was = toFrame(l, layers, anchor), now = toFrame({ ...l, box: nb }, layers, anchor);
  // Moving the box moves it on screen through its box's turn only: undo that to find the shift.
  const s = turn({ x: was.x - now.x, y: was.y - now.y }, { x: 0, y: 0 }, -holderTurn(l, layers));
  return { x: nb.x + s.x, y: nb.y + s.y, width: nb.width, height: nb.height };
}

/**
 * A line or arrow with its `end` ('w' or 'e') moved by a screen delta: the other end stays, and its length and turn follow.
 * It settles on level, upright or 45° when within 2° of it; `snap`: to 15°.
 */
export function lineEnd(l: Layer, layers: readonly Layer[], end: 'w' | 'e', dx: number, dy: number, snap: boolean): Pick<Layer, 'box' | 'rotate'> {
  const b = l.box, h = holderOf(l, layers), y = b.y + b.height / 2;
  const [still, moved] = (end === 'e' ? [b.x, b.x + b.width] : [b.x + b.width, b.x]).map(x => toFrame(l, layers, { x, y }));
  const vx = moved.x + dx - still.x, vy = moved.y + dy - still.y;
  const to = (Math.atan2(vy, vx) * 180) / Math.PI, step = snap ? 15 : 45, near = Math.round(to / step) * step;
  const a = snap || Math.abs(to - near) < 2 ? near : to;
  const width = Math.max(MIN_SIZE, Math.round(Math.hypot(vx, vy)));
  const mid = turn({ x: still.x + width / 2, y: still.y }, still, a);
  const c = h ? turn(mid, centre(h.box), -(h.rotate ?? 0)) : mid;
  const rotate = Math.round(wrapAngle(a - (end === 'w' ? 180 : 0) - holderTurn(l, layers)) * 10) / 10;
  return { box: { ...b, width, x: Math.round(c.x - width / 2), y: Math.round(c.y - b.height / 2) }, rotate: rotate || undefined };
}

/** `l`'s turn after the pointer went from `from` to `to` round its centre on screen; `snap`: to 15°. */
export function turnAngle(l: Layer, layers: readonly Layer[], from: Point, to: Point, snap: boolean): number {
  const c = toFrame(l, layers, centre(l.box));
  const deg = (Math.atan2(to.y - c.y, to.x - c.x) - Math.atan2(from.y - c.y, from.x - c.x)) * (180 / Math.PI);
  const a = wrapAngle((l.rotate ?? 0) + deg);
  return snap ? wrapAngle(Math.round(a / 15) * 15) : a;
}
