// The properties panel (§6.1): one layer at a time. Every field commits on `change` (one undo step per
// edit, never per keystroke). A value that is not taken is put back, and the field says why.
import { html, nothing, type TemplateResult } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';
import { live } from 'lit-html/directives/live.js';
import { PRESETS, type Box, type BoxStyle, type Layer, type Pin, type TextStyle } from '../creative/creative';
import type { Project } from '../project/project';
import { isHttpUrl } from '../protocol/messages';
import { setBox, updateLayer } from './actions';
import type { Ui } from './app';
import type { PanelEvents } from './layers-panel';

type Options = readonly (readonly [value: string, label: string])[];
const PINS_H: readonly (readonly [Pin, string])[] = [['start', 'Left'], ['end', 'Right'], ['both', 'Left and right'], ['center', 'Centre'], ['scale', 'Scale']];
const PINS_V: readonly (readonly [Pin, string])[] = [['start', 'Top'], ['end', 'Bottom'], ['both', 'Top and bottom'], ['center', 'Centre'], ['scale', 'Scale']];
const FAMILIES: Options = [['system-ui, sans-serif', 'Sans'], ['Georgia, serif', 'Serif'], ['ui-monospace, monospace', 'Mono']];
const ALIGN: Options = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
const FIT: Options = [['contain', 'Contain'], ['cover', 'Cover'], ['fill', 'Stretch']];
const SAME: Options = PRESETS.map(x => [x, x] as const);
const DEFAULT_FILL = '#2563eb';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const control = (e: Event) => e.target as Control;
/** The message lives on the field's label (editor.css shows it) until the field is edited again. */
function refuse(el: Control, old: string, message: string): void {
  el.value = old;
  el.closest('label')!.dataset.error = message;
  el.setAttribute('aria-invalid', 'true');
}
function accept(el: Control): void {
  delete el.closest('label')!.dataset.error;
  el.removeAttribute('aria-invalid');
}

/** A number field. `apply` commits the value, or returns why it can't be taken. */
function number(name: string, label: string, value: number, o: { min?: number; max?: number; step?: number }, apply: (n: number) => string | void): TemplateResult {
  const change = (e: Event): void => {
    const el = control(e);
    accept(el);
    const n = Number(el.value);
    const problem = el.value.trim() === '' || !Number.isFinite(n) ? 'Enter a number'
      : o.min !== undefined && n < o.min ? `Must be at least ${o.min}`
      : o.max !== undefined && n > o.max ? `Must be at most ${o.max}`
      : apply(n);
    if (problem) refuse(el, String(value), problem);
  };
  return html`<label class="field"><span>${label}</span>
    <input type="number" data-field=${name} step=${o.step ?? 1} .value=${live(String(value))} @change=${change}></label>`;
}

/** `selected` twice: the attribute for the first render, the property so the select follows later changes (undo). */
function select(name: string, label: string, value: string, options: Options, apply: (v: string) => void): TemplateResult {
  return html`<label class="field"><span>${label}</span>
    <select data-field=${name} @change=${(e: Event) => apply(control(e).value)}>
      ${options.map(([v, text]) => html`<option value=${v} ?selected=${v === value} .selected=${v === value}>${text}</option>`)}
    </select></label>`;
}

// ponytail: the colour picker only speaks #rrggbb. A colour written another way in an opened file
// (rgba(), a name) shows as black here and is kept until changed; add an alpha/text field if that matters.
const hex = (c: string): string =>
  /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : /^#[0-9a-f]{3}$/i.test(c) ? `#${[...c.slice(1)].map(x => x + x).join('')}`.toLowerCase() : '#000000';
function color(name: string, label: string, value: string, apply: (v: string) => void): TemplateResult {
  return html`<label class="field"><span>${label}</span>
    <input type="color" data-field=${name} .value=${live(hex(value))} @change=${(e: Event) => apply(control(e).value)}></label>`;
}

const section = (title: string, body: unknown): TemplateResult => html`<section class="props"><h3>${title}</h3>${body}</section>`;

function one(p: Project, l: Layer, on: PanelEvents): TemplateResult {
  const set = (f: (l: Layer) => Layer): void => on.commit(q => updateLayer(q, l.id, f));
  const box = (b: Partial<Box>): void => on.commit(q => setBox(q, l.id, b));
  const style = (s: Partial<BoxStyle>): void => set(x => ({ ...x, style: { ...x.style, ...s } }));
  const text = (s: Partial<TextStyle>): void =>
    set(x => (x.content.kind === 'text' ? { ...x, content: { ...x.content, style: { ...x.content.style, ...s } } } : x));
  const { timing: t, content: c, style: s } = l;

  const clickUrl = (e: Event): void => {
    const el = control(e);
    accept(el);
    const url = el.value.trim();
    if (url && !isHttpUrl(url)) return refuse(el, l.click?.url ?? '', 'Enter an http(s) URL, or leave it empty');
    set(x => ({ ...x, click: url ? { url } : {} }));
  };

  return html`
    <h2 class="props-title"><span>${l.name}</span><small>${c.kind}</small></h2>
    ${section('Position', html`
      <div class="pair">
        ${number('x', 'X', l.box.x, {}, n => box({ x: n }))}
        ${number('y', 'Y', l.box.y, {}, n => box({ y: n }))}
        ${number('width', 'W', l.box.width, {}, n => box({ width: n }))}
        ${number('height', 'H', l.box.height, {}, n => box({ height: n }))}
      </div>`)}
    ${section('Constraints', html`
      ${select('h', 'Horizontal', l.box.h, PINS_H, v => box({ h: v as Pin }))}
      ${select('v', 'Vertical', l.box.v, PINS_V, v => box({ v: v as Pin }))}`)}
    ${section('Timing', html`
      ${'event' in t ? html`<p class="note">Shown by Player event ${t.event}.</p>` : html`
        <div class="pair">
          ${number('in', 'In', t.in, { min: 0, step: 0.1 }, n => (n >= t.out ? 'In must be before Out' : set(x => ({ ...x, timing: { in: n, out: t.out } }))))}
          ${number('out', 'Out', t.out, { min: 0, max: p.creative.duration, step: 0.1 }, n => (n <= t.in ? 'Out must be after In' : set(x => ({ ...x, timing: { in: t.in, out: n } }))))}
        </div>`}
      ${select('enter', 'Enter', l.enter, SAME, v => set(x => ({ ...x, enter: v as Layer['enter'] })))}
      ${select('exit', 'Exit', l.exit, SAME, v => set(x => ({ ...x, exit: v as Layer['exit'] })))}`)}
    ${c.kind === 'text' ? section('Text', html`
      <label class="field stack"><span>Text</span>
        <textarea data-field="text" rows="3" .value=${live(c.text)}
          @change=${(e: Event) => { const v = control(e).value; set(x => (x.content.kind === 'text' ? { ...x, content: { ...x.content, text: v } } : x)); }}></textarea></label>
      ${select('family', 'Font', c.style.family, FAMILIES.some(([v]) => v === c.style.family) ? FAMILIES : [...FAMILIES, [c.style.family, c.style.family]], v => text({ family: v }))}
      <div class="pair">
        ${number('size', 'Size', c.style.size, { min: 1 }, n => text({ size: n }))}
        ${number('weight', 'Weight', c.style.weight, { min: 100, max: 900, step: 100 }, n => text({ weight: n }))}
        ${number('line-height', 'Line', c.style.lineHeight, { min: 0.5, max: 4, step: 0.1 }, n => text({ lineHeight: n }))}
        ${color('color', 'Colour', c.style.color, v => text({ color: v }))}
      </div>
      ${select('align', 'Align', c.style.align, ALIGN, v => text({ align: v as TextStyle['align'] }))}`) : nothing}
    ${c.kind === 'image' ? section('Image', html`
      ${select('fit', 'Fit', c.fit, FIT, v => set(x => (x.content.kind === 'image' ? { ...x, content: { ...x.content, fit: v as typeof c.fit } } : x)))}
      <button data-action="replace-image" @click=${() => on.replaceImage?.(l.id)}>Replace image</button>`) : nothing}
    ${c.kind === 'card' ? html`<p class="note">Question cards are edited in a later version.</p>` : nothing}
    ${section('Box', html`
      <label class="field check"><input type="checkbox" data-field="fill-on" .checked=${live(s.fill !== undefined)}
        @change=${(e: Event) => {
          if ((control(e) as HTMLInputElement).checked) style({ fill: DEFAULT_FILL });
          else set(x => { const { fill: _, ...rest } = x.style; return { ...x, style: rest }; });
        }}><span>Fill</span></label>
      ${s.fill === undefined ? nothing : color('fill', 'Fill colour', s.fill, v => style({ fill: v }))}
      <div class="pair">
        ${number('radius', 'Radius', s.radius ?? 0, { min: 0 }, n => style({ radius: n }))}
        ${number('opacity', 'Opacity %', Math.round((s.opacity ?? 1) * 100), { min: 0, max: 100 }, n => style({ opacity: n / 100 }))}
        ${number('border-width', 'Border', s.borderWidth ?? 0, { min: 0 }, n => style({ borderWidth: n }))}
        ${color('border-color', 'Colour', s.borderColor ?? '#ffffff', v => style({ borderColor: v }))}
      </div>`)}
    ${c.kind === 'card' ? nothing : section('Click', html`
      <label class="field check"><input type="checkbox" data-field="click" .checked=${live(l.click !== undefined)}
        @change=${(e: Event) => {
          const clickable = (control(e) as HTMLInputElement).checked;
          set(x => { const { click: _, ...rest } = x; return clickable ? { ...rest, click: {} } : rest; });
        }}><span>Opens a page when clicked</span></label>
      ${l.click === undefined ? nothing : html`
        <label class="field stack"><span>URL</span>
          <input type="url" data-field="click-url" placeholder="The tag's click-through" .value=${live(l.click.url ?? '')} @change=${clickUrl}></label>`}`)}`;
}

export function properties(p: Project, ui: Ui, on: PanelEvents): TemplateResult {
  const selected = p.creative.layers.filter(l => ui.selection.includes(l.id));
  if (selected.length !== 1) return html`<p class="empty">${selected.length ? `${selected.length} layers selected` : 'Select a layer to edit it.'}</p>`;
  // Keyed by layer: another layer gets fresh fields, so a refused value's message never follows the selection.
  return html`${keyed(selected[0].id, one(p, selected[0], on))}`;
}
