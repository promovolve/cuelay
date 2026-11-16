// A QR layer's code: encode the URL and draw it as an SVG. Part of the QR script, so an ad without a QR layer
// doesn't carry it; the editor imports it directly. Nothing here throws.
import { isHttpUrl } from '../protocol/messages';
import type { QrProblem } from '../runtime/qr';
import { encodeQr } from './qrcodegen';

const SVG = 'http://www.w3.org/2000/svg';
const QUIET = 4;

type Qr = { modules: boolean[][] } | { problem: QrProblem };
let last: { url: string | undefined; qr: Qr } | undefined; // a drag redraws the same URL on every move

export function qrFor(url: string | undefined): Qr {
  if (last && last.url === url) return last.qr;
  let qr: Qr;
  if (url === undefined || url === '') qr = { problem: 'no-url' };
  else if (!isHttpUrl(url)) qr = { problem: 'not-http' };
  else {
    const modules = encodeQr(url);
    qr = modules ? { modules } : { problem: 'too-long' };
  }
  last = { url, qr };
  return qr;
}

export function drawQr(parent: Element, modules: boolean[][], color: string, background: string, label = ''): SVGSVGElement {
  const n = modules.length, size = n + 2 * QUIET;
  const svg = document.createElementNS(SVG, 'svg');
  const set = (el: Element, attrs: Record<string, string>) => { for (const k in attrs) el.setAttribute(k, attrs[k]); };
  set(svg, {
    viewBox: `${-QUIET} ${-QUIET} ${size} ${size}`, preserveAspectRatio: 'xMidYMid meet', 'shape-rendering': 'crispEdges',
    width: '100%', height: '100%', role: 'img', 'aria-label': label, style: 'display:block',
  });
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

/** Draws the code of `url` into `parent`, or says why it can't. `label` is the code's accessible name. */
export function renderQr(parent: Element, url: string | undefined, color: string, background: string, label: string): QrProblem | undefined {
  const q = qrFor(url);
  if ('problem' in q) return q.problem;
  drawQr(parent, q.modules, color, background, label);
  return undefined;
}
