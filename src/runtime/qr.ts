// What a QR layer draws, and why it sometimes can't. The encoder is not imported: overlay.html loads it as a
// separate script (only when the creative has a QR layer) and it sets this global. Nothing here throws.
import type { Layer } from '../creative/creative';
import { isHttpUrl } from '../protocol/messages';

type QrEncode = (text: string) => boolean[][] | undefined;
const QR_GLOBAL = 'cuelayQr'; // the same key as QR_GLOBAL in src/qr/main.ts (importing that would pull the encoder in)
const SVG = 'http://www.w3.org/2000/svg';
const QUIET = 4;

export type QrProblem = 'no-url' | 'not-http' | 'too-long' | 'no-encoder';

/** The URL a click on the layer opens, and so what its code carries. */
export const clickUrl = (layer: Layer, clickThrough: string | undefined): string | undefined => layer.click?.url ?? clickThrough;

export function qrFor(url: string | undefined): { modules: boolean[][] } | { problem: QrProblem } {
  if (url === undefined || url === '') return { problem: 'no-url' };
  if (!isHttpUrl(url)) return { problem: 'not-http' };
  const encode = (globalThis as unknown as Record<string, QrEncode | undefined>)[QR_GLOBAL];
  if (typeof encode !== 'function') return { problem: 'no-encoder' };
  const modules = encode(url);
  return modules ? { modules } : { problem: 'too-long' };
}

export function drawQr(parent: Element, modules: boolean[][], color: string, background: string): SVGSVGElement {
  const n = modules.length, size = n + 2 * QUIET;
  const svg = document.createElementNS(SVG, 'svg');
  const set = (el: Element, attrs: Record<string, string>) => { for (const k in attrs) el.setAttribute(k, attrs[k]); };
  set(svg, { viewBox: `${-QUIET} ${-QUIET} ${size} ${size}`, preserveAspectRatio: 'xMidYMid meet', 'shape-rendering': 'crispEdges', width: '100%', height: '100%' });
  const rect = svg.appendChild(document.createElementNS(SVG, 'rect'));
  set(rect, { x: String(-QUIET), y: String(-QUIET), width: String(size), height: String(size), fill: background });
  // One path of horizontal runs of dark modules.
  let d = '';
  modules.forEach((row, y) => {
    for (let x = 0; x < n; x++) {
      if (!row[x]) continue;
      let len = 1;
      while (row[x + len]) len++;
      d += `M${x} ${y}h${len}v1h-${len}z`;
      x += len;
    }
  });
  const path = svg.appendChild(document.createElementNS(SVG, 'path'));
  set(path, { d, fill: color });
  parent.appendChild(svg);
  return svg;
}
