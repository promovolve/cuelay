// A box holds layers (docs/superpowers/specs/2026-12-11-box-container-design.md): what keeps a card whole after any edit.
import type { Layer } from './creative';

/** The layers in box `id`, in their order. */
export const contentsOf = (layers: Layer[], id: string): Layer[] => layers.filter(l => l.inBox === id);

/**
 * `after` with every card made whole again, `before` being the layers the edit started from: a layer whose box is
 * gone goes free, for the shape and placement its box was for; what is in a box takes its timing, entrance, exit and transition, moves when only the box moved,
 * and comes right after it. With nothing in a box, `after` itself.
 */
export function syncBoxes(before: Layer[], after: Layer[]): Layer[] {
  if (!after.some(l => l.inBox !== undefined)) return after;
  const now = new Map(after.map(l => [l.id, l])), was = new Map(before.map(l => [l.id, l]));
  const synced = after.map(l => {
    if (l.inBox === undefined) return l;
    const b = now.get(l.inBox);
    if (b?.content.kind !== 'box') {
      // Free, and still only where its card showed (a box bound to an event has no shape or placement of its own to hand on).
      const { inBox: _, ...free } = l, { orientation, placement } = was.get(l.inBox) ?? {};
      return { ...free, ...(orientation && { orientation }), ...(placement && { placement }) };
    }
    const ob = was.get(b.id)?.box, ol = was.get(l.id)?.box;
    const onlyBoxMoved = ob && ol && (ob.x !== b.box.x || ob.y !== b.box.y) && ol.x === l.box.x && ol.y === l.box.y;
    const box = onlyBoxMoved ? { ...l.box, x: l.box.x + b.box.x - ob.x, y: l.box.y + b.box.y - ob.y } : l.box;
    const { transition: _t, from: _f, to: _o, ...rest } = l;
    return {
      ...rest, box, timing: b.timing, enter: b.enter, exit: b.exit,
      ...(b.transition !== undefined && { transition: b.transition }), ...(b.from && { from: b.from }), ...(b.to && { to: b.to }),
    };
  });
  const held = (l: Layer) => l.inBox !== undefined;
  return synced.flatMap(l => (held(l) ? [] : [l, ...contentsOf(synced, l.id)]));
}
