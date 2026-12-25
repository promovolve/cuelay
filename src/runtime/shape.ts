// A shape layer, drawn to fill its box. The viewBox is the box in design px, so it scales with the player as the box does.
import type { BoxStyle, Content } from '../creative/creative';

type Shape = Extract<Content, { kind: 'shape' }>;
const NS = 'http://www.w3.org/2000/svg';

/** The five points and five dents of a star, stretched to touch every side of a 1×1 square. */
const STAR = (() => {
  const at = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5, r = i % 2 ? 0.45 : 1; // 0.45: a little fuller than a flag's star, to hold a word
    return [Math.sin(a) * r, -Math.cos(a) * r];
  });
  const half = Math.sin((2 * Math.PI) / 5), foot = -Math.cos((4 * Math.PI) / 5);
  return at.map(([x, y]) => [(x + half) / (2 * half), (y + 1) / (1 + foot)] as const);
})();

/** The path of a shape of width `w` and height `h`, its outline `t` thick and wholly inside. */
export function shapePath(shape: Shape['shape'], w: number, h: number, t: number): string {
  const p = t / 2, iw = Math.max(0, w - t), ih = Math.max(0, h - t), mid = h / 2;
  switch (shape) {
    case 'line': return `M0 ${mid}H${w}`;
    case 'arrow': return `M0 ${mid}H${w - headOf(w, t)}`; // the head is a path of its own: never dashed
    case 'oval': return `M${p} ${mid}a${iw / 2} ${ih / 2} 0 1 1 ${iw} 0a${iw / 2} ${ih / 2} 0 1 1 ${-iw} 0Z`;
    case 'star': return `M${STAR.map(([x, y]) => `${p + x * iw} ${p + y * ih}`).join('L')}Z`;
    case 'bubble': {
      // The tail is in the middle, so a half turn puts it on top.
      const s = Math.min(iw, ih), r = s * 0.15, tail = s * 0.12, foot = p + ih * 0.8, right = p + iw;
      return `M${p + r} ${p}H${right - r}A${r} ${r} 0 0 1 ${right} ${p + r}V${foot - r}A${r} ${r} 0 0 1 ${right - r} ${foot}`
        + `H${w / 2 + tail}L${w / 2} ${p + ih}L${w / 2 - tail} ${foot}H${p + r}A${r} ${r} 0 0 1 ${p} ${foot - r}V${p + r}A${r} ${r} 0 0 1 ${p + r} ${p}Z`;
    }
  }
}
/** An arrow's head is four times as long as its line is thick, and as wide. */
const headOf = (w: number, t: number): number => Math.min(w, 4 * t);

export function shapeSvg(c: Shape, s: BoxStyle, { width: w, height: h }: { width: number; height: number }): SVGElement {
  const t = s.borderWidth ?? 0, stroke = s.borderColor ?? 'currentColor';
  const svg = document.createElementNS(NS, 'svg');
  const set = (el: Element, a: Record<string, string | number>) => { for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v)); };
  const path = (a: Record<string, string | number>) => set(svg.appendChild(document.createElementNS(NS, 'path')), a);
  set(svg, { viewBox: `0 0 ${w} ${h}`, width: '100%', height: '100%', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  svg.style.display = 'block';
  const line = c.shape === 'line' || c.shape === 'arrow';
  path({
    d: shapePath(c.shape, w, h, t), fill: (!line && s.fill) || 'none', stroke: t ? stroke : 'none', 'stroke-width': t, 'stroke-linejoin': 'round',
    ...(c.dashed && { 'stroke-dasharray': `${3 * t} ${2 * t}` }),
  });
  const head = headOf(w, t);
  if (c.shape === 'arrow') path({ d: `M${w - head} ${h / 2 - 2 * t}L${w} ${h / 2}L${w - head} ${h / 2 + 2 * t}Z`, fill: stroke });
  return svg;
}
