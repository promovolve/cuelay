// Landscape and portrait in one ad (docs/superpowers/specs/2026-11-18-portrait-landscape-design.md): a layer or
// event may be for one shape only; what hangs on something takes its shape. The runtime keeps one shape, at start.
import type { Creative, Layer, Orientation, PlayerEvent } from './creative';

export type { Orientation };
type Thing = Layer | PlayerEvent;
const isLayer = (x: Thing): x is Layer => 'box' in x;

/** What `x` takes its shape from: a bound layer's event, a band's content's band, a member scan's QR code. */
export function follows(c: Creative, x: Thing): Thing | undefined {
  if (isLayer(x)) {
    if (x.inBand !== undefined) return c.layers.find(l => l.id === x.inBand);
    const t = x.timing;
    return 'event' in t ? c.events.find(e => e.id === t.event) : undefined;
  }
  return x.type === 'scanned' ? c.layers.find(l => l.id === x.qr) : undefined;
}

/** The shape `x` shows in, following what it hangs on to the end; undefined = both. */
export function shapeOf(c: Creative, x: Thing, depth = 0): Orientation | undefined {
  const f = follows(c, x);
  if (f) return depth > 8 ? undefined : shapeOf(c, f, depth + 1); // a loop (a QR bound to its own scan) shows in both
  return 'orientation' in x ? x.orientation : undefined;
}

/** Whether two things can play in the same ad: unless one is landscape only and the other portrait only. */
export const together = (a: Orientation | undefined, b: Orientation | undefined): boolean => !a || !b || a === b;

/** The ad a player of shape `o` gets: without what is for the other shape. `c` itself when nothing goes. */
export function forOrientation(c: Creative, o: Orientation): Creative {
  const keep = (x: Thing) => together(shapeOf(c, x), o);
  const layers = c.layers.filter(keep), events = c.events.filter(keep);
  return layers.length === c.layers.length && events.length === c.events.length ? c : { ...c, layers, events };
}

/** Taller than wide is portrait; square, no size (0×0) or none reported is landscape. */
export const playerShape = (d: { width: number; height: number } | undefined): Orientation =>
  d && d.height > d.width ? 'portrait' : 'landscape';
