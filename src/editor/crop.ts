// Cropping an image before it is stored: the box maths (frame units) and the pixel cut (browser only).
import { html, render } from 'lit-html';
import { MIN_SIZE } from './actions';
import type { Rect } from './snap';
import { w } from './words';

export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The box after dragging `handle` by (dx, dy), kept inside `bounds` and at least MIN_SIZE each way. */
export function resizeCrop(start: Rect, handle: CropHandle, dx: number, dy: number, bounds: Rect): Rect {
  if (handle === 'move') {
    return {
      ...start,
      x: clamp(start.x + dx, bounds.x, bounds.x + bounds.width - start.width),
      y: clamp(start.y + dy, bounds.y, bounds.y + bounds.height - start.height),
    };
  }
  const minW = Math.min(MIN_SIZE, bounds.width), minH = Math.min(MIN_SIZE, bounds.height);
  let left = start.x, top = start.y, right = start.x + start.width, bottom = start.y + start.height;
  if (handle.includes('w')) left = clamp(left + dx, bounds.x, right - minW);
  if (handle.includes('e')) right = clamp(right + dx, left + minW, bounds.x + bounds.width);
  if (handle.includes('n')) top = clamp(top + dy, bounds.y, bottom - minH);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + minH, bounds.y + bounds.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The crop box (frame units, over the image shown at `shown`) as whole pixels of the image, inside it, at least 1×1. */
export function toPixels(crop: Rect, shown: Rect, natural: { width: number; height: number }): Rect {
  const kx = natural.width / shown.width, ky = natural.height / shown.height;
  const x = clamp(Math.round((crop.x - shown.x) * kx), 0, natural.width - 1);
  const y = clamp(Math.round((crop.y - shown.y) * ky), 0, natural.height - 1);
  return {
    x, y,
    width: clamp(Math.round(crop.width * kx), 1, natural.width - x),
    height: clamp(Math.round(crop.height * ky), 1, natural.height - y),
  };
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** The pixels `px` of `file` as a new file of the same type, so what was cut away is never stored. */
export async function cutImage(file: File, px: Rect): Promise<File> {
  const bitmap = await createImageBitmap(file); // whole, EXIF applied: the same pixels as the <img> the designer saw
  let blob: Blob;
  try {
    const canvas = new OffscreenCanvas(px.width, px.height);
    canvas.getContext('2d')!.drawImage(bitmap, px.x, px.y, px.width, px.height, 0, 0, px.width, px.height);
    blob = await canvas.convertToBlob({ type: file.type, quality: 0.92 });
  } finally {
    bitmap.close();
  }
  const base = file.name.replace(/\.[^.]*$/, '');
  return new File([blob], `${base}.${EXT[blob.type] ?? 'png'}`, { type: blob.type });
}

export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

/**
 * The image at `shown` on `parent` (the canvas frame, frame units) with a crop box to drag.
 * Resolves the box on Done or Enter, 'whole' on Use whole, null on Cancel or Esc; then removes itself.
 */
export function mountCrop(parent: HTMLElement, o: { url: string; shown: Rect; frame: { width: number; height: number }; scale: () => number; signal?: AbortSignal }): Promise<Rect | 'whole' | null> {
  const { shown } = o;
  const root = document.createElement('div');
  root.className = 'cuelay-crop';
  parent.append(root);
  let box = { ...shown };
  let drag: { handle: CropHandle; x: number; y: number; start: Rect } | null = null;
  const px = (r: Rect) => `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`;

  return new Promise(resolve => {
    const finish = (v: Rect | 'whole' | null) => {
      document.removeEventListener('keydown', onKey);
      root.remove();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (e.key === 'Enter' && t?.closest?.('button, input, select, textarea')) return; // the control's own Enter acts
      if (e.key === 'Escape' && t?.closest?.('input, select, textarea')) return;
      if (e.key === 'Enter') finish(box);
      else if (e.key === 'Escape') finish(null);
    };
    document.addEventListener('keydown', onKey);
    o.signal?.addEventListener('abort', () => finish(null), { once: true });

    // Below the image when the bar fits there, else inside the image's bottom edge: always in the frame.
    const bottom = shown.y + shown.height;
    const barAt = o.frame.height - bottom >= 36 / (o.scale() || 1) ? `top:${bottom}px` : `bottom:${o.frame.height - bottom}px`;
    const draw = () => render(html`
      <img src=${o.url} style=${px(shown)} draggable="false" alt="">
      <div class="cuelay-crop-box" style=${px(box)}>
        ${HANDLES.map(h => html`<i data-handle=${h}></i>`)}
      </div>
      <div class="cuelay-crop-bar" style=${`left:${shown.x}px;${barAt}`}>
        <button type="button" data-action="crop-done" @click=${() => finish(box)}>${w('Done')}</button>
        <button type="button" data-action="crop-whole" @click=${() => finish('whole')}>${w('Use whole')}</button>
        <button type="button" data-action="crop-cancel" @click=${() => finish(null)}>${w('Cancel')}</button>
      </div>`, root);
    draw();

    root.addEventListener('pointerdown', e => {
      e.stopPropagation();
      const t = e.target as HTMLElement;
      if (t.closest('button')) return;
      const h = t.closest<HTMLElement>('[data-handle]')?.dataset.handle as CropHandle | undefined;
      if (!h && !t.closest('.cuelay-crop-box')) return;
      drag = { handle: h ?? 'move', x: e.clientX, y: e.clientY, start: box };
      try { root.setPointerCapture(e.pointerId); } catch { /* synthetic pointers can't be captured */ }
      e.preventDefault();
    });
    root.addEventListener('pointermove', e => {
      if (!drag) return;
      const k = o.scale() || 1;
      box = resizeCrop(drag.start, drag.handle, (e.clientX - drag.x) / k, (e.clientY - drag.y) / k, shown);
      draw();
    });
    const end = () => { drag = null; };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
  });
}
