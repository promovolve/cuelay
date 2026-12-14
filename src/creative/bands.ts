import type { BandLayout, BandPiece, Corner, Creative, Layer } from './creative';

/** A rectangle as fractions of the frame (0..1). */
export type Frac = { x: number; y: number; w: number; h: number };

/**
 * One piece of the L the shrunk video leaves, `scale` = the video's share of the frame. The corner piece
 * has no size unless the layout gives it the corner: it waits, unseen, for that layout to come back.
 */
export function bandRect(piece: BandPiece, layout: BandLayout, corner: Corner, scale: number): Frac {
  const s = scale, u = 1 - scale;
  // Video top-left; the other corners mirror below.
  const r: Frac =
    piece === 'corner' ? (layout === 'corner' ? { x: s, y: s, w: u, h: u } : { x: s, y: s, w: 0, h: 0 })
    : piece === 'vertical' ? { x: s, y: 0, w: u, h: layout === 'vertical' ? 1 : s }
    : { x: 0, y: s, w: layout === 'horizontal' ? 1 : s, h: u };
  return {
    x: corner.endsWith('right') ? 1 - r.x - r.w : r.x,
    y: corner.startsWith('bottom') ? 1 - r.y - r.h : r.y,
    w: r.w, h: r.h,
  };
}

/** The shrunk video's rectangle, `scale` = its share of the frame, anchored at the shrink's corner. */
export function videoFrac(corner: Corner, scale: number): Frac {
  return { x: corner.endsWith('right') ? 1 - scale : 0, y: corner.startsWith('bottom') ? 1 - scale : 0, w: scale, h: scale };
}

/** The band layers bound to this shrink. */
export const bandsOf = (c: Creative, shrinkId: string): Layer[] =>
  c.layers.filter(l => l.band && 'event' in l.timing && l.timing.event === shrinkId);

/**
 * Each band's box = its rect at the shrink's final scale. Editor-only bookkeeping (selection, outlines):
 * the runtime never reads a band's box.
 */
export function syncBands(c: Creative): Creative {
  const { width, height } = c.frame;
  const moved: Creative = {
    ...c,
    layers: c.layers.map(l => {
      const e = l.band && 'event' in l.timing ? c.events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
      if (!l.band || e?.type !== 'shrink') return l;
      const r = bandRect(l.band, e.layout ?? 'vertical', e.corner, e.scale);
      return { ...l, box: { x: Math.round(r.x * width), y: Math.round(r.y * height), width: Math.max(1, Math.round(r.w * width)), height: Math.max(1, Math.round(r.h * height)), h: 'scale', v: 'scale' } };
    }),
  };
  // What is in a band rides its box change (size kept); in a band that is gone or not its shrink's, it is just a layer.
  return {
    ...moved,
    layers: moved.layers.map(l => {
      if (l.inBand === undefined) return l;
      const i = c.layers.findIndex(o => o.id === l.inBand), b = moved.layers[i];
      const ev = (t: Layer['timing']) => ('event' in t ? t.event : undefined);
      if (!b?.band || ev(b.timing) === undefined || ev(b.timing) !== ev(l.timing)) { const { inBand: _, ...rest } = l; return rest; }
      return { ...l, box: fitInBand({ ...l.box, x: l.box.x + b.box.x - c.layers[i].box.x, y: l.box.y + b.box.y - c.layers[i].box.y }, b.box) };
    }),
  };
}

/** `box` made to lie inside `band`: no larger than it, then moved in. */
export function fitInBand(box: Layer['box'], band: Layer['box']): Layer['box'] {
  const width = Math.min(box.width, band.width), height = Math.min(box.height, band.height);
  return { ...box, width, height, x: Math.max(band.x, Math.min(box.x, band.x + band.width - width)), y: Math.max(band.y, Math.min(box.y, band.y + band.height - height)) };
}

/** Whether the layout gives a band a place: a corner band has none unless its shrink's layout is 'corner'. */
export function hasPlace(c: Creative, l: Layer): boolean {
  if (l.band !== 'corner' || !('event' in l.timing)) return true;
  const id = l.timing.event, e = c.events.find(x => x.id === id);
  return e?.type === 'shrink' && e.layout === 'corner';
}
