// Constraint → CSS. Pure CSS output, so a resized player needs no script to relayout.
import type { Box, Pin } from '../creative/creative';

type Side = 'left' | 'right' | 'width' | 'top' | 'bottom' | 'height';

const px = (n: number) => `${n}px`;
const pct = (n: number) => `${Number(n.toFixed(4))}%`;

/** One axis: `start`/`end` are the near/far side (left/right or top/bottom), `size` is width/height. */
function axis(pin: Pin, pos: number, size: number, frame: number, start: Side, end: Side, dim: Side) {
  const far = frame - pos - size;
  switch (pin) {
    case 'start': return { [start]: px(pos), [dim]: px(size) };
    case 'end': return { [end]: px(far), [dim]: px(size) };
    case 'both': return { [start]: px(pos), [end]: px(far) };
    case 'center': {
      const off = pos - frame / 2;
      return { [start]: `calc(50% ${off < 0 ? '-' : '+'} ${Math.abs(off)}px)`, [dim]: px(size) };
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
