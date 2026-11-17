// Constraint → CSS. Pure CSS output, so a resized player needs no script to relayout. Lengths are design
// pixels: `u(n)` is n times --u, the size of one design pixel in the player (Stage sets it), 1px without it.
import type { Box, Pin } from '../creative/creative';

type Side = 'left' | 'right' | 'width' | 'top' | 'bottom' | 'height';

export const u = (n: number) => `calc(${n} * var(--u, 1px))`;
const pct = (n: number) => `${Number(n.toFixed(4))}%`;

/** One axis: `start`/`end` are the near/far side (left/right or top/bottom), `size` is width/height. */
function axis(pin: Pin, pos: number, size: number, frame: number, start: Side, end: Side, dim: Side) {
  const far = frame - pos - size;
  switch (pin) {
    case 'start': return { [start]: u(pos), [dim]: u(size) };
    case 'end': return { [end]: u(far), [dim]: u(size) };
    case 'both': return { [start]: u(pos), [end]: u(far) };
    case 'center': {
      const off = pos - frame / 2;
      return { [start]: `calc(50% ${off < 0 ? '-' : '+'} ${u(Math.abs(off))})`, [dim]: u(size) };
    }
    case 'scale': return { [start]: pct((pos / frame) * 100), [dim]: pct((size / frame) * 100) };
  }
}

export function boxCss(box: Box, frame: { width: number; height: number }): Partial<Record<Side, string>> {
  return {
    ...axis(box.h, box.x, box.width, frame.width, 'left', 'right', 'width'),
    ...axis(box.v, box.y, box.height, frame.height, 'top', 'bottom', 'height'),
  };
}
