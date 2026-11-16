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

/** The band layers bound to this shrink. */
export const bandsOf = (c: Creative, shrinkId: string): Layer[] =>
  c.layers.filter(l => l.band && 'event' in l.timing && l.timing.event === shrinkId);

/**
 * Each band's box = its rect at the shrink's final scale. Editor-only bookkeeping (selection, outlines):
 * the runtime never reads a band's box.
 */
export function syncBands(c: Creative): Creative {
  const { width, height } = c.frame;
  return {
    ...c,
    layers: c.layers.map(l => {
      const e = l.band && 'event' in l.timing ? c.events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
      if (!l.band || e?.type !== 'shrink') return l;
      const r = bandRect(l.band, e.layout ?? 'vertical', e.corner, e.scale);
      return { ...l, box: { x: Math.round(r.x * width), y: Math.round(r.y * height), width: Math.max(1, Math.round(r.w * width)), height: Math.max(1, Math.round(r.h * height)), h: 'scale', v: 'scale' } };
    }),
  };
}
