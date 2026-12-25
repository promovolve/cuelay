// Finds an image's subject and cuts it out, in the browser: a small model (u2netp) gives a coarse 320×320 matte, the
// brushes correct it, and refine.ts moves its edge onto the image's own. After Promovolve's creative-designer
// (remove-bg.ts, saliency.ts), Apache-2.0. The model: U-2-Net by Xuebin Qin et al., Apache-2.0, as ONNX by rembg (MIT).
// Crisp on a product against a plain background, soft on hair, fur and glass.
import type { InferenceSession } from 'onnxruntime-web/wasm';
import { applyHints, resampleHints, type HintPlane } from './hints';
import modelUrl from './u2netp.onnx?url';
import { refineMatte } from './refine';

const SIZE = 320; // the model's input and its mask, a stretch-fit of the whole image
export const MAX_EDGE = 2000;
/** The mask's soft edge, firmed: below LO is background, above HI is subject. */
export const EDGE_LO = 0.3;
export const EDGE_HI = 0.7;

/** The model's mask as alpha, spread over its whole range. A flat one (it saw nothing) keeps everything, never a blank image. */
export function maskToAlpha(mask: Float32Array): Uint8ClampedArray {
  let min = Infinity, max = -Infinity;
  for (const v of mask) { if (v < min) min = v; if (v > max) max = v; }
  const range = max - min, out = new Uint8ClampedArray(mask.length);
  if (!(range > 1e-6)) return out.fill(255);
  for (let i = 0; i < mask.length; i++) {
    const t = Math.min(1, Math.max(0, ((mask[i] - min) / range - EDGE_LO) / (EDGE_HI - EDGE_LO)));
    out[i] = Math.round(t * t * (3 - 2 * t) * 255);
  }
  return out;
}

/** How much of the image is kept, 0–1. */
export const opaqueFraction = (alpha: Uint8ClampedArray): number => alpha.reduce((n, a) => n + (a >= 128 ? 1 : 0), 0) / (alpha.length || 1);

/** The size a `width`×`height` image is cut out at: its own, its long edge at most `maxEdge`. */
export function outputSize(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const k = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = Object.assign(document.createElement('canvas'), { width, height });
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/** The engine (15 MB) and the model (4.6 MB), loaded on the first use and kept. A failed load is forgotten, so the next use tries again. */
let loading: Promise<{ session: InferenceSession; Tensor: typeof import('onnxruntime-web/wasm').Tensor }> | undefined;
function engine() {
  const bytes = async (url: string): Promise<ArrayBuffer> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  };
  const mine = (loading ??= (async () => {
    const [ort, { default: wasmUrl }] = await Promise.all([import('onnxruntime-web/wasm'), import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url')]);
    const [wasm, model] = await Promise.all([bytes(wasmUrl), bytes(modelUrl)]);
    ort.env.wasm.wasmBinary = wasm;
    ort.env.wasm.numThreads = 1; // more need a cross-origin isolated page
    return { session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), Tensor: ort.Tensor };
  })());
  mine.catch(() => { if (loading === mine) loading = undefined; });
  return mine;
}

/** The coarse matte of the image's subject: SIZE×SIZE alpha. */
export async function findSubject(image: ImageBitmap): Promise<Uint8ClampedArray> {
  const { session, Tensor } = await engine();
  const [, ctx] = canvasOf(SIZE, SIZE);
  ctx.fillStyle = '#fff'; // what is already see-through reads as a plain background, not as black
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE), n = SIZE * SIZE, input = new Float32Array(3 * n);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225]; // ImageNet's, as the model was trained
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) input[c * n + i] = (data[i * 4 + c] / 255 - mean[c]) / std[c];
  const out = await session.run({ [session.inputNames[0]]: new Tensor('float32', input, [1, 3, SIZE, SIZE]) });
  return maskToAlpha(out[session.outputNames[0]].data as Float32Array); // the first output is the combined one
}

/** The image cut out by `matte` as the brushes corrected it, its long edge at most `maxEdge`; `kept`: how much of it stays. */
export function compose(image: ImageBitmap, matte: Uint8ClampedArray, hints: HintPlane, maxEdge = MAX_EDGE): { canvas: HTMLCanvasElement; kept: number } {
  const { width, height } = outputSize(image.width, image.height, maxEdge);
  // The matte, scaled up smoothly by a canvas: as grey, since a canvas loses the colour under low alpha
  const [small, sctx] = canvasOf(SIZE, SIZE), grey = sctx.createImageData(SIZE, SIZE);
  matte.forEach((a, i) => grey.data.set([a, a, a, 255], i * 4));
  sctx.putImageData(grey, 0, 0);
  const [, bctx] = canvasOf(width, height);
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(small, 0, 0, width, height);
  const big = bctx.getImageData(0, 0, width, height).data, coarse = new Uint8ClampedArray(width * height);
  for (let i = 0; i < coarse.length; i++) coarse[i] = big[i * 4];
  applyHints(coarse, resampleHints(hints, width, height)); // before the edge is refined: a rough stroke gets the real one

  const [canvas, ctx] = canvasOf(width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height), d = pixels.data;
  const alpha = refineMatte(d, width, height, coarse);
  for (let i = 0; i < alpha.length; i++) d[i * 4 + 3] = Math.min(d[i * 4 + 3], alpha[i]); // never more solid than it was
  ctx.putImageData(pixels, 0, 0);
  return { canvas, kept: opaqueFraction(alpha) };
}

/** `canvas` as a file: WebP, or the PNG a browser that can't write WebP (Safari) gives instead. */
export async function encode(canvas: HTMLCanvasElement): Promise<File> {
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.9));
  if (!blob) throw new Error('the picture could not be written');
  return new File([blob], `cutout.${blob.type === 'image/webp' ? 'webp' : 'png'}`, { type: blob.type });
}
