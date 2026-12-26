// The one renderer, shared by the overlay and (plan 4) the editor canvas. Knows nothing about SIMID.
// Every creative string goes through textContent or a style property; nothing is parsed as HTML.
import { FROM, offFrame, TO, type BandLayout, type BandPiece, type BoxStyle, type Creative, type Layer, type Pin, type TextStyle } from '../creative/creative';
import { bandRect, videoFrac } from '../creative/bands';
import { boxCss, u } from './layout';
import { clickUrl, renderQrLayer } from './qr';
import { shapeSvg } from './shape';
import { layerPhase, type Phase, type Shrink } from './timing';

const POSES: Record<string, [enter: string, exit: string]> = {
  fade: ['opacity:0', 'opacity:0'],
  // The layer's from and to points (Stage sets them), faded only where it would be seen.
  // translate and scale, not transform: they compose with a layer's rotate, so a slide still travels across the frame.
  slide: ['opacity:var(--cuelay-fa);translate:var(--cuelay-fx) var(--cuelay-fy)', 'opacity:var(--cuelay-ta);translate:var(--cuelay-tx) var(--cuelay-ty)'],
  pop: ['opacity:0;scale:.8', 'opacity:0;scale:.8'],
  // Promovolve's: rise floats away as it leaves; stamp is a hanko press, arriving large and settling.
  rise: ['opacity:var(--cuelay-fa);translate:var(--cuelay-fx) var(--cuelay-fy);scale:.96', 'opacity:var(--cuelay-ta);translate:var(--cuelay-tx) var(--cuelay-ty);scale:.96'],
  stamp: ['opacity:0;scale:1.18', 'opacity:0;scale:1.18'],
};
/** An entrance's curve, where it isn't the plain ease: the curve of the style a transition goes to is the one used. */
const ENTER_CURVES: Record<string, string> = { pop: 'cubic-bezier(.34,1.56,.64,1)', stamp: 'cubic-bezier(.5,0,.2,1)' };
const L = '.cuelay-layer';
const HIDDEN = `${L}[data-phase=before],${L}[data-phase=after]`;

const TRANSITION_S = 0.3; // a layer's enter and exit, unless it sets its own
/** Each picture's shape (width over height) by its src, once loaded: a Stage drawn again sizes it at once. */
const ratios = new Map<string, number>();
/** A picture's shape (width over height), once a Stage has loaded it from `url`. */
export const pictureShape = (url: string): number | undefined => ratios.get(url);

/** Layers are hidden in `before` (enter preset's pose) and `after` (exit preset's pose), over the layer's
 *  --cuelay-t: set on every layer, so one in a band never takes the band's. */
export const STAGE_CSS = [
  // ponytail: container units (the bands' content) need Chrome 105 / Safari 16; an older CTV browser squeezes the content to the band. Upgrade path: px from a ResizeObserver.
  '.cuelay-stage{position:absolute;inset:0;overflow:hidden;pointer-events:none;container-type:size}',
  `${L}[data-band],${L}[data-holds]{overflow:hidden}`,
  // The fill of a layer holding others, under them (its own stacking context), with the opacity alone.
  `${L}[data-fill]{isolation:isolate}`,
  `${L}[data-fill]::before{content:'';position:absolute;inset:0;z-index:-1;background:var(--cuelay-fill);opacity:var(--cuelay-fo,1);border-radius:inherit}`,
  '.cuelay-l{position:absolute;inset:0;pointer-events:none}',
  `${L}[data-band]>.cuelay-inner{position:absolute;width:auto;height:auto}`,
  `${L}{position:absolute;box-sizing:border-box;pointer-events:auto;transition:opacity var(--cuelay-t,.3s),translate var(--cuelay-t,.3s),scale var(--cuelay-t,.3s),visibility 0s}`,
  `${L}[data-click]{cursor:pointer}`,
  `${HIDDEN}{visibility:hidden;pointer-events:none;transition:opacity var(--cuelay-t,.3s),translate var(--cuelay-t,.3s),scale var(--cuelay-t,.3s),visibility 0s var(--cuelay-t,.3s)}`,
  `${L}[data-phase=before][data-enter=none],${L}[data-phase=after][data-exit=none]{transition:none}`,
  ...Object.entries(POSES).flatMap(([name, [enter, exit]]) => [
    `${L}[data-phase=before][data-enter=${name}]{${enter}}`,
    `${L}[data-phase=after][data-exit=${name}]{${exit}}`,
  ]),
  ...Object.entries(ENTER_CURVES).map(([name, curve]) => `${L}[data-phase=on][data-enter=${name}]{transition-timing-function:${curve}}`),
  // pre-wrap: a typed line break is a line break (a marquee's span stays nowrap)
  '.cuelay-inner{width:100%;height:100%;box-sizing:border-box;overflow:hidden;white-space:pre-wrap}',
  '.cuelay-inner>img{width:100%;height:100%;display:block}',
  // A contained picture, its shape (--r, width over height) known: sized to it, centred in the frame, with the frame's corners.
  '.cuelay-inner[style*="--r"]{container-type:size;display:grid;place-items:center}',
  '.cuelay-inner[style*="--r"]>img{width:min(100cqw,calc(100cqh * var(--r)));height:min(100cqh,calc(100cqw / var(--r)));border-radius:inherit}',
  `.cuelay-card{display:flex;flex-direction:column;gap:${u(8)};padding:${u(12)}}`,
  '.cuelay-card p{margin:0}',
  `.cuelay-card button{font:inherit;border:0;padding:${u(8)} ${u(12)};cursor:pointer}`,
  `.cuelay-card .cuelay-skip{background:none;color:inherit;opacity:.8;text-decoration:underline;padding:${u(4)} ${u(8)};align-self:center}`,
  // A thanked card shows only its thank-you, faded in where the question was.
  '.cuelay-thanks{display:none}',
  '.cuelay-card[data-thanks]{justify-content:center}',
  '.cuelay-card[data-thanks]>:not(.cuelay-thanks){display:none}',
  '.cuelay-card[data-thanks]>.cuelay-thanks{display:block;animation:cuelay-thanks .3s ease-out}',
  '@keyframes cuelay-thanks{from{opacity:0;transform:scale(.96)}}',
  '.cuelay-marquee{position:relative}',
  '.cuelay-marquee>span{position:absolute;top:0;height:100%;display:flex;align-items:center;white-space:nowrap}',
].join('\n');

export type StageHandlers = {
  click?: (layer: Layer, e: MouseEvent) => void;
  answer?: (layer: Layer, choice: number | 'skip') => void;
  log?: (line: string) => void;
};

/** A fraction as a percentage number, without float dust (0.2 → 20, not 19.999999999999996). */
const pct = (f: number): number => Math.round(f * 1e6) / 1e4;

/** The pin of what is in a box, from its box's: only a box that stretches stretches what is in it. */
const stretch = (p: Pin): Pin => (p === 'scale' || p === 'both' ? p : 'start');

/** An outline's width in em, at most a fifth of the type (which may have been made smaller since): wider, letters run together. */
const outlineEm = (s: TextStyle): number => Math.min(0.2, (s.outlineWidth ?? 0) / s.size);
/**
 * An outline as a text-shadow: the letters again all round (and half way, so no gap opens beside a thin stroke), under
 * themselves. Not text-stroke: Chrome spikes its corners, and before 123 draws it over the letters. In em: it scales with the type.
 */
export const outlineCss = (s: TextStyle): string => {
  const r = outlineEm(s);
  const ring = (n: number, r: number) => Array.from({ length: n }, (_, i) => [Math.cos, Math.sin].map(f => `${+(f((i * 2 * Math.PI) / n) * r).toFixed(4)}em`).join(' ') + ` 0 ${s.outlineColor ?? '#000000'}`);
  return r ? [...ring(32, r), ...ring(8, r / 2)].join(',') : '';
};

/** A shadow of what is seen (letters, a cut-out's edge, a box), straight down the frame however the layer is turned. */
const shadowCss = ({ shadow: n = 0, shadowColor }: BoxStyle, rotate = 0): string => {
  const a = (rotate * Math.PI) / 180, down = (f: number) => u(+((f * n) / 2).toFixed(2));
  return `drop-shadow(${down(Math.sin(a))} ${down(Math.cos(a))} ${u(n)} ${shadowColor ?? '#000000'})`;
};

function applyText(el: HTMLElement, s: TextStyle): void {
  Object.assign(el.style, {
    fontFamily: s.family, fontSize: u(s.size), fontWeight: String(s.weight),
    color: s.color, textAlign: s.align, lineHeight: String(s.lineHeight), textShadow: outlineCss(s),
  });
}

export class Stage {
  private readonly container: HTMLElement;
  private readonly sheet: HTMLStyleElement;
  private scoped: HTMLStyleElement | undefined;
  private readonly els = new Map<string, HTMLElement>();
  private readonly phases = new Map<string, Phase>();
  private readonly dismissed = new Set<string>();
  /** The video's recorded scale per shrink id (absent = 1). */
  private readonly scales = new Map<string, number>();
  /** Per shrink, the full-frame holder of the layers seen through its L, cut to the L. */
  private readonly holders = new Map<string, HTMLElement>();
  private readonly bands = new Map<string, { piece: BandPiece; layout: BandLayout; shrink: Shrink }>();
  /** `p` is the last progress written (0 at in, 1 at out). */
  private readonly marquees: { span: HTMLElement; in: number; out: number; p: number }[] = [];

  constructor(private readonly creative: Creative, root: HTMLElement, private readonly handlers: StageHandlers = {}, private readonly opts: { clickThrough?: string; qr?: string; click?: string } = {}) {
    this.sheet = document.createElement('style');
    // JSON.stringify quotes and escapes, so a family or src can't break out of the CSS string.
    const faces = creative.fonts.map(f => `@font-face{font-family:${JSON.stringify(f.family)};src:url(${JSON.stringify(f.src)})${f.weights ? `;font-weight:${f.weights[0]} ${f.weights[1]}` : ''}}`);
    this.sheet.textContent = [STAGE_CSS, ...faces].join('\n');
    document.head.appendChild(this.sheet);
    // Drawn in a shadow root (<cuelay-video>), the rules must be in it too; @font-face only works in the document.
    const scope = root.getRootNode();
    if (typeof ShadowRoot !== 'undefined' && scope instanceof ShadowRoot) this.scoped = scope.appendChild(this.sheet.cloneNode(true) as HTMLStyleElement);
    this.container = document.createElement('div');
    this.container.className = 'cuelay-stage';
    // One design pixel in this player: the frame fitted inside the stage. 1px at the design size, so a 640×360
    // design on a 361×203 player draws everything at 0.56 (IMA on iPhone), and pins only decide the spare space.
    this.container.style.setProperty('--u', `min(calc(100cqw / ${creative.frame.width}), calc(100cqh / ${creative.frame.height}))`);
    // What is in a band goes inside it (after the bands exist, whatever the array order); one whose band is not in this creative is not drawn.
    for (const layer of creative.layers) if (!layer.inBand && !layer.inBox) (layer.throughL ? this.holder(layer) : this.container).appendChild(this.renderLayer(layer));
    // What is in a box goes inside it too, which clips it (with its radius) and shows, hides and moves it.
    for (const layer of creative.layers) {
      const host = layer.inBand && this.bands.has(layer.inBand) ? layer.inBand : layer.inBox && this.els.has(layer.inBox) ? layer.inBox : '';
      if (host) this.els.get(host)!.querySelector('.cuelay-inner')!.appendChild(this.renderLayer(layer));
    }
    root.appendChild(this.container);
  }

  /** Records the video's scale for a shrink and restyles its bands at once; phases follow on the next `update`. */
  video(shrinkId: string, scale: number): void {
    this.scales.set(shrinkId, scale);
    for (const l of this.creative.layers) {
      const b = this.bands.get(l.id);
      if (b?.shrink.id !== shrinkId) continue;
      const r = bandRect(b.piece, b.layout, b.shrink.corner, scale);
      // Percent edges fall between pixels, so two bands that meet each half-paint the edge pixel and the
      // background shows as a hairline. The side band (unless full height) reaches 1px further from the video
      // vertically, the bottom band (unless full width) horizontally: under its neighbour, never over the video.
      const c = b.shrink.corner;
      const grow = (b.piece === 'vertical' && r.h < 1) ? 'y' : (b.piece === 'horizontal' && r.w < 1) ? 'x' : '';
      const edge = (at: number, size: number, far: boolean): [string, string] => grow && scale < 1
        ? [far ? `${pct(at)}%` : `calc(${pct(at)}% - 1px)`, `calc(${pct(size)}% + 1px)`]
        : [`${pct(at)}%`, `${pct(size)}%`];
      const [left, width] = grow === 'x' ? edge(r.x, r.w, c.endsWith('left')) : [`${pct(r.x)}%`, `${pct(r.w)}%`];
      const [top, height] = grow === 'y' ? edge(r.y, r.h, c.startsWith('top')) : [`${pct(r.y)}%`, `${pct(r.h)}%`];
      Object.assign(this.els.get(l.id)!.style, { left, top, width, height });
    }
    const h = this.holders.get(shrinkId), e = this.creative.events.find(x => x.id === shrinkId);
    if (h && e?.type === 'shrink') {
      // The frame, then the video as a hole (evenodd): only the L is seen, and pressed.
      const v = videoFrac(e.corner, scale), x = pct(v.x), y = pct(v.y), x2 = pct(v.x + v.w), y2 = pct(v.y + v.h);
      h.style.clipPath = `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${x}% ${y}%,${x2}% ${y}%,${x2}% ${y2}%,${x}% ${y2}%,${x}% ${y}%)`;
    }
  }

  /** The holder of the layers seen through this layer's shrink's L: made where the first of them is drawn, which
   *  withLayers keeps right above the bands; cut away whole until the player grants a size. */
  private holder(layer: Layer): HTMLElement {
    const id = (layer.timing as { event: string }).event;
    let h = this.holders.get(id);
    if (!h) {
      h = this.container.appendChild(document.createElement('div'));
      h.className = 'cuelay-l';
      h.dataset.shrink = id;
      h.style.clipPath = 'inset(50%)';
      this.holders.set(id, h);
    }
    return h;
  }

  update(t: number, eventPhase: (id: string) => Phase): void {
    // A marquee's position is a function of t alone: percentages of the band and of the text, nothing measured.
    for (const m of this.marquees) {
      const p = Math.round(Math.min(1, Math.max(0, (t - m.in) / (m.out - m.in))) * 1e4) / 1e4;
      if (p === m.p) continue;
      m.p = p;
      m.span.style.left = `${100 - 100 * p}%`;
      m.span.style.transform = `translateX(${p ? -100 * p : 0}%)`;
    }
    for (const layer of this.creative.layers) {
      if (!this.els.has(layer.id)) continue;
      const b = this.bands.get(layer.inBand ?? layer.id);
      // A band, what is in it and what is seen through the L are on while the video is smaller.
      const sh = b?.shrink.id ?? (layer.throughL ? (layer.timing as { event: string }).event : undefined);
      // A band is on while the video is shrunk; whole again (or never granted) it is before the shrink, after otherwise.
      // One lasting to the video's end leaves its transition early: after the end there is no video to see its exit on.
      const toEnd = !('event' in layer.timing) && layer.exit !== 'none' && layer.timing.out >= this.creative.duration;
      const phase = layer.inBox ? 'on' // its box shows and hides it
        : this.dismissed.has(layer.id) || (toEnd && t >= this.creative.duration - (layer.transition ?? TRANSITION_S)) ? 'after'
        : !sh ? this.settled(layer, layerPhase(layer, t, eventPhase))
        : (this.scales.get(sh) ?? 1) < 1 ? 'on'
        : eventPhase(sh) === 'before' ? 'before' : 'after';
      const was = this.phases.get(layer.id);
      if (was === phase) continue;
      this.phases.set(layer.id, phase);
      const el = this.els.get(layer.id)!;
      if (was === 'after' && phase === 'on') {
        // Shown again (a second scan): jump to the enter pose unanimated, so it enters as it did the first time.
        el.style.transition = 'none';
        el.dataset.phase = 'before';
        void el.offsetWidth;
        el.style.transition = '';
      }
      el.dataset.phase = phase;
    }
  }

  /** Turns a card to its thank-you (`on` false turns it back, for the editor); a thanked card answers nothing more. */
  thank(layerId: string, on = true): void {
    this.els.get(layerId)?.querySelector('.cuelay-card')?.toggleAttribute('data-thanks', on);
  }

  dismiss(layerId: string): void {
    this.dismissed.add(layerId);
    this.phases.set(layerId, 'after');
    const el = this.els.get(layerId);
    if (el) el.dataset.phase = 'after';
  }

  destroy(): void {
    this.container.remove();
    this.sheet.remove();
    this.scoped?.remove();
    this.els.clear();
  }

  /** Shown with a squeezeback whose video is still on its way down: it enters once the video is at its size. With no
   *  size granted (a player that won't shrink it) nothing is held. Its way back is after the window: the layer has left. */
  private settled(layer: Layer, phase: Phase): Phase {
    const e = phase === 'on' && 'event' in layer.timing ? this.creative.events.find(x => x.id === (layer.timing as { event: string }).event) : undefined;
    if (e?.type !== 'shrink') return phase;
    // Held only while the video is on its way down: whole (bands report 1, or the player refused or halted) is not.
    const s = this.scales.get(e.id) ?? e.scale;
    return s < 1 && s > e.scale + 1e-6 ? 'before' : phase;
  }

  /** What is in a box is on while its box is. */
  private on(layer: Layer): boolean { return this.phases.get(layer.inBox ?? layer.id) === 'on'; }

  private renderLayer(layer: Layer): HTMLElement {
    const outer = document.createElement('div');
    outer.className = 'cuelay-layer';
    // What is in a box is always on, with no entrance or exit of its own: its box's are the card's.
    const held = layer.inBox ? 'none' : '';
    // What is seen through the L has none either: the L uncovers it.
    const none = held || (layer.throughL ? 'none' : '');
    Object.assign(outer.dataset, { layer: layer.id, enter: none || layer.enter, exit: none || layer.exit, phase: held ? 'on' : 'before' });
    outer.style.setProperty('--cuelay-t', `${layer.transition ?? TRANSITION_S}s`);
    for (const [k, d] of [['f', layer.from ?? FROM], ['t', layer.to ?? TO]] as const) {
      outer.style.setProperty(`--cuelay-${k}x`, u(d.x));
      outer.style.setProperty(`--cuelay-${k}y`, u(d.y));
      outer.style.setProperty(`--cuelay-${k}a`, offFrame(layer.box, d, this.creative.frame, layer.rotate) ? '1' : '0');
    }
    const shrink = layer.band && 'event' in layer.timing
      ? this.creative.events.find((e): e is Shrink => e.id === (layer.timing as { event: string }).event && e.type === 'shrink')
      : undefined;
    const band = shrink && layer.band ? { piece: layer.band, layout: shrink.layout ?? 'vertical', shrink } : undefined;
    const host = layer.inBand ? this.bands.get(layer.inBand) : undefined;
    const holder = layer.inBox ? this.creative.layers.find(l => l.id === layer.inBox) : undefined;
    if (band) this.bands.set(layer.id, band);
    // In a box: from the box's corner, in design units, so it moves with the box at every player size; where the box
    // stretches (scale, both) it is pinned the same way, so the card stretches as one. Its own pins are ignored.
    else if (holder) Object.assign(outer.style, boxCss({ ...layer.box, x: layer.box.x - holder.box.x, y: layer.box.y - holder.box.y, h: stretch(holder.box.h), v: stretch(holder.box.v) }, holder.box));
    else if (host) {
      // In a band: % of the band's final rect (a frame-px size), from the band's corner, so it moves with the band.
      const f = bandRect(host.piece, host.layout, host.shrink.corner, host.shrink.scale), fr = this.creative.frame;
      Object.assign(outer.style, boxCss({ ...layer.box, x: layer.box.x - f.x * fr.width, y: layer.box.y - f.y * fr.height }, { width: f.w * fr.width, height: f.h * fr.height }));
    } else Object.assign(outer.style, boxCss(layer.box, this.creative.frame));
    if (layer.rotate) outer.style.rotate = `${layer.rotate}deg`; // about its centre; composes with the presets' translate and scale
    if (layer.style.shadow) outer.style.filter = shadowCss(layer.style, layer.rotate);
    this.phases.set(layer.id, held ? 'on' : 'before');
    this.els.set(layer.id, outer);
    if ((layer.click && !layer.inBox) || layer.content.kind === 'qr') {
      outer.dataset.click = '';
      outer.setAttribute('role', 'link');
      outer.tabIndex = 0;
      // Only Enter on this layer itself: one bubbling up from a layer or button inside a band is theirs.
      outer.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === outer) outer.click(); });
      // A layer in this band bubbles its clicks here: one owned by a clickable layer or a button is not ours.
      outer.addEventListener('click', e => {
        if ((e.target as Element).closest('.cuelay-layer[data-click], button') === outer && this.on(layer)) this.handlers.click?.(layer, e);
      });
    }

    const inner = outer.appendChild(document.createElement('div'));
    inner.className = 'cuelay-inner';
    // A shape draws its own fill and outline: its box has none.
    const s = layer.content.kind === 'shape' ? { opacity: layer.style.opacity } as BoxStyle : layer.style;
    // A band's box style goes on the outer, so the whole band is filled while it grows.
    const boxEl = band ? outer : inner;
    // Holding layers (a box, or a band), its opacity is its fill's only, drawn under them: what is in it stays solid.
    const fillOnly = this.creative.layers.some(l => l.inBox === layer.id || (band && l.inBand === layer.id));
    if (fillOnly && s.fill !== undefined) {
      outer.dataset.fill = '';
      outer.style.setProperty('--cuelay-fill', s.fill);
      if (s.opacity !== undefined) outer.style.setProperty('--cuelay-fo', String(s.opacity));
    } else if (s.fill !== undefined) boxEl.style.background = s.fill;
    if (s.radius !== undefined) boxEl.style.borderRadius = s.radius === 'pill' ? '9999px' : u(s.radius); // a pill: CSS rounds the ends
    // A box holding layers clips them on its outer (their containing block), with its radius.
    if (this.creative.layers.some(l => l.inBox === layer.id)) { outer.dataset.holds = ''; outer.style.borderRadius = boxEl.style.borderRadius; }
    if (s.borderWidth !== undefined) boxEl.style.border = `${u(s.borderWidth)} solid ${s.borderColor ?? 'currentColor'}`;
    if (s.opacity !== undefined && !fillOnly) boxEl.style.opacity = String(s.opacity);
    if (band) {
      outer.dataset.band = band.piece;
      this.video(band.shrink.id, 1);
      // Laid out at the final size, pinned to the edge away from the video's corner on the axis the piece grows along.
      const fin = bandRect(band.piece, band.layout, band.shrink.corner, band.shrink.scale);
      const start = bandRect(band.piece, band.layout, 'top-left', band.shrink.scale);
      const c = band.shrink.corner;
      inner.style.cssText += `;width:${pct(fin.w)}cqw;height:${pct(fin.h)}cqh`;
      const left = c.endsWith('left');
      const top = c.startsWith('top');
      // Far edge when the piece grows along the axis, else the video's corner side.
      inner.style.setProperty((start.x > 0 ? !left : left) ? 'left' : 'right', '0px');
      inner.style.setProperty((start.y > 0 ? !top : top) ? 'top' : 'bottom', '0px');
    }

    const c = layer.content;
    switch (c.kind) {
      case 'text':
        applyText(inner, c.style);
        // Room for the outline of a letter at the box's edge: the text is cut that much outside the box.
        if (c.style.outlineWidth) Object.assign(inner.style, { overflow: 'visible', clipPath: `inset(${-outlineEm(c.style)}em)` });
        inner.textContent = c.text;
        break;
      case 'marquee': {
        inner.classList.add('cuelay-marquee');
        applyText(inner, c.style);
        const span = inner.appendChild(document.createElement('span'));
        span.textContent = c.text;
        if ('in' in layer.timing) this.marquees.push({ span, in: layer.timing.in, out: layer.timing.out, p: -1 });
        break;
      }
      case 'image': {
        const img = inner.appendChild(document.createElement('img'));
        img.alt = layer.name;
        img.src = c.src;
        img.style.objectFit = c.fit;
        // Contained, the picture leaves empty space beside it: once its shape (--r) is known, the stylesheet sizes the img
        // to the picture, centred in the frame, with the frame's corners. Remembered, so a redraw (a drag) is right at once.
        if (c.fit === 'contain') {
          const shape = (r: number) => inner.style.setProperty('--r', String(r));
          const known = ratios.get(c.src);
          if (known) shape(known);
          else img.addEventListener('load', () => {
            const r = img.naturalWidth / img.naturalHeight;
            if (r > 0 && isFinite(r)) shape(ratios.set(c.src, r).get(c.src)!);
          });
        }
        break;
      }
      case 'shape':
        inner.appendChild(shapeSvg(c, layer.style, layer.box));
        break;
      case 'qr': {
        const problem = renderQrLayer(inner, clickUrl(layer, this.opts.clickThrough, this.opts), c.color, c.background, layer.name);
        if (problem) this.handlers.log?.(`qr ${layer.id} not drawn: ${problem}`);
        break;
      }
      case 'card': {
        inner.classList.add('cuelay-card');
        applyText(inner, c.text);
        inner.appendChild(document.createElement('p')).textContent = c.question;
        const button = (label: string, choice: number | 'skip') => {
          const b = inner.appendChild(document.createElement('button'));
          b.type = 'button';
          b.textContent = label;
          // Skip is not an answer: a quiet text button in the card's colour, not a choice.
          if (choice === 'skip') b.className = 'cuelay-skip';
          else Object.assign(b.style, { background: c.choice.fill, color: c.choice.color, borderRadius: u(c.choice.radius) });
          b.addEventListener('click', () => { if (this.on(layer) && !inner.hasAttribute('data-thanks')) this.handlers.answer?.(layer, choice); });
        };
        c.choices.forEach((label, i) => button(label, i));
        if (c.skip !== undefined) button(c.skip, 'skip');
        if (c.thanks !== undefined) {
          const p = inner.appendChild(document.createElement('p'));
          p.className = 'cuelay-thanks';
          p.textContent = c.thanks;
        }
        break;
      }
    }
    return outer;
  }
}
