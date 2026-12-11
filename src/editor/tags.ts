// The tags list and the tag panel (§5.2, §6.4): where the creative runs, what was copied from the agency's
// VAST, and the tag's own text variables. Templates only: the snapshot itself (async) is the app's, and
// every change goes out through TagEvents. Agency strings are bound as text and values, never as HTML.
import { html, nothing, type TemplateResult } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';
import { live } from 'lit-html/directives/live.js';
import type { Project } from '../project/project';
import { tagVariables } from '../project/ad';
import { checkTag, type Tag } from '../vast/tag';
import { verificationSummary } from '../vast/vast';
import { isHttpUrl } from '../protocol/messages';
import { deleteTag, updateTag } from './actions';
import type { Ui } from './app';
import { section } from './properties';

/** The tag in the panel, else the first: ui.tag is cleared while a layer is selected, and a QR code still needs a click-through. */
export const tagInView = (p: Project, ui: Ui): Tag | undefined => p.tags.find(t => t.id === ui.tag) ?? p.tags[0];

export type Source = { url: string } | { xml: string };
/** Where the snapshot being taken stands. `blocked` is the URL the browser could not fetch. */
export type TagSetup = { busy: boolean; blocked?: string; /** What is typed in the new tag's VAST URL field. */ url?: string };
export type TagEvents = {
  /** '' is the new-tag form; undefined closes the panel. */
  select(tag: string | undefined): void;
  /** One undo step. */
  commit(f: (p: Project) => Project): void;
  /** The new tag's VAST URL field changed: Take snapshot waits for an http(s) URL. */
  url(url: string): void;
  /** Take a snapshot for the selected tag (re-sync) or the new one. */
  snapshot(source: Source): void;
  /** The XML of the URL that could not be fetched: the same snapshot goes on from there. */
  paste(xml: string): void;
  useReference(url: string): void;
};

type Control = HTMLInputElement | HTMLTextAreaElement;
const control = (e: Event) => e.target as Control;
/** A value not taken: the reason under the field (editor.css), until it is changed again. `old` puts a one-line field back. */
function refuse(e: Event, message: string, old?: string): false {
  const el = control(e);
  if (old !== undefined) el.value = old;
  el.closest('label')!.dataset.error = message;
  el.setAttribute('aria-invalid', 'true');
  return false;
}
/** A change clears the last reason; returns the event, to read the field from. */
function accept(e: Event): Event {
  delete control(e).closest('label')!.dataset.error;
  control(e).removeAttribute('aria-invalid');
  return e;
}
/** The value of another field of the panel the pressed button is in. */
const fieldValue = (e: Event, name: string): string =>
  (e.currentTarget as HTMLElement).closest('.tag-panel')!.querySelector<Control>(`[data-field="${name}"]`)!.value;
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One `name = value` per line. A value can't hold a line break. On a bad line, its number too (for a panel that
 * says it in its own words). */
export function parseVariableLines(text: string): Record<string, string> | { error: string; line: number } {
  const pairs: [string, string][] = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    const at = line.indexOf('=');
    if (at < 0) return { error: `Line ${i + 1}: write name = value`, line: i + 1 };
    pairs.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
  }
  // fromEntries defines own properties, so "__proto__" is a name like any other.
  return Object.fromEntries(pairs);
}

export function tagsList(p: Project, ui: Ui, on: TagEvents): TemplateResult {
  const row = (t: Tag): TemplateResult => {
    const n = checkTag(t.snapshot, p.creative, tagVariables(t, p)).length;
    const pick = (): void => on.select(ui.tag === t.id ? undefined : t.id);
    return html`
      <li data-tag=${t.id} data-warnings=${n || nothing} role="option" tabindex="0" aria-selected=${String(ui.tag === t.id)}
        @click=${pick} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') pick(); }}>
        <span class="row-name">${t.name}</span>
        ${n ? html`<span class="warn" title=${`${count(n, 'check')} to look at`}>⚠ ${n}</span>` : nothing}
      </li>`;
  };
  return html`
    <section class="tags">
      <header><h3>Tags</h3><button data-action="add-tag" @click=${() => on.select('')}>Add tag</button></header>
      ${p.tags.length
        ? html`<ul class="tags-list" role="listbox" aria-label="Tags">${p.tags.map(row)}</ul>`
        : html`<p class="empty">No tags yet. A tag is one place the ad runs.</p>`}
    </section>`;
}

const pasteXml = (label: string, setup: TagSetup, on: TagEvents): TemplateResult => html`
  <label class="field stack"><span>${label}</span><textarea data-field="tag-xml" rows="4" spellcheck="false"></textarea></label>
  <button data-action="snapshot-xml" ?disabled=${setup.busy} @click=${(e: Event) => on.snapshot({ xml: fieldValue(e, 'tag-xml') })}>Snapshot from XML</button>`;

/** The snapshot in flight, and the paste prompt for a URL the browser could not fetch (a fresh field per URL). */
const progress = (setup: TagSetup, on: TagEvents): TemplateResult => html`
  ${setup.busy ? html`<p class="note" role="status">Taking the snapshot…</p>` : nothing}
  ${setup.blocked === undefined ? nothing : keyed(setup.blocked, html`
    <label class="field stack blocked"><span>The browser could not fetch ${setup.blocked} (blocked or offline). Paste its XML:</span>
      <textarea data-field="paste-xml" rows="4" spellcheck="false"></textarea></label>
    <button data-action="paste" ?disabled=${setup.busy} @click=${(e: Event) => on.paste(fieldValue(e, 'paste-xml'))}>Continue with this XML</button>`)}`;

function newTag(setup: TagSetup, on: TagEvents): TemplateResult {
  const ready = isHttpUrl((setup.url ?? '').trim());
  const typed = (e: Event): void => on.url(control(e).value);
  return html`
    <div class="tag-panel">
      <h2 class="props-title"><span>New tag</span></h2>
      ${section('Agency VAST', html`
        <p class="note">The VAST is fetched once, now. Its video files and tracking URLs are copied into the export.</p>
        <label class="field stack"><span>VAST URL</span>
          <input type="url" data-field="tag-url" placeholder="https://…" spellcheck="false" @input=${typed} @change=${typed}></label>
        <button data-action="snapshot" ?disabled=${setup.busy || !ready} title=${ready ? '' : 'Enter the agency’s VAST URL (http or https)'}
          @click=${(e: Event) => on.snapshot({ url: fieldValue(e, 'tag-url').trim() })}>Take snapshot</button>
        ${pasteXml('or paste the VAST XML', setup, on)}
        ${progress(setup, on)}`)}
    </div>`;
}

function existing(p: Project, tag: Tag, setup: TagSetup, on: TagEvents): TemplateResult {
  /**
   * Commits the change, or says on the field why the tag can't be like that. A one-line field goes back to
   * `old`; a list (no `old`) keeps what was typed, to be fixed.
   */
  const set = (e: Event, f: (t: Tag) => Tag, old?: string): boolean => {
    const r = updateTag(p, tag.id, f);
    if ('error' in r) return refuse(e, r.error, old);
    on.commit(() => r);
    return true;
  };
  const name = (e: Event): void => {
    const v = control(accept(e)).value.trim();
    if (v) set(e, t => ({ ...t, name: v }), tag.name); else refuse(e, 'A tag needs a name', tag.name);
  };
  const id = (e: Event): void => {
    const v = control(accept(e)).value.trim().replace(/^vast\//, '').replace(/\.xml$/, '');
    if (v === tag.id) control(e).value = v;
    else if (set(e, t => ({ ...t, id: v }), tag.id)) on.select(v);
  };
  const click = (e: Event): void => {
    const v = control(accept(e)).value.trim();
    set(e, t => { const { clickThrough: _, ...rest } = t; return v ? { ...rest, clickThrough: v } : rest; }, tag.clickThrough ?? '');
  };
  const qr = (e: Event): void => {
    const v = control(accept(e)).value.trim();
    set(e, t => { const { qr: _, ...rest } = t; return v ? { ...rest, qr: v } : rest; }, tag.qr ?? '');
  };
  const layerClick = (e: Event): void => {
    const v = control(accept(e)).value.trim();
    set(e, t => { const { click: _, ...rest } = t; return v ? { ...rest, click: v } : rest; }, tag.click ?? '');
  };
  const answers = (e: Event): void => {
    const v = control(accept(e)).value.trim();
    set(e, t => { const { answers: _, ...rest } = t; return v ? { ...rest, answers: v } : rest; }, tag.answers ?? '');
  };
  const impressions = (e: Event): void => {
    const urls = control(accept(e)).value.split('\n').map(x => x.trim()).filter(Boolean);
    set(e, t => ({ ...t, extraImpressions: urls }));
  };
  // ponytail: one `name = value` per line, so a value can't hold a line break. A table of fields if one ever must.
  const variables = (e: Event): void => {
    const vars = parseVariableLines(control(accept(e)).value);
    if ('error' in vars) { refuse(e, vars.error); return; }
    set(e, t => { const { variables: _, ...rest } = t; return Object.keys(vars).length ? { ...rest, variables: vars } : rest; });
  };

  const s = tag.snapshot;
  const { m, linear } = s;
  const pasted = !('url' in s.source);
  const checks = checkTag(s, p.creative, tagVariables(tag, p));
  const scripts = m.verifications.map(verificationSummary).flatMap(v => v.scripts.map(u => `${v.vendor} — ${u}`));
  const video = (linear.mediaFiles.find(f => f.attrs.type?.toLowerCase() === 'video/mp4') ?? linear.mediaFiles[0])?.url;
  const view = m.viewable.viewable.length + m.viewable.notViewable.length + m.viewable.undetermined.length;
  // The two lists are not live(): lit rewrites them only when the stored value changes, so a refused list or an
  // unrelated redraw leaves the user's lines in place to fix. The one-line fields revert (live) on a refusal.
  return html`
    <div class="tag-panel">
      <h2 class="props-title"><span>${tag.name}</span><small>tag</small></h2>
      ${section('Tag', html`
        <label class="field"><span>Name</span><input data-field="tag-name" .value=${live(tag.name)} @change=${name}></label>
        <label class="field"><span>File name</span>
          <span class="file-name">vast/<input data-field="tag-id" spellcheck="false" title="Ad ops paste this URL; renaming it after trafficking breaks it"
            .value=${live(tag.id)} @change=${id}>.xml</span></label>
        <label class="field stack"><span>Click-through</span>
          <input type="url" data-field="tag-click" placeholder=${linear.clickThrough ?? ''} .value=${live(tag.clickThrough ?? '')} @change=${click}></label>
        <label class="field stack"><span>QR URL</span>
          <input type="url" data-field="tag-qr" spellcheck="false" placeholder=${p.qr ?? 'Empty: the ad\'s, else each code\'s own URL, else the click-through'}
            .value=${live(tag.qr ?? '')} @change=${qr}></label>
        <label class="field stack"><span>Click URL (layers)</span>
          <input type="url" data-field="tag-layer-click" spellcheck="false" placeholder=${p.click ?? 'Empty: the ad\'s, else each layer\'s own URL, else the click-through'}
            .value=${live(tag.click ?? '')} @change=${layerClick}></label>
        <label class="field stack"><span>Extra impression URLs, one per line</span>
          <textarea data-field="tag-impressions" rows="2" spellcheck="false" .value=${tag.extraImpressions.join('\n')} @change=${impressions}></textarea></label>
        <label class="field stack"><span>Text variables, one name = value per line</span>
          <textarea data-field="tag-vars" rows="3" spellcheck="false" placeholder="price = ¥980"
            .value=${Object.entries(tag.variables ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n')} @change=${variables}></textarea></label>
        <label class="field stack"><span>Answer link</span>
          <input type="url" data-field="tag-answers" spellcheck="false" placeholder="https://…?card={card}&choice={choice}"
            .value=${live(tag.answers ?? '')} @change=${answers}></label>
        <p class="props-hint" data-field="tag-answers-hint">When a viewer answers a question card, the ad loads this link once:
          {choice} becomes the choice's number (or skip), {card} the card. It sends the card and the choice, nothing about the viewer.</p>`)}
      ${checks.length ? section('Checks', html`<ul class="checks">${checks.map(c => html`<li data-code=${c.code}>${c.message}</li>`)}</ul>`) : nothing}
      ${section('Snapshot', html`
        <p class="note">Snapshot ${new Date(s.takenAt).toLocaleString()} from ${'url' in s.source ? s.source.url : 'pasted XML'}</p>
        <p class="note">${linear.adTitle} · ${linear.duration} s</p>
        <p class="note">${count(linear.mediaFiles.length, 'video file')}</p>
        <p class="note">${count(m.impressions.length, 'impression')} · ${count(m.tracking.length, 'tracking event')} · ${count(m.clickTracking.length, 'click tracker')} · ${view} viewability</p>
        <button data-action="resync" ?disabled=${pasted || setup.busy} title=${pasted ? 'Pasted XML: paste it again to re-sync' : ''}
          @click=${() => { if ('url' in s.source) on.snapshot({ url: s.source.url }); }}>Re-sync</button>
        ${pasted ? pasteXml('Paste the VAST XML again to re-sync', setup, on) : nothing}
        ${progress(setup, on)}
        <button data-action="use-reference" ?disabled=${!video} @click=${() => { if (video) on.useReference(video); }}>Use this video as the reference</button>`)}
      ${section("Measurement scripts this VAST loads on the publisher's page", scripts.length
        ? html`<ul class="scripts">${scripts.map(x => html`<li>${x}</li>`)}</ul>`
        : html`<p class="note scripts">None</p>`)}
      <section class="props"><button data-action="delete-tag" @click=${() => on.commit(q => deleteTag(q, tag.id))}>Delete tag</button></section>
    </div>`;
}

/** The panel for `ui.tag`: a tag's fields, or (for '' and for a tag that is gone) the new-tag form. */
export function tagPanel(p: Project, ui: Ui, setup: TagSetup, on: TagEvents): TemplateResult {
  const tag = p.tags.find(t => t.id === ui.tag);
  // Keyed by tag: another tag gets fresh fields, so text typed for one never shows on another.
  return html`${keyed(tag?.id ?? '', tag ? existing(p, tag, setup, on) : newTag(setup, on))}`;
}
