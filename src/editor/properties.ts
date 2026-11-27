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
import { alignLayers, bindLayer, deleteEvent, distributeLayers, eventName, placeInBand, scanClash, setBox, setLayout, setMemberScan, setOrientation, setPlacement, updateEvent, updateLayer, withScheme } from './actions';
import { follows, whereOf } from '../creative/orientation';
import { KIND_NAMES, PLACE_NAMES, SHAPE_NAMES } from './canvas';
import type { Ui } from './app';
import { panelOf, wholeGroup } from './groups';
import type { PanelEvents } from './layers-panel';
import { clickUrl as qrClickUrl, type QrProblem } from '../runtime/qr';
import { qrFor } from '../qr/draw';
import { tagClickThrough } from '../vast/tag';
import { tagInView } from './tags';
import { adPanel, adSettings } from './ad-panel';
import { w } from './words';

type Options = readonly (readonly [value: string, label: string])[];
// The option lists are built on use, so the host's words (set at mount) are the ones shown.
const PINS_H = (): readonly (readonly [Pin, string])[] => [['start', w('Left')], ['end', w('Right')], ['both', w('Left and right')], ['center', w('Centre')], ['scale', w('Scale')]];
const PINS_V = (): readonly (readonly [Pin, string])[] => [['start', w('Top')], ['end', w('Bottom')], ['both', w('Top and bottom')], ['center', w('Centre')], ['scale', w('Scale')]];
const FAMILIES = (): Options => [['system-ui, sans-serif', w('Sans')], ['Georgia, serif', w('Serif')], ['ui-monospace, monospace', w('Mono')], ...CURATED.map(f => [f.stack, f.label] as const)];
const ALIGN = (): Options => [['left', w('Left')], ['center', w('Centre')], ['right', w('Right')]];
const FIT = (): Options => [['contain', w('Contain')], ['cover', w('Cover')], ['fill', w('Stretch')]];
const PRESET_NAMES = (): Record<(typeof PRESETS)[number], string> => ({
  none: w('none'), fade: w('fade'), 'slide-up': w('slide-up'), 'slide-down': w('slide-down'), 'slide-left': w('slide-left'), 'slide-right': w('slide-right'), pop: w('pop'),
});
const SAME = (): Options => PRESETS.map(x => [x, PRESET_NAMES()[x]] as const);
const LAYOUTS = (): readonly (readonly [BandLayout, string])[] => [['vertical', w('Side full height')], ['horizontal', w('Bottom full width')], ['corner', w('Three pieces')]];
const CORNERS = (): readonly (readonly [Corner, string])[] => [['top-left', w('Top left')], ['top-right', w('Top right')], ['bottom-left', w('Bottom left')], ['bottom-right', w('Bottom right')]];
const FALLBACKS = (): readonly (readonly [Fallback, string])[] => [['showAnyway', w('Show layers anyway over the full video')], ['skip', w('Skip this part')]];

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
    const problem = el.value.trim() === '' || !Number.isFinite(n) ? w('Enter a number')
      : o.min !== undefined && n < o.min ? w('Must be at least {n}', { n: o.min })
      : o.max !== undefined && n > o.max ? w('Must be at most {n}', { n: o.max })
      : apply(n);
    if (problem) refuse(el, String(value), problem);
  };
  return html`<label class="field"><span>${label}</span>
    <input type="number" data-field=${name} step=${o.step ?? 1} .value=${live(String(value))} @change=${change}></label>`;
}

/** `selected` twice: the attribute for the first render, the property so the select follows later changes (undo). */
function select(name: string, label: string, value: string, options: Options, apply: (v: string) => string | void, stack = false): TemplateResult {
  const change = (e: Event): void => {
    const el = control(e);
    accept(el);
    const problem = apply(el.value);
    if (problem) refuse(el, value, problem);
  };
  return html`<label class=${stack ? 'field stack' : 'field'}><span>${label}</span>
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
const placements = (): Options => [['', w('Screens and web pages')], ['screen', PLACE_NAMES.screen], ['web', PLACE_NAMES.web]];
const SHAPES = (): Options => [['', w('Landscape and portrait')], ['landscape', SHAPE_NAMES.landscape], ['portrait', SHAPE_NAMES.portrait]];
/**
 * Which players a layer or event is for, or, for what follows something (a bound layer, a band's content,
 * a member scan), what it follows and so which shape it shows in.
 */
function shownIn(p: Project, x: Layer | PlayerEvent, on: PanelEvents): TemplateResult {
  const f = follows(p.creative, x);
  if (f || ('type' in x && x.type === 'scanned')) {
    const { orientation, placement } = whereOf(p.creative, x);
    const where = [orientation && SHAPE_NAMES[orientation], placement && (placement === 'screen' ? w('screens only') : w('web only'))].filter(Boolean).join(w(', '));
    return html`<p class="props-hint" data-field="orientation-follows">${w('Follows {what}: {where}', { what: f ? ('box' in f ? f.name : eventName(f)) : w('its QR code'), where: where || w('everywhere') })}</p>`;
  }
  const pick = (set: typeof setOrientation | typeof setPlacement) => (v: string): string | void => {
    const r = set(p, x.id, (v || undefined) as never);
    if ('error' in r) return r.error;
    on.commit(() => r);
  };
  // Label over the select: the options are whole phrases (店内スクリーンとWebページの両方), given the width, not cut.
  return html`${select('orientation', w('Shown in'), ('orientation' in x && x.orientation) || '', SHAPES(), pick(setOrientation), true)}
    ${select('placement', w('Shown on'), ('placement' in x && x.placement) || '', placements(), pick(setPlacement), true)}`;
}

/** Section titles folded shut, and `shut` ones opened. Kept by title for the session, so a section stays as left from layer to layer. */
const folded = new Set<string>();
const unfolded = new Set<string>();
/**
 * A section folds by its heading. `shut`: it starts folded (the less used ones), until opened.
 * The click comes before the toggle, so `open` is still the old state.
 */
export const section = (title: string, body: unknown, shut = false): TemplateResult => html`
  <details class="props" ?open=${shut ? unfolded.has(title) : !folded.has(title)}>
    <summary @click=${(e: Event) => {
      const closing = ((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open;
      (closing ? folded : unfolded).add(title);
      (closing ? unfolded : folded).delete(title);
    }}>${title}</summary>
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
  const families = FAMILIES();
  return html`
    ${select('family', w('Font'), s.family, families.some(([v]) => v === s.family) ? families : [...families, [s.family, s.family]], v => text({ family: v }))}
    <div class="pair">
      ${number('size', w('Size'), s.size, { min: 1 }, n => text({ size: n }))}
      ${number('weight', w('Weight'), s.weight, { min: 100, max: 900, step: 100 }, n => text({ weight: n }))}
      ${number('line-height', w('Line'), s.lineHeight, { min: 0.5, max: 4, step: 0.1 }, n => text({ lineHeight: n }))}
      ${color('color', w('Colour'), s.color, v => text({ color: v }))}
    </div>
    ${align ? select('align', w('Align'), s.align, ALIGN(), v => text({ align: v as TextStyle['align'] })) : nothing}`;
}

const eventLabel = (e: PlayerEvent): string => (e.type === 'scanned' ? w('When a member scans') : w('With {event}', { event: eventName(e) }));

/** A QR layer's member scan: the reply a store screen shows when a retailer's member scans this code. */
function memberScan(p: Project, l: Layer, on: PanelEvents): TemplateResult {
  // One member scan per shape: a QR code that would clash with another's is refused with the reason.
  const mine = p.creative.events.find((e): e is Extract<PlayerEvent, { type: 'scanned' }> => e.type === 'scanned' && e.qr === l.id);
  const turn = (e: Event): void => {
    const r = setMemberScan(p, l.id, (control(e) as HTMLInputElement).checked);
    if ('error' in r) on.refuse?.(r.error); else on.commit(() => r.project);
  };
  return section(w('Member scan'), html`
    <label class="field check"><input type="checkbox" data-field="member-scan" .checked=${live(!!mine)} @change=${turn}>
      <span>${w('Show a reply when a member scans')}</span></label>
    ${mine ? nothing : html`<p class="props-hint">${w('A member is a shopper signed in on the store\'s own site: when one scans this code on a store screen, a reply can show on that screen.')}</p>`}
    ${whereOf(p.creative, l).placement === 'web' ? html`<p class="props-hint">${w('Member scans come from store screens; this QR code is Web only, so no scan reaches it.')}</p>` : nothing}
    ${mine ? html`
      ${number('scan-duration', w('Shows for (s)'), mine.duration, { min: 0.1, step: 0.1 }, n => {
        const r = updateEvent(p, mine.id, x => (x.type === 'scanned' ? { ...x, duration: n } : x));
        if ('error' in r) return r.error;
        on.commit(() => r);
      })}
      <p class="props-hint">${w('Time the reply layers “{label}”: they show on a store screen when a member scans this code.', { label: eventLabel(mine) })}</p>` : nothing}`, !mine);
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
  return section(w('Player event'), html`
      ${e.type === 'scanned' ? number('duration', w('Shows for (s)'), e.duration, { min: 0.1, step: 0.1 }, n => set(x => (x.type === 'scanned' ? { ...x, duration: n } : x)))
      : e.type === 'extend' ? number('by', w('Adds (s)'), e.by, { min: 0.1, max: 30, step: 0.1 }, n => set(x => (x.type === 'extend' ? { ...x, by: n } : x))) : html`
        <div class="pair">
          ${number('at', w('At (s)'), e.at, { min: 0, step: 0.1 }, n => set(x => (x.type === 'extend' ? x : { ...x, at: n })))}
          ${number('duration', w('Duration (s)'), e.duration, { min: 0.1, step: 0.1 }, n => set(x => (x.type === 'extend' ? x : { ...x, duration: n })))}
        </div>`}
      ${e.type !== 'shrink' ? nothing : html`
        ${number('scale', w('Scale %'), Math.round(e.scale * 100), { min: 10, max: 90 }, n => set(x => (x.type === 'shrink' ? { ...x, scale: n / 100 } : x)))}
        ${select('corner', w('Corner'), e.corner, CORNERS(), v => set(x => (x.type === 'shrink' ? { ...x, corner: v as Corner } : x)))}
        ${bound.some(l => l.band) ? select('layout', w('Squeezeback layout'), e.layout ?? 'vertical', LAYOUTS(), v => on.commit(q => setLayout(q, e.id, v as BandLayout))) : nothing}
        ${number('transition', w('Takes (s)'), e.transition ?? 0, { min: 0, max: 2, step: 0.1 }, n => set(x => {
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
    ${e.type === 'scanned' ? nothing : section(w('If the player refuses'), select('fallback', w('Fallback'), e.fallback, FALLBACKS(), v => set(x => (x.type === 'scanned' ? x : { ...x, fallback: v as Fallback }))))}
    ${section(w('Layers shown with it'), bound.length
      ? html`<ul class="bound">${bound.map(l => html`<li>${l.name}</li>`)}</ul>`
      : html`<p class="note">${w("None. Pick this event in a layer's Timing to show the layer with it.")}</p>`)}
    <section class="props"><button data-action="delete-event" @click=${() => on.commit(q => deleteEvent(q, e.id))}>${w('Delete event')}</button></section>`;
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
    const url = withScheme(el.value.trim());
    // Kept as typed, with why it isn't taken: the brand fixes what they wrote rather than typing it again.
    if (url && !isHttpUrl(url)) return refuse(el, el.value, w('Enter an http(s) URL, or leave it empty'));
    set(x => ({ ...x, click: url ? { url } : {} }));
  };

  // The layer's own content (text, question, image, QR) comes first: the most common edit; then where and when;
  // the ad's own settings last, folded: they are the ad's, whichever layer is selected.
  return html`
    <h2 class="props-title"><span>${l.name}</span><small>${KIND_NAMES[c.kind]}</small></h2>
    ${c.kind === 'text' || c.kind === 'marquee' ? section(c.kind === 'text' ? w('Text') : w('Marquee'), html`
      <label class="field stack"><span>${w('Text')}</span>
        <textarea data-field="text" rows="3" .value=${live(c.text)}
          @change=${(e: Event) => { const v = control(e).value; set(x => (x.content.kind === 'text' || x.content.kind === 'marquee' ? { ...x, content: { ...x.content, text: v } } : x)); }}></textarea></label>
      ${textControls(c.style, text, c.kind === 'text')}
      ${smallType(p, l, c.style.size)}`) : nothing}
    ${c.kind === 'image' ? section(w('Image'), html`
      ${select('fit', w('Fit'), c.fit, FIT(), v => set(x => (x.content.kind === 'image' ? { ...x, content: { ...x.content, fit: v as typeof c.fit } } : x)))}
      <button data-action="replace-image" @click=${() => on.replaceImage?.(l.id)}>${w('Replace image')}</button>`) : nothing}
    ${c.kind === 'card' ? html`
      ${section(w('Question'), html`
        <label class="field stack"><span>${w('Question')}</span>
          <textarea data-field="question" rows="3" .value=${live(c.question)}
            @change=${(e: Event) => { const v = control(e).value; card(k => ({ ...k, question: v })); }}></textarea></label>
        ${smallType(p, l, c.text.size)}`)}
      ${section(w('Choices'), html`
        ${c.choices.map((choice, i) => html`
          <div class="choice">
            ${label(`choice-${i}`, String(i + 1), choice, w('A choice needs a label'), v => card(k => ({ ...k, choices: k.choices.map((x, j) => (j === i ? v : x)) })))}
            <button data-action="remove-choice-${i}" title=${w('Remove')} aria-label=${w('Remove choice {n}', { n: i + 1 })} ?disabled=${c.choices.length <= 2}
              @click=${() => card(k => ({ ...k, choices: k.choices.filter((_, j) => j !== i) }))}>×</button>
          </div>`)}
        <button data-action="add-choice" ?disabled=${c.choices.length >= 6}
          @click=${() => card(k => ({ ...k, choices: [...k.choices, w('Choice {n}', { n: k.choices.length + 1 })] }))}>${w('Add choice')}</button>
        <label class="field check"><input type="checkbox" data-field="skip-on" .checked=${live(c.skip !== undefined)}
          @change=${(e: Event) => {
            const skip = (control(e) as HTMLInputElement).checked;
            card(k => { const { skip: _, ...rest } = k; return skip ? { ...rest, skip: w('Skip') } : rest; });
          }}><span>${w('Skip button')}</span></label>
        ${c.skip === undefined ? nothing : label('skip', w('Skip label'), c.skip, w('The skip button needs a label'), v => card(k => ({ ...k, skip: v })))}`)}
      ${section(w('After an answer'), html`
        <label class="field check"><input type="checkbox" data-field="thanks-on" .checked=${live(c.thanks !== undefined)}
          @change=${(e: Event) => {
            const thanks = (control(e) as HTMLInputElement).checked;
            card(k => { const { thanks: _, ...rest } = k; return thanks ? { ...rest, thanks: w('Thank you!') } : rest; });
          }}><span>${w('Show a thank-you for 2 s')}</span></label>
        ${c.thanks === undefined ? nothing : html`
          ${label('thanks', w('Message'), c.thanks, w('The thank-you needs a message'), v => card(k => ({ ...k, thanks: v })))}
          <label class="field check"><input type="checkbox" data-field="thanks-show" .checked=${live(!!ui.thanks)}
            @change=${(e: Event) => on.showThanks?.((control(e) as HTMLInputElement).checked)}><span>${w('Show it on the canvas')}</span></label>`}`)}
      ${section(w('Look'), html`
        ${textControls(c.text, text, true)}
        <div class="pair">
          ${color('choice-fill', w('Fill'), c.choice.fill, v => card(k => ({ ...k, choice: { ...k.choice, fill: v } })))}
          ${color('choice-color', w('Text'), c.choice.color, v => card(k => ({ ...k, choice: { ...k.choice, color: v } })))}
        </div>
        ${number('choice-radius', w('Radius'), c.choice.radius, { min: 0 }, n => card(k => ({ ...k, choice: { ...k.choice, radius: n } })))}`, true)}` : nothing}
    ${c.kind === 'qr' ? section(w('QR code'), html`
      <div class="pair">
        ${color('qr-color', w('Code'), c.color, v => set(x => (x.content.kind === 'qr' ? { ...x, content: { ...x.content, color: v } } : x)))}
        ${color('qr-background', w('Background'), c.background, v => set(x => (x.content.kind === 'qr' ? { ...x, content: { ...x.content, background: v } } : x)))}
      </div>
      <label class="field stack"><span>${w('URL')}</span>
        <input type="url" data-field="click-url" placeholder=${p.clickThrough ?? w("The tag's click-through")} .value=${live(l.click?.url ?? '')} @change=${clickUrl}></label>
      ${qrNote(p, l, ui)}`) : nothing}
    ${c.kind === 'qr' ? memberScan(p, l, on) : nothing}
    ${l.band ? html`<p class="props-hint">${l.band === 'corner' && placer?.type === 'shrink' && placer.layout !== 'corner'
      ? w("Not shown with {event}'s layout: choose Three pieces to give it the corner", { event: eventName(placer) })
      : w('Placed by {event}: it fills the space the video leaves', { event: placer ? eventName(placer) : w('its shrink') })}</p>` : html`
    ${section(w('Position'), html`
      <div class="pair">
        ${number('x', 'X', l.box.x, {}, n => box({ x: n }))}
        ${number('y', 'Y', l.box.y, {}, n => box({ y: n }))}
        ${number('width', w('W'), l.box.width, {}, n => box({ width: n }))}
        ${number('height', w('H'), l.box.height, {}, n => box({ height: n }))}
      </div>`)}
    ${section(w('Constraints'), html`
      <p class="props-hint">${w('When the player is another size than the design')}</p>
      ${select('h', w('Horizontal'), l.box.h, PINS_H(), v => box({ h: v as Pin }))}
      ${select('v', w('Vertical'), l.box.v, PINS_V(), v => box({ v: v as Pin }))}`, true)}`}
    ${section(w('Timing'), html`
      ${c.kind === 'marquee' ? nothing : select('timing', w('Shown'), l.inBand ? `band:${l.inBand}` : 'event' in t ? t.event : '',
        [['', w('Timeline')], ...p.creative.events.flatMap(e => [[e.id, eventLabel(e)] as const,
          // a band cannot be in a band
          // (one the layout leaves out is offered only to the layer already in it, so the select shows it)
          ...(l.band ? [] : bandsOf(p.creative, e.id).filter(b => hasPlace(p.creative, b) || b.id === l.inBand).map(b => [`band:${b.id}`, w('In {band}', { band: b.name })] as const))])],
        v => {
          const q = v.startsWith('band:') ? placeInBand(p, l.id, v.slice(5)) : bindLayer(p, l.id, v || null);
          const clash = scanClash(q); // a QR code with a member scan, now in a shape another scan's QR shows in
          if (clash) return clash;
          on.commit(() => q);
        })}
      ${inBand ? html`<p class="props-hint">${hasPlace(p.creative, inBand)
        ? w('Shown with {band}: revealed and clipped with it', { band: inBand.name })
        : w("In {band}, which {event}'s layout leaves out: choose Three pieces to show it", { band: inBand.name, event: eventName(p.creative.events.find(e => 'event' in inBand.timing && e.id === inBand.timing.event)!) })}</p>` : nothing}
      ${'event' in t ? nothing : html`
        <div class="pair">
          ${number('in', w('In (s)'), Math.round(t.in * 10) / 10, { min: 0, step: 0.1 }, n => (n >= t.out ? w('In must be before Out') : set(x => ({ ...x, timing: { in: n, out: t.out } }))))}
          ${number('out', w('Out (s)'), Math.floor(t.out * 10) / 10, { min: 0, max: p.creative.duration, step: 0.1 }, n => (n <= t.in ? w('Out must be after In') : set(x => ({ ...x, timing: { in: t.in, out: n } }))))}
        </div>`}`)}
    ${section(w('Where it shows'), shownIn(p, l, on))}
    ${section(w('Enter and exit'), html`
      ${select('enter', w('Enter'), l.enter, SAME(), v => set(x => ({ ...x, enter: v as Layer['enter'] })))}
      ${select('exit', w('Exit'), l.exit, SAME(), v => set(x => ({ ...x, exit: v as Layer['exit'] })))}`, true)}
    ${section(w('Box'), html`
      <label class="field check"><input type="checkbox" data-field="fill-on" .checked=${live(s.fill !== undefined)}
        @change=${(e: Event) => {
          if ((control(e) as HTMLInputElement).checked) style({ fill: DEFAULT_FILL });
          else set(x => { const { fill: _, ...rest } = x.style; return { ...x, style: rest }; });
        }}><span>${w('Fill')}</span></label>
      ${s.fill === undefined ? nothing : color('fill', w('Fill colour'), s.fill, v => style({ fill: v }))}
      ${number('radius', w('Radius'), s.radius ?? 0, { min: 0 }, n => style({ radius: n }))}
      ${number('opacity', w('Opacity %'), Math.round((s.opacity ?? 1) * 100), { min: 0, max: 100 }, n => style({ opacity: n / 100 }))}
      <div class="pair">
        ${number('border-width', w('Border'), s.borderWidth ?? 0, { min: 0 }, n => style({ borderWidth: n }))}
        ${color('border-color', w('Colour'), s.borderColor ?? '#ffffff', v => style({ borderColor: v }))}
      </div>`, c.kind !== 'box')}
    ${c.kind === 'card' || c.kind === 'qr' ? nothing : section(w('Click'), html`
      ${html`<label class="field check"><input type="checkbox" data-field="click" .checked=${live(l.click !== undefined)}
        @change=${(e: Event) => {
          const clickable = (control(e) as HTMLInputElement).checked;
          set(x => { const { click: _, ...rest } = x; return clickable ? { ...rest, click: {} } : rest; });
        }}><span>${w('Opens a page when clicked')}</span></label>`}
      ${l.click === undefined ? nothing : html`
        <label class="field stack"><span>${w('URL')}</span>
          <input type="url" data-field="click-url" placeholder=${w("The tag's click-through")} .value=${live(l.click?.url ?? '')} @change=${clickUrl}></label>`}`)}
    ${adSettings(p, on)}`;
}

const QR_PROBLEMS = (): Record<QrProblem, string> => ({
  'no-url': w('No URL yet: set a click URL, or select a tag with a click-through'),
  'not-http': w("Not an http(s) URL: the code isn't drawn"),
  'too-long': w('Too long for a QR code: use a shorter URL'),
  'no-encoder': w('The QR encoder is not loaded'),
});
/** Type under this share of the frame's shorter side (27 px of a 1080 px screen, about 1.3 cm on a 43-inch one)
 *  is hard to read from a few steps away; a layer only on the web is read up close. */
const MIN_TYPE = 27 / 1080;
const smallType = (p: Project, l: Layer, size: number) =>
  whereOf(p.creative, l).placement !== 'web' && size / Math.min(p.creative.frame.width, p.creative.frame.height) < MIN_TYPE
    ? html`<p class="note" data-field="type-small">${w('Small for a store screen: shoppers a few steps away may not read it. Make the type bigger.')}</p>`
    : nothing;

/** A module under this share of the frame's shorter side (4 px of a 1080 px screen) is too small to scan from a
 *  step or two away; the frame is what fills the screen, whatever its pixel size. */
const QR_MIN_MODULE = 4 / 1080;
/** The ad's own link, at the panel's foot: opened and focused, so the QR note's other way is one click away. */
const toAdClick = (e: Event): void => {
  unfolded.add(w('Ad settings'));
  const field = (e.currentTarget as HTMLElement).closest('.properties')?.querySelector<HTMLInputElement>('[data-field="ad-click"]');
  if (!field) return;
  (field.closest('details') as HTMLDetailsElement).open = true;
  field.focus();
};
/** What the code encodes and whether it can be scanned, in words, with the numbers after. The URL is the layer's,
 *  else the click-through of the tag in view. */
function qrNote(p: Project, l: Layer, ui: Ui): TemplateResult {
  const tag = tagInView(p, ui);
  const ct = tag ? tagClickThrough(tag) : p.clickThrough;
  const r = qrFor(qrClickUrl(l, ct));
  const px = 'modules' in r ? Math.min(l.box.width, l.box.height) / (r.modules.length + 8) : 0;
  const small = px / Math.min(p.creative.frame.width, p.creative.frame.height) < QR_MIN_MODULE;
  return html`
    ${l.click?.url === undefined && tag && ct ? html`<p class="props-hint">The code shows ${tag.name}'s click-through</p>` : nothing}
    ${!l.click?.url && !tag && p.clickThrough ? html`<p class="props-hint" data-field="qr-fallback">${w("Left empty, it opens the ad's click-through")}</p>` : nothing}
    <p class="note" data-field="qr-status">${'modules' in r
      ? (small ? w('Too small to scan from a step away: make the layer bigger or the URL shorter') : w('Big enough to scan on a screen'))
      : r.problem === 'no-url' && !tag ? w("No URL yet: set a click URL, or the ad's click-through") : QR_PROBLEMS()[r.problem]}</p>
    ${!('modules' in r) && r.problem === 'no-url' && !tag ? html`<button type="button" class="link" data-action="to-ad-click" @click=${toAdClick}>${w("Set the ad's click-through")}</button>` : nothing}
    ${'modules' in r ? html`<p class="props-hint" data-field="qr-size">${w('{n} modules wide · {px} px each', { n: r.modules.length, px: px.toFixed(1) })}</p>` : nothing}`;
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
      <h2 class="props-title"><span>${w('{event} panels', { event: eventName(shrink) })}</span></h2>
      ${eventFields(p, shrink, on)}
      ${section(w('Panels'), html`
        ${color('panels-fill', w('Colour'), s.fill ?? '', v => panels(x => ({ ...x, fill: v })))}
        ${number('panels-opacity', w('Opacity %'), Math.round((s.opacity ?? 1) * 100), { min: 0, max: 100 }, n => panels(x => ({ ...x, opacity: n / 100 })))}`)}`;
  }
  if (selected.length > 1) {
    const ids = selected.map(l => l.id);
    const group = wholeGroup(p, ids);
    const n = selected.length;
    const arrange = (action: string, label: string, glyph: string, f: (q: Project) => Project, disabled = false) => html`
      <button data-action=${action} aria-label=${label} title=${label} ?disabled=${disabled} @click=${() => on.commit(f)}>${glyph}</button>`;
    const few = selected.length < 3;
    const title = html`<h2 class="props-title"><span>${group ? w('{group} · {n} layers', { group: group.name, n }) : w('{n} layers selected', { n })}</span></h2>`;
    // Align and distribute leave out panels (their shrink places them) and locked layers: with nothing else, say so.
    if (selected.every(l => l.band || p.locked?.includes(l.id))) {
      const shrinks = [...new Set(selected.flatMap(l => {
        const e = l.band && 'event' in l.timing ? p.creative.events.find(x => x.id === (l.timing as { event: string }).event) : undefined;
        return e ? [eventName(e)] : [];
      }))];
      return html`${title}<p class="note" data-field="arrange-none">${selected.every(l => l.band)
        ? w('These are the panels around the shrunk video: {shrinks} places them, so there is nothing to arrange. Select one panel to style it, or the shrink to change their layout.', { shrinks: shrinks.join(w(' and ')) || w('their shrink') })
        : w('Locked layers and panels stay where they are, so there is nothing to arrange.')}</p>`;
    }
    return html`
      ${title}
      ${section(w('Arrange'), html`
        <div class="arrange">
          ${arrange('align-left', w('Align left edges'), '⇤', q => alignLayers(q, ids, 'left'))}
          ${arrange('align-center', w('Align centres'), '↔', q => alignLayers(q, ids, 'center'))}
          ${arrange('align-right', w('Align right edges'), '⇥', q => alignLayers(q, ids, 'right'))}
          ${arrange('align-top', w('Align top edges'), '⤒', q => alignLayers(q, ids, 'top'))}
          ${arrange('align-middle', w('Align middles'), '↕', q => alignLayers(q, ids, 'middle'))}
          ${arrange('align-bottom', w('Align bottom edges'), '⤓', q => alignLayers(q, ids, 'bottom'))}
          ${arrange('distribute-x', w('Space evenly across (3 or more)'), '⋯', q => distributeLayers(q, ids, 'x'), few)}
          ${arrange('distribute-y', w('Space evenly down (3 or more)'), '⋮', q => distributeLayers(q, ids, 'y'), few)}
        </div>`)}`;
  }
  // Keyed by layer: another layer gets fresh fields, so a refused value's message never follows the selection.
  return html`${keyed(selected[0].id, one(p, selected[0], ui, on))}`;
}
