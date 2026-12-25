// The Remove background dialog: the cut-out over a checkerboard, brushes to bring back or erase what the model got wrong.
import { html, nothing, render } from 'lit-html';
import { w } from '../words';
import { hasHints, HINT_DROP, HINT_KEEP, paintStroke, type HintPlane, type HintValue } from './hints';
import { compose as composeImage, encode as encodeImage, findSubject, outputSize } from './mask';

const PREVIEW_EDGE = 1000; // each stroke cuts the image out again: a full-size photo would lag
const UNDOS = 20;
const THIN = 32; // a thinner stroke on a flat colour is averaged away when the edge is refined

/**
 * Cuts `image` out and hands the file to `store`. Resolves once that is through, or on Cancel (nothing stored).
 * A failure is said in the dialog, which stays.
 */
export function openCutout(o: {
  image: ImageBitmap; store: (file: File) => Promise<void>;
  find?: typeof findSubject; compose?: typeof composeImage; encode?: typeof encodeImage;
}): Promise<void> {
  const { image, find = findSubject, compose = composeImage, encode = encodeImage } = o;
  const dialog = document.body.appendChild(document.createElement('dialog'));
  dialog.className = 'cuelay-cutout';
  dialog.setAttribute('aria-labelledby', 'cutout-title');
  const { width, height } = outputSize(image.width, image.height, PREVIEW_EDGE);
  const canvasAt = () => Object.assign(document.createElement('canvas'), { width, height });
  const original = canvasAt(), strokes = canvasAt();
  original.getContext('2d')?.drawImage(image, 0, 0, width, height);
  strokes.className = 'cutout-strokes';

  let matte: Uint8ClampedArray | undefined, cut: { canvas: HTMLCanvasElement; kept: number } | undefined;
  let hints: HintPlane = { data: new Uint8Array(width * height), w: width, h: height };
  const undo: Uint8Array[] = [];
  let brush: HintValue = HINT_KEEP, size = 48, last: { x: number; y: number } | undefined, finger = 0; // size: on screen, across; finger: the pointer painting
  let comparing = false, storing = false, failed = '';

  const ready = () => !!cut && !storing;
  const status = (): string => {
    if (failed) return failed;
    if (storing) return w('Saving the cut-out…');
    if (!cut) return w('Finding the subject… The first time takes a little longer.');
    if (cut.kept < 0.02) return w('Almost nothing is left. Paint with Restore over what to keep.');
    if (cut.kept > 0.98) return w('No background was found. Paint with Erase over what to remove.');
    return w('Paint over anything it got wrong. The original picture is kept.');
  };
  const again = (): void => { if (matte) cut = compose(image, matte, hints, PREVIEW_EDGE); draw(); };
  const setHints = (data: Uint8Array): void => { hints = { ...hints, data }; again(); };

  /** Where the pointer is on the picture, and how many of its pixels one on screen is. */
  const at = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), k = width / (r.width || width);
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k };
  };
  const paint = (e: PointerEvent): void => {
    const p = at(e), from = last ?? p, r = (size / 2) * p.k;
    paintStroke(hints.data, width, height, from.x, from.y, p.x, p.y, r, brush);
    last = p;
    const ctx = strokes.getContext('2d');
    if (!ctx) return;
    Object.assign(ctx, { strokeStyle: brush === HINT_KEEP ? 'rgb(80 200 120 / .6)' : 'rgb(240 80 80 / .6)', lineWidth: r * 2, lineCap: 'round' });
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const down = (e: PointerEvent): void => {
    if (!ready() || last || e.button !== 0) return;
    e.preventDefault();
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* synthetic pointers can't be captured */ }
    finger = e.pointerId; // a palm or a second finger neither paints nor ends the stroke
    undo.push(hints.data.slice());
    if (undo.length > UNDOS) undo.shift();
    paint(e);
  };
  const up = (e: PointerEvent): void => {
    if (!last || e.pointerId !== finger) return;
    last = undefined;
    strokes.getContext('2d')?.clearRect(0, 0, width, height);
    again();
  };
  /** The brush's size, shown round the pointer. */
  const move = (e: PointerEvent): void => {
    if (last && e.pointerId !== finger) return;
    const ring = dialog.querySelector<HTMLElement>('.cutout-ring')!, r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    ring.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${size}px;height:${size}px`;
    if (last) paint(e);
  };
  const compare = (on: boolean) => (): void => { if (comparing !== on) { comparing = on; draw(); } };

  async function search(): Promise<void> {
    failed = '';
    draw();
    try {
      matte = await find(image);
      if (dialog.open) again();
    } catch (e) {
      failed = w("Couldn't find the subject: {why}", { why: e instanceof Error ? e.message : String(e) });
      if (dialog.open) draw();
    }
  }
  async function apply(): Promise<void> {
    if (!ready()) return;
    storing = true;
    failed = '';
    draw();
    try {
      await new Promise(r => setTimeout(r, 30)); // the full-size cut holds the page: what it is doing shows first
      await o.store(await encode(compose(image, matte!, hints).canvas));
      dialog.close();
    } catch (e) {
      failed = w("Couldn't save the cut-out: {why}", { why: e instanceof Error ? e.message : String(e) });
    } finally {
      storing = false;
      if (dialog.open) draw();
    }
  }

  function draw(): void {
    const tool = (v: HintValue, action: string, label: string) => html`
      <button type="button" data-action=${action} aria-pressed=${brush === v} ?disabled=${!ready()} @click=${() => { brush = v; draw(); }}>${label}</button>`;
    render(html`
      <h2 id="cutout-title">${w('Remove background')}</h2>
      <div class="cutout-picture" ?data-ready=${ready()} style="aspect-ratio:${width}/${height};--shape:${width / height}"
        @pointerdown=${down} @pointermove=${move} @pointerup=${up} @pointercancel=${up}>
        ${cut && !comparing ? cut.canvas : original}${strokes}<i class="cutout-ring"></i>
      </div>
      <p role="status" ?data-failed=${!!failed}>${status()}</p>
      <div class="cutout-tools">
        ${tool(HINT_KEEP, 'cutout-restore', w('Restore'))}
        ${tool(HINT_DROP, 'cutout-erase', w('Erase'))}
        <label>${w('Brush size')} <input type="range" data-field="cutout-size" min=${THIN} max="160" .value=${String(size)} ?disabled=${!ready()}
          @input=${(e: Event) => { size = Number((e.target as HTMLInputElement).value); }}></label>
        <button type="button" data-action="cutout-undo" ?disabled=${!ready() || !undo.length} @click=${() => setHints(undo.pop()!)}>${w('Undo')}</button>
        <button type="button" data-action="cutout-reset" ?disabled=${!ready() || !hasHints(hints.data)}
          @click=${() => { undo.length = 0; setHints(new Uint8Array(width * height)); }}>${w('Start over')}</button>
      </div>
      <div class="cutout-actions">
        <button type="button" data-action="cutout-compare" ?disabled=${!ready()} @pointerdown=${compare(true)} @pointerup=${compare(false)} @pointerleave=${compare(false)} @pointercancel=${compare(false)}
          @keydown=${(e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') compare(true)(); }} @keyup=${compare(false)} @blur=${compare(false)}>${w('Hold to see the original')}</button>
        ${failed && !matte ? html`<button type="button" data-action="cutout-retry" @click=${search}>${w('Try again')}</button>` : nothing}
        <button type="button" data-action="cutout-cancel" ?disabled=${storing} @click=${() => dialog.close()}>${w('Cancel')}</button>
        <button type="button" data-action="cutout-apply" class="primary" ?disabled=${!ready()} @click=${apply}>${w('Apply')}</button>
      </div>`, dialog);
  }

  dialog.addEventListener('keydown', e => e.stopPropagation()); // the editor's shortcuts (Delete, undo, arrows) are for the layer behind
  const keys = (e: KeyboardEvent): void => {
    if (!dialog.contains(e.target as Node)) e.stopPropagation(); // Safari: a clicked button takes no focus, so keys go to the page
    if (storing && e.key === 'Escape') e.preventDefault(); // Chrome lets a second Escape past `cancel`
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (ready() && !last && undo.length) setHints(undo.pop()!);
    }
  };
  window.addEventListener('keydown', keys, true);
  dialog.addEventListener('cancel', e => { if (storing) e.preventDefault(); });
  return new Promise(resolve => {
    dialog.addEventListener('close', () => { window.removeEventListener('keydown', keys, true); dialog.remove(); resolve(); }, { once: true });
    draw();
    dialog.showModal();
    void search();
  });
}
