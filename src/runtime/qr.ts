// What a QR layer draws, and why it sometimes can't. The encoder and the drawing are not imported: overlay.html
// loads them as a separate script (only when the creative has a QR layer), which sets this global. Nothing here throws.
import type { Layer } from '../creative/creative';

type QrRender = (parent: Element, url: string, color: string, background: string, label: string) => QrProblem | undefined;
const QR_GLOBAL = 'cuelayQr'; // the same key as QR_GLOBAL in src/qr/main.ts (importing that would pull the encoder in)

export type QrProblem = 'no-url' | 'not-http' | 'too-long' | 'no-encoder';

/** The URL a click on the layer opens, and so what its code carries: the tag's (AdParameters) first, `qr` on a QR
 *  layer and `click` on any other, then the layer's own, then the click-through. */
export const clickUrl = (layer: Layer, clickThrough: string | undefined, tag: { qr?: string; click?: string } = {}): string | undefined =>
  (layer.content.kind === 'qr' ? tag.qr : tag.click) ?? layer.click?.url ?? clickThrough;

/** Draws the code of `url` into `parent` with the QR script, or says why it can't. */
export function renderQrLayer(parent: Element, url: string | undefined, color: string, background: string, label: string): QrProblem | undefined {
  const render = (globalThis as unknown as Record<string, QrRender | undefined>)[QR_GLOBAL];
  return !url ? 'no-url' : typeof render === 'function' ? render(parent, url, color, background, label) : 'no-encoder';
}
