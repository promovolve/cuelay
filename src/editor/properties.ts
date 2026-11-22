// The properties panel (§6.1): one layer or one Player event at a time. Every field commits on `change`
// (one undo step per edit, never per keystroke); a colour also shows as it is picked, amending that one step. A value that is not taken is put back, and the field says why.
import { html, nothing, type TemplateResult } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';
import { live } from 'lit-html/directives/live.js';
import { PRESETS, type BandLayout, type Box, type BoxStyle, type Content, type Corner, type Fallback, type Layer, type Placement, type Pin, type PlayerEvent, type TextStyle } from '../creative/creative';
import { CURATED } from '../fonts/catalogue';
import type { Project } from '../project/project';
import { isHttpUrl } from '../protocol/messages';
import { bandsOf, hasPlace } from '../creative/bands';
import { alignLayers, bindLayer, deleteEvent, distributeLayers, eventName, placeInBand, scanClash, setBox, setLayout, setMemberScan, setOrientation, setPlacement, updateEvent, updateLayer } from './actions';
import { follows, whereOf } from '../creative/orientation';
import { PLACE_NAMES, SHAPE_NAMES } from './canvas';
import type { Ui } from './app';
import { panelOf, wholeGroup } from './groups';
import type { PanelEvents } from './layers-panel';
import { clickUrl as qrClickUrl, type QrProblem } from '../runtime/qr';
import { qrFor } from '../qr/draw';
import { tagClickThrough } from '../vast/tag';
import { tagInView } from './tags';
import { adPanel } from './ad-panel';

type Options = readonly (readonly [value: string, label: string])[];
const PINS_H: readonly (readonly [Pin, string])[] = [['start', 'Left'], ['end', 'Right'], ['both', 'Left and right'], ['center', 'Centre'], ['scale', 'Scale']];
const PINS_V: readonly (readonly [Pin, string])[] = [['start', 'Top'], ['end', 'Bottom'], ['both', 'Top and bottom'], ['center', 'Centre'], ['scale', 'Scale']];
const FAMILIES: Options = [['system-ui, sans-serif', 'Sans'], ['Georgia, serif', 'Serif'], ['ui-monospace, monospace', 'Mono'], ...CURATED.map(f => [f.stack, f.label] as const)];
const ALIGN: Options = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
const FIT: Options = [['contain', 'Contain'], ['cover', 'Cover'], ['fill', 'Stretch']];
const SAME: Options = PRESETS.map(x => [x, x] as const);
const LAYOUTS: readonly (readonly [BandLayout, string])[] = [['vertical', 'Side full height'], ['horizontal', 'Bottom full width'], ['corner', 'Three pieces']];
const CORNERS: readonly (readonly [Corner, string])[] = [['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']];
const FALLBACKS: readonly (readonly [Fallback, string])[] = [['showAnyway', 'Show layers anyway over the full video'], ['skip', 'Skip this part']];
const DEFAULT_FILL = '#2563eb';
type Card = Extract<Content, { kind: 'card' }>;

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
function select(name: string, label: string, value: string, options: Options, apply: (v: string) => string | void): TemplateResult {
  const change = (e: Event): void => {
    const el = control(e);
    accept(el);
    const problem = apply(el.value);
    if (problem) refuse(el, value, problem);
  };
  return html`<label class="field"><span>${label}</span>
    <select data-field=${name} @change=${change}>
      ${options.map(([v, text]) => html`<option value=${v} ?selected=${v === value} .selected=${v === value}>${text}</option>`)}
    </select></label>`;
}

// ponytail: the colour picker only speaks #rrggbb. A colour written another way in an opened file
// (rgba(), a name) shows as black here and is kept until changed; add an alpha/text field if that matters.
const hex = (c: string): string =>
  /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : /^#[0-9a-f]{3}$/i.test(c) ? `#${[...c.slice(1)].map(x => x + x).join('')}`.toLowerCase() : '#000000';
/** While true, the panel's commits amend the last step: a colour shown live as it is picked is one undo step. */
let amending = false;
/** Shown as it is picked (`input`), not when the picker closes (`change`): the first value commits, the rest amend it. */
function color(name: string, label: string, value: string, apply: (v: string) => void): TemplateResult {
  const pick = (e: Event): void => {
    const el = control(e);
    amending = 'picking' in el.dataset;
    if (e.type === 'input') el.dataset.picking = ''; else delete el.dataset.picking;
    try { apply(el.value); } finally { amending = false; }
  };
  return html`<label class="field"><span>${label}</span>
    <input type="color" data-field=${name} .value=${live(hex(value))} @input=${pick} @change=${pick}></label>`;
}

// Built on use: canvas.ts, where the names live, is still loading when this module first runs.
const placements = (): Options => [['', 'Both'], ['screen', PLACE_NAMES.screen], ['web', PLACE_NAMES.web]];
const SHAPES: Options = [['', 'Both'], ['landscape', 'Landscape only'], ['portrait', 'Portrait only']];
/**
 * Which players a layer or event is for, or, for what follows something (a bound layer, a band's content,
 * a member scan), what it follows and so which shape it shows in.
 */
function shownIn(p: Project, x: Layer | PlayerEvent, on: PanelEvents): TemplateResult {
  const f = follows(p.creative, x);
  if (f || ('type' in x && x.type === 'scanned')) {
    const { orientation, placement } = whereOf(p.creative, x);
    const where = [orientation && SHAPE_NAMES[orientation], placement && PLACE_NAMES[placement].toLowerCase()].filter(Boolean).join(', ');
    return html`<p class="props-hint" data-field="orientation-follows">Follows ${f ? ('box' in f ? f.name : eventName(f)) : 'its QR code'}: ${where || 'everywhere'}</p>`;
  }
  const pick = (set: typeof setOrientation | typeof setPlacement) => (v: string): string | void => {
    const r = set(p, x.id, (v || undefined) as never);
    if ('error' in r) return r.error;
    on.commit(() => r);
  };
  return html`${select('orientation', 'Shown in', ('orientation' in x && x.orientation) || '', SHAPES, pick(setOrientation))}
    ${select('placement', 'Shown on', ('placement' in x && x.placement) || '', placements(), pick(setPlacement))}`;
}

/** Section titles folded shut. Kept by title for the session, so a section stays folded from layer to layer. */
const folded = new Set<string>();
/** A section folds by its heading. The click comes before the toggle, so `open` is still the old state. */
export const section = (title: string, body: unknown): TemplateResult => html`
  <details class="props" ?open=${!folded.has(title)}>
    <summary @click=${(e: Event) => { if (((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open) folded.add(title); else folded.delete(title); }}>${title}</summary>
    <div class="props-body">${body}</div>
  </details>`;

/** A text field that must not be left empty. */
function label(name: string, title: string, value: string, empty: string, apply: (v: string) => void): TemplateResult {
  const change = (e: Event): void => {
    const el = control(e);
    accept(el);
    const v = el.value.trim();
    if (v) apply(v); else refuse(el, value, empty);
  };
  return html`<label class="field"><span>${title}</span><input data-field=${name} .value=${live(value)} @change=${change}></label>`;
}

/** The text style controls, shared by text, cards (the question) and marquees. */
function textControls(s: TextStyle, text: (s: Partial<TextStyle>) => void, align: boolean): TemplateResult {
  return html`
    ${select('family', 'Font', s.family, FAMILIES.some(([v]) => v === s.family) ? FAMILIES : [...FAMILIES, [s.family, s.family]], v => text({ family: v }))}
    <div class="pair">
      ${number('size', 'Size', s.size, { min: 1 }, n => text({ size: n }))}
      ${number('weight', 'Weight', s.weight, { min: 100, max: 900, step: 100 }, n => text({ weight: n }))}
      ${number('line-height', 'Line', s.lineHeight, { min: 0.5, max: 4, step: 0.1 }, n => text({ lineHeight: n }))}
      ${color('color', 'Colour', s.color, v => text({ color: v }))}
    </div>
    ${align ? select('align', 'Align', s.align, ALIGN, v => text({ align: v as TextStyle['align'] })) : nothing}`;
}

const eventLabel = (e: PlayerEvent): string => (e.type === 'scanned' ? 'When a member scans' : `With ${eventName(e)}`);

/** A QR layer's member scan: the reply a store screen shows when a retailer's member scans this code. */
function memberScan(p: Project, l: Layer, on: PanelEvents): TemplateResult {
  // One member scan per shape: a QR code that would clash with another's is refused with the reason.
  const mine = p.creative.events.find((e): e is Extract<PlayerEvent, { type: 'scanned' }> => e.type === 'scanned' && e.qr === l.id);
  const turn = (e: Event): void => {
    const r = setMemberScan(p, l.id, (control(e) as HTMLInputElement).checked);
    if ('error' in r) on.refuse?.(r.error); else on.commit(() => r.project);
  };
  return section('Member scan', html`
    <label class="field check"><input type="checkbox" data-field="member-scan" .checked=${live(!!mine)} @change=${turn}>
      <span>Show a reply when a member scans</span></label>
    ${whereOf(p.creative, l).placement === 'web' ? html`<p class="props-hint">Member scans come from store screens; this QR code is Web only, so no scan reaches it.</p>` : nothing}
    ${mine ? html`
      ${number('scan-duration', 'Shows for (s)', mine.duration, { min: 0.1, step: 0.1 }, n => {
        const r = updateEvent(p, mine.id, x => (x.type === 'scanned' ? { ...x, duration: n } : x));
        if ('error' in r) return r.error;
        on.commit(() => r);
      })}
      <p class="props-hint">Time the reply layers “${eventLabel(mine)}”: they show on a store screen when a member scans this code.</p>` : nothing}`);
}

/** The event's own fields (when, how far, which corner, the squeezeback layout): its panel, and its panels' view. */
function eventFields(p: Project, e: PlayerEvent, on: PanelEvents): TemplateResult {
  /** Commits the change, or returns why the event can't be like that (an overlap, past the end). */
  const set = (f: (e: PlayerEvent) => PlayerEvent): string | void => {
    const r = updateEvent(p, e.id, f);
    if ('error' in r) return r.error;
    on.commit(() => r);
  };
  const bound = p.creative.layers.filter(l => 'event' in l.timing && l.timing.event === e.id);
  return section('Player event', html`
      ${e.type === 'scanned' ? number('duration', 'Shows for (s)', e.duration, { min: 0.1, step: 0.1 }, n => set(x => (x.type === 'scanned' ? { ...x, duration: n } : x)))
      : e.type === 'extend' ? number('by', 'Adds (s)', e.by, { min: 0.1, max: 30, step: 0.1 }, n => set(x => (x.type === 'extend' ? { ...x, by: n } : x))) : html`
        <div class="pair">
          ${number('at', 'At (s)', e.at, { min: 0, step: 0.1 }, n => set(x => (x.type === 'extend' ? x : { ...x, at: n })))}
          ${number('duration', 'Duration (s)', e.duration, { min: 0.1, step: 0.1 }, n => set(x => (x.type === 'extend' ? x : { ...x, duration: n })))}
        </div>`}
      ${e.type !== 'shrink' ? nothing : html`
        ${number('scale', 'Scale %', Math.round(e.scale * 100), { min: 10, max: 90 }, n => set(x => (x.type === 'shrink' ? { ...x, scale: n / 100 } : x)))}
        ${select('corner', 'Corner', e.corner, CORNERS, v => set(x => (x.type === 'shrink' ? { ...x, corner: v as Corner } : x)))}
        ${bound.some(l => l.band) ? select('layout', 'Squeezeback layout', e.layout ?? 'vertical', LAYOUTS, v => on.commit(q => setLayout(q, e.id, v as BandLayout))) : nothing}
        ${number('transition', 'Takes (s)',e.transition ?? 0, { min: 0, max: 2, step: 0.1 }, n => set(x => {
          if (x.type !== 'shrink') return x;
          const { transition: _, ...rest } = x;
          return n ? { ...rest, transition: n } : rest; // 0 jumps, as a shrink without one does
        }))}`}
      ${shownIn(p, e, on)}`);
}

function eventPanel(p: Project, e: PlayerEvent, on: PanelEvents): TemplateResult {
  const set = (f: (e: PlayerEvent) => PlayerEvent): string | void => {
    const r = updateEvent(p, e.id, f);
    if ('error' in r) return r.error;
    on.commit(() => r);
  };
  const bound = p.creative.layers.filter(l => 'event' in l.timing && l.timing.event === e.id);
  return html`
    <h2 class="props-title"><span>${eventName(e)}</span></h2>
    ${eventFields(p, e, on)}
    ${e.type === 'scanned' ? nothing : section('If the player refuses', select('fallback', 'Fallback', e.fallback, FALLBACKS, v => set(x => (x.type === 'scanned' ? x : { ...x, fallback: v as Fallback }))))}
    ${section('Layers shown with it', bound.length
      ? html`<ul class="bound">${bound.map(l => html`<li>${l.name}</li>`)}</ul>`
      : html`<p class="note">None. Pick this event in a layer's Timing to show the layer with it.</p>`)}
    <section class="props"><button data-action="delete-event" @click=${() => on.commit(q => deleteEvent(q, e.id))}>Delete event</button></section>`;
}

function one(p: Project, l: Layer, ui: Ui, on: PanelEvents): TemplateResult {
  const set = (f: (l: Layer) => Layer): void => on.commit(q => updateLayer(q, l.id, f));
  const box = (b: Partial<Box>): void => on.commit(q => setBox(q, l.id, b));
  const style = (s: Partial<BoxStyle>): void => set(x => ({ ...x, style: { ...x.style, ...s } }));
  /** The layer's text style: a card keeps it under `text`, text and marquee under `style`. */
  const text = (s: Partial<TextStyle>): void => set(x => {
    const k = x.content;
    return k.kind === 'card' ? { ...x, content: { ...k, text: { ...k.text, ...s } } }
      : k.kind === 'text' || k.kind === 'marquee' ? { ...x, content: { ...k, style: { ...k.style, ...s } } } : x;
  });
  const card = (f: (c: Card) => Card): void => set(x => (x.content.kind === 'card' ? { ...x, content: f(x.content) } : x));
  const { timing: t, content: c, style: s } = l;
  const inBand = l.inBand ? p.creative.layers.find(x => x.id === l.inBand) : undefined;
  const placer = l.band && 'event' in t ? p.creative.events.find(e => e.id === t.event) : undefined;

  const clickUrl = (e: Event): void => {
    const el = control(e);
    accept(el);
    const url = el.value.trim();
    if (url && !isHttpUrl(url)) return refuse(el, l.click?.url ?? '', 'Enter an http(s) URL, or leave it empty');
    set(x => ({ ...x, click: url ? { url } : {} }));
  };

  return html`
    <h2 class="props-title"><span>${l.name}</span><small>${c.kind}</small></h2>
    ${l.band ? html`<p class="props-hint">${l.band === 'corner' && placer?.type === 'shrink' && placer.layout !== 'corner'
      ? `Not shown with ${eventName(placer)}'s layout: choose Three pieces to give it the corner`
      : `Placed by ${placer ? eventName(placer) : 'its shrink'}: it fills the space the video leaves`}</p>` : html`
    ${section('Position', html`
      <div class="pair">
        ${number('x', 'X', l.box.x, {}, n => box({ x: n }))}
        ${number('y', 'Y', l.box.y, {}, n => box({ y: n }))}
        ${number('width', 'W', l.box.width, {}, n => box({ width: n }))}
        ${number('height', 'H', l.box.height, {}, n => box({ height: n }))}
      </div>`)}
    ${section('Constraints', html`
      <p class="props-hint">When the player is another size than the design</p>
      ${select('h', 'Horizontal', l.box.h, PINS_H, v => box({ h: v as Pin }))}
      ${select('v', 'Vertical', l.box.v, PINS_V, v => box({ v: v as Pin }))}`)}`}
    ${section('Timing', html`
      ${c.kind === 'marquee' ? nothing : select('timing', 'Shown', l.inBand ? `band:${l.inBand}` : 'event' in t ? t.event : '',
        [['', 'Timeline'], ...p.creative.events.flatMap(e => [[e.id, eventLabel(e)] as const,
          // a band cannot be in a band
          // (one the layout leaves out is offered only to the layer already in it, so the select shows it)
          ...(l.band ? [] : bandsOf(p.creative, e.id).filter(b => hasPlace(p.creative, b) || b.id === l.inBand).map(b => [`band:${b.id}`, `In ${b.name}`] as const))])],
        v => {
          const q = v.startsWith('band:') ? placeInBand(p, l.id, v.slice(5)) : bindLayer(p, l.id, v || null);
          const clash = scanClash(q); // a QR code with a member scan, now in a shape another scan's QR shows in
          if (clash) return clash;
          on.commit(() => q);
        })}
      ${inBand ? html`<p class="props-hint">${hasPlace(p.creative, inBand)
        ? `Shown with ${inBand.name}: revealed and clipped with it`
        : `In ${inBand.name}, which ${eventName(p.creative.events.find(e => 'event' in inBand.timing && e.id === inBand.timing.event)!)}'s layout leaves out: choose Three pieces to show it`}</p>` : nothing}
      ${'event' in t ? nothing : html`
        <div class="pair">
          ${number('in', 'In (s)', t.in, { min: 0, step: 0.1 }, n => (n >= t.out ? 'In must be before Out' : set(x => ({ ...x, timing: { in: n, out: t.out } }))))}
          ${number('out', 'Out (s)', t.out, { min: 0, max: p.creative.duration, step: 0.1 }, n => (n <= t.in ? 'Out must be after In' : set(x => ({ ...x, timing: { in: t.in, out: n } }))))}
        </div>`}
      ${shownIn(p, l, on)}
      ${select('enter', 'Enter', l.enter, SAME, v => set(x => ({ ...x, enter: v as Layer['enter'] })))}
      ${select('exit', 'Exit', l.exit, SAME, v => set(x => ({ ...x, exit: v as Layer['exit'] })))}`)}
    ${c.kind === 'text' || c.kind === 'marquee' ? section(c.kind === 'text' ? 'Text' : 'Marquee', html`
      <label class="field stack"><span>Text</span>
        <textarea data-field="text" rows="3" .value=${live(c.text)}
          @change=${(e: Event) => { const v = control(e).value; set(x => (x.content.kind === 'text' || x.content.kind === 'marquee' ? { ...x, content: { ...x.content, text: v } } : x)); }}></textarea></label>
      ${textControls(c.style, text, c.kind === 'text')}`) : nothing}
    ${c.kind === 'image' ? section('Image', html`
      ${select('fit', 'Fit', c.fit, FIT, v => set(x => (x.content.kind === 'image' ? { ...x, content: { ...x.content, fit: v as typeof c.fit } } : x)))}
      <button data-action="replace-image" @click=${() => on.replaceImage?.(l.id)}>Replace image</button>`) : nothing}
    ${c.kind === 'card' ? html`
      ${section('Question', html`
        <label class="field stack"><span>Question</span>
          <textarea data-field="question" rows="3" .value=${live(c.question)}
            @change=${(e: Event) => { const v = control(e).value; card(k => ({ ...k, question: v })); }}></textarea></label>
        ${textControls(c.text, text, true)}`)}
      ${section('Choices', html`
        ${c.choices.map((choice, i) => html`
          <div class="choice">
            ${label(`choice-${i}`, String(i + 1), choice, 'A choice needs a label', v => card(k => ({ ...k, choices: k.choices.map((x, j) => (j === i ? v : x)) })))}
            <button data-action="remove-choice-${i}" title="Remove" aria-label="Remove choice ${i + 1}" ?disabled=${c.choices.length <= 2}
              @click=${() => card(k => ({ ...k, choices: k.choices.filter((_, j) => j !== i) }))}>×</button>
          </div>`)}
        <button data-action="add-choice" ?disabled=${c.choices.length >= 6}
          @click=${() => card(k => ({ ...k, choices: [...k.choices, `Choice ${k.choices.length + 1}`] }))}>Add choice</button>
        <div class="pair">
          ${color('choice-fill', 'Fill', c.choice.fill, v => card(k => ({ ...k, choice: { ...k.choice, fill: v } })))}
          ${color('choice-color', 'Text', c.choice.color, v => card(k => ({ ...k, choice: { ...k.choice, color: v } })))}
        </div>
        ${number('choice-radius', 'Radius', c.choice.radius, { min: 0 }, n => card(k => ({ ...k, choice: { ...k.choice, radius: n } })))}
        <label class="field check"><input type="checkbox" data-field="skip-on" .checked=${live(c.skip !== undefined)}
          @change=${(e: Event) => {
            const skip = (control(e) as HTMLInputElement).checked;
            card(k => { const { skip: _, ...rest } = k; return skip ? { ...rest, skip: 'Skip' } : rest; });
          }}><span>Skip button</span></label>
        ${c.skip === undefined ? nothing : label('skip', 'Skip label', c.skip, 'The skip button needs a label', v => card(k => ({ ...k, skip: v })))}`)}
      ${section('After an answer', html`
        <label class="field check"><input type="checkbox" data-field="thanks-on" .checked=${live(c.thanks !== undefined)}
          @change=${(e: Event) => {
            const thanks = (control(e) as HTMLInputElement).checked;
            card(k => { const { thanks: _, ...rest } = k; return thanks ? { ...rest, thanks: 'Thank you!' } : rest; });
          }}><span>Show a thank-you for 2 s</span></label>
        ${c.thanks === undefined ? nothing : html`
          ${label('thanks', 'Message', c.thanks, 'The thank-you needs a message', v => card(k => ({ ...k, thanks: v })))}
          <label class="field check"><input type="checkbox" data-field="thanks-show" .checked=${live(!!ui.thanks)}
            @change=${(e: Event) => on.showThanks?.((control(e) as HTMLInputElement).checked)}><span>Show it on the canvas</span></label>`}`)}` : nothing}
    ${section('Box', html`
      <label class="field check"><input type="checkbox" data-field="fill-on" .checked=${live(s.fill !== undefined)}
        @change=${(e: Event) => {
          if ((control(e) as HTMLInputElement).checked) style({ fill: DEFAULT_FILL });
          else set(x => { const { fill: _, ...rest } = x.style; return { ...x, style: rest }; });
        }}><span>Fill</span></label>
      ${s.fill === undefined ? nothing : color('fill', 'Fill colour', s.fill, v => style({ fill: v }))}
      ${number('radius', 'Radius', s.radius ?? 0, { min: 0 }, n => style({ radius: n }))}
      ${number('opacity', 'Opacity %', Math.round((s.opacity ?? 1) * 100), { min: 0, max: 100 }, n => style({ opacity: n / 100 }))}
      <div class="pair">
        ${number('border-width', 'Border', s.borderWidth ?? 0, { min: 0 }, n => style({ borderWidth: n }))}
        ${color('border-color', 'Colour', s.borderColor ?? '#ffffff', v => style({ borderColor: v }))}
      </div>`)}
    ${c.kind === 'qr' ? section('QR code', html`
      <div class="pair">
        ${color('qr-color', 'Code', c.color, v => set(x => (x.content.kind === 'qr' ? { ...x, content: { ...x.content, color: v } } : x)))}
        ${color('qr-background', 'Background', c.background, v => set(x => (x.content.kind === 'qr' ? { ...x, content: { ...x.content, background: v } } : x)))}
      </div>
      ${qrNote(p, l, ui)}`) : nothing}
    ${c.kind === 'qr' ? memberScan(p, l, on) : nothing}
    ${c.kind === 'card' ? nothing : section('Click', html`
      ${c.kind === 'qr' ? nothing : html`<label class="field check"><input type="checkbox" data-field="click" .checked=${live(l.click !== undefined)}
        @change=${(e: Event) => {
          const clickable = (control(e) as HTMLInputElement).checked;
          set(x => { const { click: _, ...rest } = x; return clickable ? { ...rest, click: {} } : rest; });
        }}><span>Opens a page when clicked</span></label>`}
      ${l.click === undefined && c.kind !== 'qr' ? nothing : html`
        <label class="field stack"><span>URL</span>
          <input type="url" data-field="click-url" placeholder="The tag's click-through" .value=${live(l.click?.url ?? '')} @change=${clickUrl}></label>`}`)}`;
}

const QR_PROBLEMS: Record<QrProblem, string> = {
  'no-url': 'No URL yet: set a click URL, or select a tag with a click-through',
  'not-http': "Not an http(s) URL: the code isn't drawn",
  'too-long': 'Too long for a QR code: use a shorter URL',
  'no-encoder': 'The QR encoder is not loaded',
};
/** What the code encodes and how scannable it is. The URL is the layer's, else the click-through of the tag in view. */
function qrNote(p: Project, l: Layer, ui: Ui): TemplateResult {
  const tag = tagInView(p, ui);
  const ct = tag ? tagClickThrough(tag) : p.clickThrough;
  const r = qrFor(qrClickUrl(l, ct));
  const px = 'modules' in r ? Math.min(l.box.width, l.box.height) / (r.modules.length + 8) : 0;
  return html`
    ${l.click?.url === undefined && tag && ct ? html`<p class="props-hint">The code shows ${tag.name}'s click-through</p>` : nothing}
    <p class="note" data-field="qr-status">${'modules' in r ? `${r.modules.length} modules wide · ${px.toFixed(1)} px each` : r.problem === 'no-url' && !tag ? "No URL yet: set a click URL, or the ad's click-through" : QR_PROBLEMS[r.problem]}</p>
    ${'modules' in r && px < 4 ? html`<p class="note">Small modules are hard to scan from a sofa: make the layer bigger or the URL shorter</p>` : nothing}`;
}

export function properties(p: Project, ui: Ui, events: PanelEvents): TemplateResult {
  const on: PanelEvents = { ...events, commit: f => (amending && events.amend ? events.amend(f) : events.commit(f)) };
  const event = p.creative.events.find(e => e.id === ui.event);
  if (event) return html`${keyed(event.id, eventPanel(p, event, on))}`;
  const selected = p.creative.layers.filter(l => ui.selection.includes(l.id));
  if (!selected.length) return adPanel(p, on);
  // A squeezeback's panels, one or all: the shrink's own fields and one colour and opacity for every panel,
  // the corner a layout leaves out too (it has them when the layout brings it back).
  const shrink = p.creative.events.find(e => e.id === panelOf(selected[0]));
  if (shrink?.type === 'shrink' && selected.every(l => panelOf(l) === shrink.id)) {
    const panels = (f: (s: BoxStyle) => BoxStyle) => on.commit(q => q.creative.layers.filter(l => panelOf(l) === shrink.id)
      .reduce((r, l) => updateLayer(r, l.id, x => ({ ...x, style: f(x.style) })), q));
    const s = selected[0].style;
    return html`
      <h2 class="props-title"><span>${eventName(shrink)} panels</span></h2>
      ${eventFields(p, shrink, on)}
      ${section('Panels', html`
        ${color('panels-fill', 'Colour', s.fill ?? '', v => panels(x => ({ ...x, fill: v })))}
        ${number('panels-opacity', 'Opacity %', Math.round((s.opacity ?? 1) * 100), { min: 0, max: 100 }, n => panels(x => ({ ...x, opacity: n / 100 })))}`)}`;
  }
  if (selected.length > 1) {
    const ids = selected.map(l => l.id);
    const group = wholeGroup(p, ids);
    const count = `${selected.length} layers`;
    const arrange = (action: string, label: string, glyph: string, f: (q: Project) => Project, disabled = false) => html`
      <button data-action=${action} aria-label=${label} title=${label} ?disabled=${disabled} @click=${() => on.commit(f)}>${glyph}</button>`;
    const few = selected.length < 3;
    const title = html`<h2 class="props-title"><span>${group ? `${group.name} · ${count}` : `${count} selected`}</span></h2>`;
    // Align and distribute leave out panels (their shrink places them) and locked layers: with nothing else, say so.
    if (selected.every(l => l.band || p.locked?.includes(l.id))) {
      const shrinks = [...new Set(selected.flatMap(l => {
        const e = l.band && 'event' in l.timing ? p.creative.events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
        return e ? [eventName(e)] : [];
      }))];
      return html`${title}<p class="note" data-field="arrange-none">${selected.every(l => l.band)
        ? `These are the panels around the shrunk video: ${shrinks.join(' and ') || 'their shrink'} places them, so there is nothing to arrange. Select one panel to style it, or the shrink to change their layout.`
        : 'Locked layers and panels stay where they are, so there is nothing to arrange.'}</p>`;
    }
    return html`
      ${title}
      ${section('Arrange', html`
        <div class="arrange">
          ${arrange('align-left', 'Align left edges', '⇤', q => alignLayers(q, ids, 'left'))}
          ${arrange('align-center', 'Align centres', '↔', q => alignLayers(q, ids, 'center'))}
          ${arrange('align-right', 'Align right edges', '⇥', q => alignLayers(q, ids, 'right'))}
          ${arrange('align-top', 'Align top edges', '⤒', q => alignLayers(q, ids, 'top'))}
          ${arrange('align-middle', 'Align middles', '↕', q => alignLayers(q, ids, 'middle'))}
          ${arrange('align-bottom', 'Align bottom edges', '⤓', q => alignLayers(q, ids, 'bottom'))}
          ${arrange('distribute-x', 'Space evenly across (3 or more)', '⋯', q => distributeLayers(q, ids, 'x'), few)}
          ${arrange('distribute-y', 'Space evenly down (3 or more)', '⋮', q => distributeLayers(q, ids, 'y'), few)}
        </div>`)}`;
  }
  // Keyed by layer: another layer gets fresh fields, so a refused value's message never follows the selection.
  return html`${keyed(selected[0].id, one(p, selected[0], ui, on))}`;
}
