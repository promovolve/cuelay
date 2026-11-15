// Snapping for a move on the canvas: pure, in design-frame px.

export type Rect = { x: number; y: number; width: number; height: number };
export type Guide = { axis: 'x' | 'y'; at: number };

/** Start, centre, end. */
const points = (start: number, size: number): number[] => [start, start + size / 2, start + size];

/** The smallest shift that puts one of `moving` on one of `targets`, if any is within the threshold. */
function nearest(moving: number[], targets: number[], threshold: number): { d: number; at: number } | undefined {
  let best: { d: number; at: number } | undefined;
  for (const at of targets) {
    for (const m of moving) {
      const d = at - m;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at };
    }
  }
  return best;
}

/**
 * How far to shift `moving` so its start, centre or end meets another rect's start, centre or end, or
 * the frame's edges or centre: the nearest within `threshold`, separately per axis. A guide marks each
 * coordinate snapped to (`axis: 'x'` is a vertical line at x = `at`).
 */
export function snap(moving: Rect, others: Rect[], frame: { width: number; height: number }, threshold = 4): { dx: number; dy: number; guides: Guide[] } {
  const x = nearest(points(moving.x, moving.width), [...points(0, frame.width), ...others.flatMap(o => points(o.x, o.width))], threshold);
  const y = nearest(points(moving.y, moving.height), [...points(0, frame.height), ...others.flatMap(o => points(o.y, o.height))], threshold);
  const guides: Guide[] = [];
  if (x) guides.push({ axis: 'x', at: x.at });
  if (y) guides.push({ axis: 'y', at: y.at });
  return { dx: x?.d ?? 0, dy: y?.d ?? 0, guides };
}
