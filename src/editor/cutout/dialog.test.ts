// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { openCutout } from './dialog';
import { HINT_KEEP, type HintPlane } from './hints';

const image = { width: 200, height: 100 } as ImageBitmap;
const file = new File(['x'], 'cutout.webp', { type: 'image/webp' });
const $ = <T extends HTMLElement = HTMLButtonElement>(sel: string) => document.querySelector<T>(`dialog ${sel}`)!;
const button = (a: string) => $(`[data-action="cutout-${a}"]`);
const said = () => $('[role="status"]').textContent;

function open(o: Partial<Parameters<typeof openCutout>[0]> = {}) {
  const composed: Uint8Array[] = [];
  const store = vi.fn(async (_: File) => {});
  const closed = vi.fn();
  void openCutout({
    image, store, find: async () => new Uint8ClampedArray(4),
    compose: (_i, _m, hints: HintPlane) => { composed.push(hints.data.slice()); return { canvas: document.createElement('canvas'), kept: 0.5 }; },
    encode: async () => file, ...o,
  }).then(closed);
  return { composed, store: (o.store ?? store) as typeof store, closed };
}
const found = () => vi.waitFor(() => expect(button('apply').disabled).toBe(false));
const point = (type: string, x: number, y: number, pointerId = 1) => $('.cutout-picture').dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId, button: 0, bubbles: true }));
afterEach(() => { document.querySelectorAll('dialog').forEach(d => d.remove()); });

test('Apply stores the cut-out and closes', async () => {
  const { store, closed } = open();
  await found();
  button('apply').click();
  await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  expect(store.mock.calls).toEqual([[file]]);
  expect(document.querySelector('dialog')).toBeNull();
});

test('Cancel while the subject is still being found stores nothing, and a late answer is ignored', async () => {
  let answer!: (m: Uint8ClampedArray) => void;
  const { store, closed, composed } = open({ find: () => new Promise(r => { answer = r; }) });
  expect(button('apply').disabled).toBe(true);
  button('cancel').click();
  await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  answer(new Uint8ClampedArray(4));
  await new Promise(r => setTimeout(r, 0));
  expect([store.mock.calls.length, composed.length]).toEqual([0, 0]);
});

test('a failed save is said, and Apply works again', async () => {
  const store = vi.fn(async (_: File) => {}).mockRejectedValueOnce(new Error('offline'));
  const { closed } = open({ store });
  await found();
  button('apply').click();
  await vi.waitFor(() => expect(said()).toContain('offline'));
  expect(closed).not.toHaveBeenCalled();
  button('apply').click();
  await vi.waitFor(() => expect(closed).toHaveBeenCalled());
});

test('a subject that could not be looked for can be tried again', async () => {
  const find = vi.fn(async (_: ImageBitmap) => new Uint8ClampedArray(4)).mockRejectedValueOnce(new Error('HTTP 503'));
  open({ find });
  await vi.waitFor(() => expect(said()).toContain('HTTP 503'));
  button('retry').click();
  await found();
  expect(find).toHaveBeenCalledTimes(2);
});

test('a stroke is painted where the pointer went, and Undo takes it back', async () => {
  const { composed } = open();
  await found();
  point('pointerdown', 50, 50);
  point('pointermove', 90, 50);
  point('pointerup', 90, 50);
  expect(composed.at(-1)![50 * 200 + 70]).toBe(HINT_KEEP);
  expect(composed.at(-1)![50 * 200 + 190]).toBe(0);
  button('undo').click();
  expect(composed.at(-1)!.some(Boolean)).toBe(false);
  expect(button('undo').disabled).toBe(true);
});

test('a second finger neither paints nor ends the stroke', async () => {
  const { composed } = open();
  await found();
  const before = composed.length;
  point('pointerdown', 30, 50);
  point('pointermove', 180, 50, 2);
  point('pointerup', 180, 50, 2);
  expect(composed.length).toBe(before);
  point('pointerup', 30, 50);
  expect([composed.at(-1)![50 * 200 + 30], composed.at(-1)![50 * 200 + 120]]).toEqual([HINT_KEEP, 0]);
});

test.each([['a button', () => button('apply')], ['the page, as in Safari', () => document.body]])('a key pressed on %s stays out of the editor', async (_, target) => {
  const seen = vi.fn();
  document.addEventListener('keydown', seen);
  open();
  await found();
  (target() as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  document.removeEventListener('keydown', seen);
  expect(seen).not.toHaveBeenCalled();
});
