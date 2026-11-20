// The Ad panel: shown when nothing is selected. The ad's own click-through, text variables and answer link,
// which every tag uses unless it sets its own (tags.ts); for the click-through a tag's own overrides, else the agency's. Same controls and wording as the tag panel.
import { html, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import type { Project } from '../project/project';
import { setAd } from './actions';
import type { PanelEvents } from './layers-panel';
import { section } from './properties';
import { parseVariableLines } from './tags';

type Control = HTMLInputElement | HTMLTextAreaElement;
const control = (e: Event) => e.target as Control;

export function adPanel(p: Project, on: PanelEvents): TemplateResult {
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
      label.dataset.error = vars.error;
      control(e).setAttribute('aria-invalid', 'true');
    } else set(e, { variables: vars });
  };
  return html`
    <div class="ad-panel">
      <h2 class="props-title"><span>Ad</span></h2>
      ${section('Ad', html`
        <label class="field stack"><span>Click-through</span>
          <input type="url" data-field="ad-click" placeholder="https://…" .value=${live(p.clickThrough ?? '')}
            @change=${(e: Event) => set(e, { clickThrough: text(e) }, p.clickThrough ?? '')}></label>
        <label class="field stack"><span>Text variables, one name = value per line</span>
          <textarea data-field="ad-variables" rows="3" spellcheck="false" placeholder="price = ¥980"
            .value=${Object.entries(p.variables ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n')} @change=${variables}></textarea></label>
        <label class="field stack"><span>Answer link</span>
          <input type="url" data-field="ad-answers" spellcheck="false" placeholder="https://…?card={card}&choice={choice}"
            .value=${live(p.answers ?? '')} @change=${(e: Event) => set(e, { answers: text(e) }, p.answers ?? '')}></label>
        <p class="props-hint" data-field="ad-answers-hint">When a viewer answers a question card, the ad loads this link once:
          {choice} becomes the choice's number (or skip), {card} the card. It sends the card and the choice, nothing about the viewer.</p>`)}
    </div>`;
}
