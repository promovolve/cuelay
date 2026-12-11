// Cropping an image before it is stored: the box maths (frame units) and the pixel cut (browser only).
import { MIN_SIZE } from './actions';
import type { Rect } from './snap';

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
  let left = start.x, top = start.y, right = start.x + start.width, bottom = start.y + start.height;
  if (handle.includes('w')) left = clamp(left + dx, bounds.x, right - MIN_SIZE);
  if (handle.includes('e')) right = clamp(right + dx, left + MIN_SIZE, bounds.x + bounds.width);
  if (handle.includes('n')) top = clamp(top + dy, bounds.y, bottom - MIN_SIZE);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MIN_SIZE, bounds.y + bounds.height);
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
  const bitmap = await createImageBitmap(file, px.x, px.y, px.width, px.height);
  const canvas = new OffscreenCanvas(px.width, px.height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: file.type, quality: 0.92 });
  const base = file.name.replace(/\.[^.]*$/, '');
  return new File([blob], `${base}.${EXT[blob.type] ?? 'png'}`, { type: blob.type });
}
