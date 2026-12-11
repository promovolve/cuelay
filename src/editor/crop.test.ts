// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mountCrop, resizeCrop, toPixels } from './crop';

const bounds = { x: 100, y: 50, width: 200, height: 100 };
const start = { x: 120, y: 60, width: 50, height: 40 };

describe('resizeCrop', () => {
  it("'move' keeps the size and stays inside", () => {
    expect(resizeCrop(start, 'move', 500, -500, bounds)).toEqual({ x: 250, y: 50, width: 50, height: 40 });
  });
  it("'se' grows to the image edge, no further", () => {
    expect(resizeCrop(start, 'se', 1000, 1000, bounds)).toEqual({ x: 120, y: 60, width: 180, height: 90 });
  });
  it("'nw' moves the top-left corner, clamped", () => {
    expect(resizeCrop(start, 'nw', -1000, -1000, bounds)).toEqual({ x: 100, y: 50, width: 70, height: 50 });
  });
  it('an image smaller than MIN_SIZE keeps the box inside it', () => {
    const tiny = { x: 10, y: 10, width: 5, height: 5 };
    expect(resizeCrop(tiny, 'e', -100, 0, tiny)).toEqual(tiny);
    expect(resizeCrop(tiny, 'nw', 100, 100, tiny)).toEqual(tiny);
  });
  it('never under MIN_SIZE', () => {
    expect(resizeCrop(start, 'e', -1000, 0, bounds)).toMatchObject({ x: 120, width: 8 });
    expect(resizeCrop(start, 'n', 0, 1000, bounds)).toMatchObject({ y: 92, height: 8 });
  });
});

describe('toPixels', () => {
  it('scales from shown to the image', () => {
    expect(toPixels({ x: 150, y: 75, width: 100, height: 50 }, bounds, { width: 400, height: 200 })).toEqual({ x: 100, y: 50, width: 200, height: 100 });
  });
  it('rounds, stays inside, at least 1×1', () => {
    expect(toPixels({ x: 299.9, y: 149.9, width: 0.05, height: 0.05 }, bounds, { width: 20, height: 10 })).toEqual({ x: 19, y: 9, width: 1, height: 1 });
  });
});

describe('mountCrop', () => {
  const shown = { x: 100, y: 50, width: 200, height: 100 };
  let parent: HTMLElement;
  afterEach(() => parent.remove());
  const open = (scale = 1, at = shown, frame = { width: 640, height: 360 }) => {
    parent = document.createElement('div');
    document.body.append(parent);
    return mountCrop(parent, { url: 'blob:x', shown: at, frame, scale: () => scale });
  };
  const fire = (target: Element, type: string, x: number, y: number) =>
    target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0 }));
  const drag = (target: Element, dx: number, dy: number) => {
    fire(target, 'pointerdown', 500, 500); fire(target, 'pointermove', 500 + dx, 500 + dy); fire(target, 'pointerup', 500 + dx, 500 + dy);
  };
  const q = (s: string) => parent.querySelector<HTMLElement>(s)!;
  const press = (action: string) => q(`[data-action="${action}"]`).click();
  const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k }));

  it('the box starts as the whole image', () => {
    void open();
    const s = q('.cuelay-crop-box').style;
    expect([s.left, s.top, s.width, s.height]).toEqual(['100px', '50px', '200px', '100px']);
    expect(q('.cuelay-crop img').getAttribute('src')).toBe('blob:x');
  });
  it('Done resolves the box', async () => {
    const r = open();
    drag(q('[data-handle="se"]'), -100, -50);
    press('crop-done');
    expect(await r).toEqual({ x: 100, y: 50, width: 100, height: 50 });
    expect(parent.querySelector('.cuelay-crop')).toBeNull();
  });
  it('drag at 2× zoom moves half as far', async () => {
    const r = open(2);
    drag(q('[data-handle="se"]'), -200, -100);
    drag(q('.cuelay-crop-box'), 40, 20);
    press('crop-done');
    expect(await r).toEqual({ x: 120, y: 60, width: 100, height: 50 });
  });
  it("Use whole resolves 'whole'", async () => { const r = open(); press('crop-whole'); expect(await r).toBe('whole'); });
  it('Cancel resolves null', async () => { const r = open(); press('crop-cancel'); expect(await r).toBeNull(); });
  it('Esc resolves null', async () => { const r = open(); key('Escape'); expect(await r).toBeNull(); });
  it('Enter with focus on Cancel is Cancel, not Done', async () => {
    const r = open();
    q('[data-action="crop-cancel"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    press('crop-cancel');
    expect(await r).toBeNull();
  });
  it('Esc with focus on a button cancels', async () => {
    const r = open();
    q('[data-action="crop-whole"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await r).toBeNull();
  });
  it('Enter in an input does not finish the crop', async () => {
    const r = open();
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input.remove();
    let done = false;
    void r.then(() => { done = true; });
    await new Promise(x => setTimeout(x, 0));
    expect(done).toBe(false);
    press('crop-cancel');
  });
  it('the buttons sit below the image when there is room', () => {
    void open();
    expect(q('.cuelay-crop-bar').style.top).toBe('150px');
  });
  it("the buttons sit inside the image's bottom edge when the image reaches the frame's bottom", () => {
    void open(1, { x: 0, y: 0, width: 640, height: 360 });
    const s = q('.cuelay-crop-bar').style;
    expect([s.top, s.bottom]).toEqual(['', '0px']);
  });
  it('Enter resolves the box', async () => { const r = open(); key('Enter'); expect(await r).toEqual(shown); });
  it('a press inside does not reach the parent', () => {
    void open();
    let seen = 0;
    parent.addEventListener('pointerdown', () => seen++);
    fire(q('.cuelay-crop-box'), 'pointerdown', 150, 80);
    expect(seen).toBe(0);
  });
});
