// The review a project file from elsewhere gets before it opens (§6.4). Everything from the file is bound as text.
import { html, nothing, type TemplateResult } from 'lit-html';
import type { TrustReport } from '../project/trust';

const section = (name: string, title: string, lines: string[]): TemplateResult => html`
  <section data-section=${name}>
    <h3>${title}</h3>
    ${lines.length ? html`<ul>${lines.map(l => html`<li>${l}</li>`)}</ul>` : html`<p class="none">None</p>`}
  </section>`;

export function review(
  r: { file: string; report: TrustReport; cleaned: { asset: string; removed: string[] }[] },
  on: { open(): void; cancel(): void },
): TemplateResult {
  return html`
    <div class="review" role="dialog" aria-modal="true" aria-labelledby="review-title">
      <div class="review-box">
        <h2 id="review-title">Open ${r.file}?</h2>
        <p>This file was not saved in this browser. Check what it will make publishers' pages and viewers' browsers load.</p>
        ${section('scripts', "Scripts that run on publishers' pages", r.report.scripts.map(s => `${s.vendor} — ${s.url}`))}
        ${section('hosts', "Hosts viewers' browsers contact", r.report.hosts.map(h => `${h.host} — ${h.uses.join(', ')}`))}
        ${section('clicks', 'Clicks open', r.report.clicks)}
        ${r.cleaned.length ? section('removed', 'Removed from SVG images', r.cleaned.map(c => `${c.asset}: ${c.removed.join(', ')}`)) : nothing}
        <p class="note">To replace a tag's copy with the agency's current VAST, re-sync it after opening.</p>
        <div class="review-actions">
          <button data-action="review-cancel" @click=${on.cancel}>Cancel</button>
          <button data-action="review-open" class="primary" @click=${on.open}>Open</button>
        </div>
      </div>
    </div>`;
}
