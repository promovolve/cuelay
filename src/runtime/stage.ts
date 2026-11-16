// The one renderer, shared by the overlay and (plan 4) the editor canvas. Knows nothing about SIMID.
// Every creative string goes through textContent or a style property; nothing is parsed as HTML.
import type { Creative, Layer, TextStyle } from '../creative/creative';
import { boxCss } from './layout';
import { layerPhase, type Phase } from './timing';

const POSES: Record<string, [enter: string, exit: string]> = {
  fade: ['opacity:0', 'opacity:0'],
  'slide-up': ['opacity:0;transform:translateY(20px)', 'opacity:0;transform:translateY(-20px)'],
  'slide-down': ['opacity:0;transform:translateY(-20px)', 'opacity:0;transform:translateY(20px)'],
  'slide-left': ['opacity:0;transform:translateX(20px)', 'opacity:0;transform:translateX(-20px)'],
  'slide-right': ['opacity:0;transform:translateX(-20px)', 'opacity:0;transform:translateX(20px)'],
  pop: ['opacity:0;transform:scale(.8)', 'opacity:0;transform:scale(.8)'],
};
const L = '.cuelay-layer';
const HIDDEN = `${L}[data-phase=before],${L}[data-phase=after]`;

/** Layers are hidden in `before` (enter preset's pose) and `after` (exit preset's pose), 300 ms. */
export const STAGE_CSS = [
  '.cuelay-stage{position:absolute;inset:0;overflow:hidden;pointer-events:none}',
  `${L}{position:absolute;box-sizing:border-box;pointer-events:auto;transition:opacity .3s,transform .3s,visibility 0s}`,
  `${L}[data-click]{cursor:pointer}`,
  `${HIDDEN}{visibility:hidden;pointer-events:none;transition:opacity .3s,transform .3s,visibility 0s .3s}`,
  `${L}[data-phase=before][data-enter=none],${L}[data-phase=after][data-exit=none]{transition:none}`,
  ...Object.entries(POSES).flatMap(([name, [enter, exit]]) => [
    `${L}[data-phase=before][data-enter=${name}]{${enter}}`,
    `${L}[data-phase=after][data-exit=${name}]{${exit}}`,
  ]),
  '.cuelay-inner{width:100%;height:100%;box-sizing:border-box;overflow:hidden}',
  '.cuelay-card{display:flex;flex-direction:column;gap:8px;padding:12px}',
  '.cuelay-card p{margin:0}',
  '.cuelay-card button{font:inherit;border:0;padding:8px 12px;cursor:pointer}',
  '.cuelay-card .cuelay-skip{background:none;color:inherit;opacity:.8;text-decoration:underline;padding:4px 8px;align-self:center}',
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
};

function applyText(el: HTMLElement, s: TextStyle): void {
  Object.assign(el.style, {
    fontFamily: s.family, fontSize: `${s.size}px`, fontWeight: String(s.weight),
    color: s.color, textAlign: s.align, lineHeight: String(s.lineHeight),
  });
}

export class Stage {
  private readonly container: HTMLElement;
  private readonly sheet: HTMLStyleElement;
  private readonly els = new Map<string, HTMLElement>();
  private readonly phases = new Map<string, Phase>();
  private readonly dismissed = new Set<string>();
  /** `p` is the last progress written (0 at in, 1 at out). */
  private readonly marquees: { span: HTMLElement; in: number; out: number; p: number }[] = [];

  constructor(private readonly creative: Creative, root: HTMLElement, private readonly handlers: StageHandlers = {}) {
    this.sheet = document.createElement('style');
    // JSON.stringify quotes and escapes, so a family or src can't break out of the CSS string.
    const faces = creative.fonts.map(f => `@font-face{font-family:${JSON.stringify(f.family)};src:url(${JSON.stringify(f.src)})${f.weights ? `;font-weight:${f.weights[0]} ${f.weights[1]}` : ''}}`);
    this.sheet.textContent = [STAGE_CSS, ...faces].join('\n');
    document.head.appendChild(this.sheet);
    this.container = document.createElement('div');
    this.container.className = 'cuelay-stage';
    for (const layer of creative.layers) this.container.appendChild(this.renderLayer(layer));
    root.appendChild(this.container);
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
      const phase = this.dismissed.has(layer.id) ? 'after' : layerPhase(layer, t, eventPhase);
      if (this.phases.get(layer.id) === phase) continue;
      this.phases.set(layer.id, phase);
      this.els.get(layer.id)!.dataset.phase = phase;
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
    this.els.clear();
  }

  private on(layer: Layer): boolean { return this.phases.get(layer.id) === 'on'; }

  private renderLayer(layer: Layer): HTMLElement {
    const outer = document.createElement('div');
    outer.className = 'cuelay-layer';
    Object.assign(outer.dataset, { layer: layer.id, enter: layer.enter, exit: layer.exit, phase: 'before' });
    Object.assign(outer.style, boxCss(layer.box, this.creative.frame));
    this.phases.set(layer.id, 'before');
    this.els.set(layer.id, outer);
    if (layer.click) {
      outer.dataset.click = '';
      outer.setAttribute('role', 'link');
      outer.tabIndex = 0;
      outer.addEventListener('keydown', e => { if (e.key === 'Enter') outer.click(); });
      outer.addEventListener('click', e => { if (this.on(layer)) this.handlers.click?.(layer, e); });
    }

    const inner = outer.appendChild(document.createElement('div'));
    inner.className = 'cuelay-inner';
    const s = layer.style;
    if (s.fill !== undefined) inner.style.background = s.fill;
    if (s.radius !== undefined) inner.style.borderRadius = `${s.radius}px`;
    if (s.borderWidth !== undefined) inner.style.border = `${s.borderWidth}px solid ${s.borderColor ?? 'currentColor'}`;
    if (s.opacity !== undefined) inner.style.opacity = String(s.opacity);

    const c = layer.content;
    switch (c.kind) {
      case 'text':
        applyText(inner, c.style);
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
        Object.assign(img.style, { width: '100%', height: '100%', objectFit: c.fit, display: 'block' });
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
          else Object.assign(b.style, { background: c.choice.fill, color: c.choice.color, borderRadius: `${c.choice.radius}px` });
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
