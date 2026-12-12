// Landscape and portrait in one ad (docs/superpowers/specs/2026-11-18-portrait-landscape-design.md): a layer or
// event may be for one shape only; what hangs on something takes its shape. The runtime keeps one shape, at start.
import type { Creative, Layer, Orientation, Placement, PlayerEvent } from './creative';
import type { NavigationSupport } from '../protocol/messages';

export type { Orientation, Placement };
type Thing = Layer | PlayerEvent;
const isLayer = (x: Thing): x is Layer => 'box' in x;

/** What `x` takes its shape from: a bound layer's event, a band's content's band, a member scan's QR code. */
export function follows(c: Creative, x: Thing): Thing | undefined {
  if (isLayer(x)) {
    if (x.inBand !== undefined) return c.layers.find(l => l.id === x.inBand);
    if (x.inBox !== undefined) return c.layers.find(l => l.id === x.inBox);
    const t = x.timing;
    return 'event' in t ? c.events.find(e => e.id === t.event) : undefined;
  }
  return x.type === 'scanned' ? c.layers.find(l => l.id === x.qr) : undefined;
}

/** Where `x` shows, following what it hangs on to the end; an axis left undefined = both. */
export type Where = { orientation?: Orientation; placement?: Placement };

export function whereOf(c: Creative, x: Thing, depth = 0): Where {
  const f = follows(c, x);
  if (f) return depth > 8 ? {} : whereOf(c, f, depth + 1); // a loop (a QR bound to its own scan) shows everywhere
  const w = x as Where;
  return { orientation: w.orientation, placement: w.placement };
}

/** The shape `x` shows in; undefined = both. */
export const shapeOf = (c: Creative, x: Thing): Orientation | undefined => whereOf(c, x).orientation;

/** Whether two things can play in the same ad: unless one is for one value of an axis and the other for another. */
export const together = <T>(a: T | undefined, b: T | undefined): boolean => a === undefined || b === undefined || a === b;

export const meets = (a: Where, b: Where): boolean => together(a.orientation, b.orientation) && together(a.placement, b.placement);

/** The ad a player at `w` gets: without what is for another shape or placement. `c` itself when nothing goes. */
export function forPlayer(c: Creative, w: Where): Creative {
  const keep = (x: Thing) => meets(whereOf(c, x), w);
  const layers = c.layers.filter(keep), events = c.events.filter(keep);
  return layers.length === c.layers.length && events.length === c.events.length ? c : { ...c, layers, events };
}

export const forOrientation = (c: Creative, o: Orientation): Creative => forPlayer(c, { orientation: o });

/** A player that can't open links (a store screen, or one saying nothing) is a screen; any other is the web. */
export const playerPlacement = (nav: NavigationSupport | undefined): Placement => (nav === undefined || nav === 'notSupported' ? 'screen' : 'web');

/** Taller than wide is portrait; square, no size (0×0) or none reported is landscape. */
export const playerShape = (d: { width: number; height: number } | undefined): Orientation =>
  d && d.height > d.width ? 'portrait' : 'landscape';
