// The Ad panel: shown when nothing is selected, and folded atop a layer's panel (a QR code shows the ad's click-through). The ad's own click-through, text variables and answer link,
// which every tag uses unless it sets its own (tags.ts); for the click-through a tag's own overrides, else the agency's. Same controls and wording as the tag panel.
import { html, nothing, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import type { Project } from '../project/project';
import { setAd, withScheme } from './actions';
import type { PanelEvents } from './layers-panel';
import { section } from './properties';
import { parseVariableLines } from './tags';
import { w } from './words';

type Control = HTMLInputElement | HTMLTextAreaElement;
const control = (e: Event) => e.target as Control;

export function adPanel(p: Project, on: PanelEvents): TemplateResult {
  return html`<div class="ad-panel"><h2 class="props-title"><span>${w('Ad settings')}</span></h2><div class="props">${adFields(p, on)}</div></div>`;
}

/** The ad's settings, folded, on a layer's panel: they are the ad's, whichever layer is selected. */
export const adSettings = (p: Project, on: PanelEvents): TemplateResult => section(w('Ad settings'), adFields(p, on), true);

function adFields(p: Project, on: PanelEvents): TemplateResult {
  /** Commits the change, or says on the field why not. A one-line field goes back to `old`; the list keeps what was typed. */
  const set = (e: Event, change: Parameters<typeof setAd>[1], old?: string): void => {
    const el = control(e);
    const label = el.closest('label')!;
    delete label.dataset.error;
    el.removeAttribute('aria-invalid');
    const r = setAd(p, change);
    if ('error' in r) {
      if (old !== undefined) el.value = old;
      label.dataset.error = r.error;
      el.setAttribute('aria-invalid', 'true');
    } else on.commit(() => r);
  };
  const text = (e: Event) => control(e).value.trim();
  const variables = (e: Event): void => {
    const vars = parseVariableLines(control(e).value);
    if ('error' in vars) {
      const label = control(e).closest('label')!;
      label.dataset.error = w('Line {n}: write name = value', { n: vars.line });
      control(e).setAttribute('aria-invalid', 'true');
    } else set(e, { variables: vars });
  };
  return html`
        <label class="field stack"><span>${w('Click-through')}</span>
          <input type="url" data-field="ad-click" placeholder="https://…" .value=${live(p.clickThrough ?? '')}
            @change=${(e: Event) => set(e, { clickThrough: withScheme(text(e)) })}></label>
        ${on.adUrls !== false && (p.creative.layers.some(l => l.content.kind === 'qr') || p.qr) ? html`
        <label class="field stack"><span>${w('QR URL')}</span>
          <input type="url" data-field="ad-qr" spellcheck="false" placeholder=${w('Empty: each code uses its own URL, else the click-through')}
            .value=${live(p.qr ?? '')} @change=${(e: Event) => set(e, { qr: text(e) }, p.qr ?? '')}></label>
        <p class="props-hint" data-field="ad-qr-hint">${w("Where every QR code goes, over each code's own URL. Export writes it into the tag's AdParameters, where ad ops can change it.")}</p>` : nothing}
        ${on.adUrls !== false && (p.creative.layers.some(l => l.click && l.content.kind !== 'qr') || p.click) ? html`
        <label class="field stack"><span>${w('Click URL')}</span>
          <input type="url" data-field="ad-layer-click" spellcheck="false" placeholder=${w("Empty: each layer uses its own URL, else the click-through")}
            .value=${live(p.click ?? '')} @change=${(e: Event) => set(e, { click: text(e) }, p.click ?? '')}></label>
        <p class="props-hint">${w("Where every clickable layer goes (not QR codes), over each one's own URL. Export writes it into the tag's AdParameters.")}</p>` : nothing}
        ${section(w('Text variables'), html`<label class="field stack">
          <small class="props-hint">${w('One per line, as name = value; a name in braces in a text shows its value')}</small>
          <textarea data-field="ad-variables" rows="3" spellcheck="false" placeholder=${w('e.g. price = ¥980')} aria-label=${w('Text variables')}
            .value=${Object.entries(p.variables ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n')} @change=${variables}></textarea></label>`,
          !Object.keys(p.variables ?? {}).length)}
        ${on.answers === false ? nothing : html`
        <label class="field stack"><span>${w('Answer link')}</span>
          <input type="url" data-field="ad-answers" spellcheck="false" placeholder="https://…?card={card}&choice={choice}"
            .value=${live(p.answers ?? '')} @change=${(e: Event) => set(e, { answers: text(e) }, p.answers ?? '')}></label>
        <p class="props-hint" data-field="ad-answers-hint">${w("When a viewer answers a question card, the ad loads this link once: {choice} becomes the choice's number (or skip), {card} the card. It sends the card and the choice, nothing about the viewer.")}</p>`}`;
}
