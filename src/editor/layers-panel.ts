// The layers panel (§6.1): the top layer first. A template of the project and the Ui; every change goes
// out through PanelEvents. Names are bound as values and text, never as HTML.
import { html, type TemplateResult } from 'lit-html';
import type { Layer } from '../creative/creative';
import type { Project } from '../project/project';
import { deleteLayers, duplicateLayers, reorder, updateLayer } from './actions';
import type { Ui } from './app';

export type PanelEvents = {
  select(ids: string[]): void;
  /** One undo step. */
  commit(f: (p: Project) => Project): void;
  /** Pick another image for an image layer (the app owns the file dialog and the assets). */
  replaceImage?(id: string): void;
};

const KIND: Record<Layer['content']['kind'], string> = { text: 'T', box: 'B', image: 'I', card: 'Q', marquee: 'M' };

export function layersPanel(p: Project, ui: Ui, on: PanelEvents): TemplateResult {
  const layers = [...p.creative.layers].reverse();
  if (!layers.length) return html`<p class="empty">No layers yet. Add text, a box or an image.</p>`;
  const last = layers.length - 1;

  const select = (e: MouseEvent | KeyboardEvent, id: string): void =>
    on.select(!e.shiftKey ? [id] : ui.selection.includes(id) ? ui.selection.filter(x => x !== id) : [...ui.selection, id]);
  const button = (l: Layer, action: string, label: string, glyph: string, disabled: boolean, f: () => void) => html`
    <button data-action=${action} title=${label} aria-label=${`${label} ${l.name}`} ?disabled=${disabled}
      @click=${(e: Event) => { e.stopPropagation(); f(); }}>${glyph}</button>`;

  // Renaming is local to the row's input: read-only (and click-through) until a double-click.
  const rename = (e: Event): void => {
    const input = (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('.row-name')!;
    input.readOnly = false;
    input.focus();
    input.select();
  };
  const renamed = (e: Event, l: Layer): void => {
    const input = e.target as HTMLInputElement;
    const name = input.value.trim();
    input.readOnly = true;
    if (!name || name === l.name) { input.value = l.name; return; }
    on.commit(q => updateLayer(q, l.id, x => ({ ...x, name })));
  };
  const nameKey = (e: KeyboardEvent, l: Layer): void => {
    const input = e.target as HTMLInputElement;
    if (input.readOnly) return;
    if (e.key === 'Escape') { input.value = l.name; input.readOnly = true; input.blur(); }
    if (e.key === 'Enter') input.blur(); // a blur with a changed value fires change
  };

  return html`
    <ul class="layers-list" role="listbox" aria-multiselectable="true" aria-label="Layers">
      ${layers.map((l, i) => html`
        <li data-layer=${l.id} role="option" tabindex="0" aria-selected=${String(ui.selection.includes(l.id))}
          @click=${(e: MouseEvent) => select(e, l.id)} @dblclick=${rename}
          @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) select(e, l.id); }}>
          <span class="row-kind" title=${l.content.kind}>${KIND[l.content.kind]}</span>
          <input class="row-name" readonly tabindex="-1" aria-label="Layer name" .value=${l.name}
            @change=${(e: Event) => renamed(e, l)} @keydown=${(e: KeyboardEvent) => nameKey(e, l)}
            @blur=${(e: Event) => { (e.target as HTMLInputElement).readOnly = true; }}>
          <span class="row-actions">
            ${button(l, 'up', 'Bring forward', '↑', i === 0, () => on.commit(q => reorder(q, l.id, 'up')))}
            ${button(l, 'down', 'Send backward', '↓', i === last, () => on.commit(q => reorder(q, l.id, 'down')))}
            ${button(l, 'duplicate', 'Duplicate', '⊕', false, () => {
              let made: string[] = [];
              on.commit(q => { const d = duplicateLayers(q, [l.id]); made = d.ids; return d.project; });
              on.select(made);
            })}
            ${button(l, 'delete', 'Delete', '×', false, () => on.commit(q => deleteLayers(q, [l.id])))}
          </span>
        </li>`)}
    </ul>`;
}
