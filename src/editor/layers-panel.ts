// The layers panel (§6.1): the top layer first, and a group as a row with its layers under it. A
// template of the project and the Ui; every change goes out through PanelEvents. Names are bound as
// values and text, never as HTML.
import { html, nothing, type TemplateResult } from 'lit-html';
import { BOX, EYE, EYE_OFF, IMAGE, LOCK, MARQUEE, QR, QUESTION, TEXT } from './icons';
import { meets, whereOf } from '../creative/orientation';
import { KIND_NAMES, placeBadge, shapeBadge, viewer as viewing } from './canvas';
import type { Layer } from '../creative/creative';
import type { Group, Project } from '../project/project';
import { deleteLayers, duplicateLayers, eventName, reorder, toggleHidden, toggleLocked, updateLayer } from './actions';
import type { Ui } from './app';
import { groupLayers, groupOf, moveRow, panelOf, pressSelection, renameGroup, reorderGroup, toggleSelection, ungroup, wholeGroup, type Row } from './groups';
import { w } from './words';

export type PanelEvents = {
  select(ids: string[]): void;
  /** One undo step. */
  commit(f: (p: Project) => Project): void;
  /** Amends the last undo step instead: a colour being picked. */
  amend?(f: (p: Project) => Project): void;
  /** Pick another image for an image layer (the app owns the file dialog and the assets). */
  replaceImage?(id: string): void;
  /** Why a change was not made, for the banner. */
  refuse?(message: string): void;
  /** Show the selected card's thank-you on the canvas, or its question again. */
  showThanks?(on: boolean): void;
  /** `false`: the host sets the answer link, so the Ad panel doesn't offer it. */
  answers?: boolean;
};

/** A layer's kind, drawn as the Add menu draws it. */
const KIND: Record<Layer['content']['kind'], TemplateResult> = { text: TEXT, box: BOX, image: IMAGE, card: QUESTION, marquee: MARQUEE, qr: QR };

// Row drag, after Promovolve's wireRowDrag. One drag at a time, so the source lives here from dragstart
// to dragend, and an aborted drag leaves nothing behind.
// ponytail: only the dragged row moves, not the whole selection; a group moves by its group row.
let dragging: Row | undefined;
let pressed: Element | null = null; // where the last press was, since dragstart fires on the row itself
/** The row under a drag of a row; a drag of files from the computer never is one. */
const rowOf = (e: DragEvent): HTMLElement | null =>
  e.dataTransfer?.types.includes('Files') ? null : ((e.target as Element).closest?.<HTMLElement>('li[data-layer], li[data-group]') ?? null);
const asRow = (li: HTMLElement): Row => (li.dataset.group ? { group: li.dataset.group } : { layer: li.dataset.layer! });
const placeOf = (li: HTMLElement, e: DragEvent): 'above' | 'below' => {
  const r = li.getBoundingClientRect();
  return e.clientY < r.top + r.height / 2 ? 'above' : 'below';
};
const unmark = (e: Event): void =>
  (e.currentTarget as HTMLElement).querySelectorAll('.drop-above, .drop-below').forEach(li => li.classList.remove('drop-above', 'drop-below'));

export function layersPanel(p: Project, ui: Ui, on: PanelEvents): TemplateResult {
  const layers = [...p.creative.layers].reverse();
  const viewer = viewing(ui); // a frame size or place showing one viewer's ad greys what is for the other
  if (!layers.length) return html`<p class="empty">${w('No layers yet. Add text, a QR code, a question, a box, an image or a marquee with Add.')}</p>`;

  const select = (e: MouseEvent | KeyboardEvent, ids: string[]): void =>
    on.select(e.shiftKey ? toggleSelection(ui.selection, ids) : ids);
  /** `aria`: the label with the row's name in it. */
  const button = (aria: string, action: string, label: string, glyph: string, disabled: boolean, f: () => void) => html`
    <button data-action=${action} title=${label} aria-label=${aria} ?disabled=${disabled}
      @click=${(e: Event) => { e.stopPropagation(); f(); }}>${glyph}</button>`;
  const group = (): void => {
    const r = groupLayers(p, ui.selection);
    if ('error' in r) { on.refuse?.(r.error); return; }
    on.commit(() => r.project);
    on.select(pressSelection(r.project, r.project.groups[r.project.groups.length - 1].layers[0]));
  };

  // Renaming is local to the row's input: read-only (and click-through) until a double-click.
  const rename = (e: Event): void => {
    if ((e.currentTarget as HTMLElement).dataset.panels !== undefined) return; // named for its shrink
    const input = (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('.row-name')!;
    input.readOnly = false;
    input.focus();
    input.select();
  };
  const renamed = (e: Event, old: string, apply: (name: string) => void): void => {
    const input = e.target as HTMLInputElement;
    const name = input.value.trim();
    input.readOnly = true;
    if (!name || name === old) { input.value = old; return; }
    apply(name);
  };
  const nameKey = (e: KeyboardEvent, old: string): void => {
    const input = e.target as HTMLInputElement;
    if (input.readOnly) return;
    if (e.key === 'Escape') { input.value = old; input.readOnly = true; input.blur(); }
    if (e.key === 'Enter') input.blur(); // a blur with a changed value fires change
  };
  /** The parts every row has. `ids` is what a click on the row selects. */
  const row = (ids: string[], name: string, label: string, kind: TemplateResult, apply: (name: string) => void, actions: TemplateResult,
    move: (q: Project, dir: 'up' | 'down') => Project) => ({
    click: (e: MouseEvent) => select(e, ids),
    // On the row itself (not its name being typed): Up/Down go to the next row and select it; Alt+Up/Down
    // move the row (the keys' way of dragging it), keeping the focus; Enter selects, and on the row
    // already selected, renames it.
    key: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      const li = e.currentTarget as HTMLElement;
      if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.key === 'ArrowUp' ? 'up' : 'down';
        if (move(p, dir) === p) return;
        const list = li.parentElement!;
        const at = li.dataset.layer ? `[data-layer="${li.dataset.layer}"]` : `[data-group="${li.dataset.group}"]`;
        on.commit(q => move(q, dir));
        list.querySelector<HTMLElement>(at)?.focus(); // the rows are redrawn in their new order
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation(); // not a nudge of the selection
        const all = [...li.parentElement!.querySelectorAll<HTMLElement>('li[role="option"]')];
        const next = all[all.indexOf(li) + (e.key === 'ArrowDown' ? 1 : -1)];
        next?.focus();
        next?.click();
      } else if (e.key === 'Enter') {
        const only = ids.length === ui.selection.length && ids.every(id => ui.selection.includes(id));
        if (only) rename(e); else select(e, ids);
      }
    },
    body: html`
      ${kind}
      <input class="row-name" readonly tabindex="-1" aria-label=${label} title=${name} .value=${name}
        @change=${(e: Event) => renamed(e, name, apply)} @keydown=${(e: KeyboardEvent) => nameKey(e, name)}
        @blur=${(e: Event) => { (e.target as HTMLInputElement).readOnly = true; }}>
      <span class="row-actions">${actions}</span>`,
  });

  const groupRow = (g: Group): TemplateResult => {
    const r = row(pressSelection(p, g.layers[0]), g.name, w('Group name'), html`<span class="row-kind" title=${w('group')}>G</span>`,
      name => on.commit(q => renameGroup(q, g.id, name)), html`
        ${button(w('Bring forward {name}', { name: g.name }), 'up', w('Bring forward'), '↑', reorderGroup(p, g.id, 'up') === p, () => on.commit(q => reorderGroup(q, g.id, 'up')))}
        ${button(w('Send backward {name}', { name: g.name }), 'down', w('Send backward'), '↓', reorderGroup(p, g.id, 'down') === p, () => on.commit(q => reorderGroup(q, g.id, 'down')))}
        ${button(w('Ungroup {name}', { name: g.name }), 'ungroup', w('Ungroup'), '⇲', false, () => on.commit(q => ungroup(q, g.id)))}`,
      (q, dir) => reorderGroup(q, g.id, dir));
    return html`
      <li data-group=${g.id} role="option" tabindex="0" draggable="true" aria-selected=${String(wholeGroup(p, ui.selection) === g)} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        @click=${r.click} @dblclick=${rename} @keydown=${r.key}>${r.body}</li>`;
  };
  // No up/down buttons, so the narrow panel has room for the name: a row is dragged, or moved with Alt+Up/Down
  // (a grouped layer stopping at its group's edges).
  // A squeezeback's panels are one row (at the topmost), named for their shrink: selected, hidden, locked and
  // deleted together. ponytail: not dragged or moved with Alt; add that if panels need restacking.
  const layerRow = (l: Layer, grouped: boolean): TemplateResult => {
    const shrink = p.creative.events.find(e => e.id === panelOf(l));
    const ids = shrink ? pressSelection(p, l.id) : [l.id];
    /** What delete, hide and lock act on: every panel, the corner a layout leaves out too. */
    const every = shrink ? p.creative.layers.filter(x => panelOf(x) === shrink.id).map(x => x.id) : ids;
    const name = shrink ? w('{event} panels', { event: eventName(shrink) }) : l.name;
    const r = row(ids, name, w('Layer name'), html`<span class="row-kind" title=${KIND_NAMES[l.content.kind]}>${KIND[l.content.kind]}</span>`,
      name => on.commit(q => updateLayer(q, l.id, x => ({ ...x, name }))), html`
        ${shrink ? '' : button(w('Duplicate {name}', { name }), 'duplicate', w('Duplicate'), '⧉', false, () => {
          let made: string[] = [];
          on.commit(q => { const d = duplicateLayers(q, [l.id]); made = d.ids; return d.project; });
          on.select(made);
        })}
        ${button(w('Delete {name}', { name }), 'delete', w('Delete'), '×', false, () => on.commit(q => deleteLayers(q, every)))}`,
      (q, dir) => (shrink ? q : reorder(q, l.id, dir)));
    const where = whereOf(p.creative, l);
    const hidden = every.every(id => p.hidden?.includes(id));
    const locked = every.every(id => p.locked?.includes(id));
    /** Each of the row's layers not already so, so they all end up the same. */
    const all = (f: (q: Project, id: string) => Project, now: (id: string) => boolean, on_: boolean) => (q: Project) =>
      every.filter(id => now(id) === on_).reduce(f, q);
    // Always there when on, so a hidden or locked layer can be told at a glance; on hover otherwise.
    const toggle = (action: string, on_: boolean, aria: string, title: string, icon: TemplateResult, f: (q: Project) => Project) => html`
      <button class="row-toggle" data-action=${action} aria-pressed=${String(on_)} aria-label=${aria} title=${title}
        @click=${(e: Event) => { e.stopPropagation(); on.commit(f); }}>${icon}</button>`;
    return html`
      <li data-layer=${l.id} ?data-panels=${!!shrink} class=${grouped ? 'in-group' : ''} role="option" tabindex="0" draggable=${shrink ? 'false' : 'true'}
        aria-selected=${String(ids.every(id => ui.selection.includes(id)))} ?data-hidden=${hidden} ?data-locked=${locked} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        ?data-other-shape=${!meets(where, viewer)}
        @click=${r.click} @dblclick=${rename} @keydown=${r.key}>${r.body}${shapeBadge(where.orientation)}${placeBadge(where.placement)}
        <span class="row-toggles">
          ${toggle('hide', hidden, hidden ? w('Show {name}', { name }) : w('Hide {name}', { name }), hidden ? w('Hidden: not in the ad. Show') : w('Hide: leave it out of the ad'), hidden ? EYE_OFF : EYE,
            all(toggleHidden, id => !!p.hidden?.includes(id), hidden))}
          ${toggle('lock', locked, locked ? w('Unlock {name}', { name }) : w('Lock {name}', { name }), locked ? w('Locked on the canvas. Unlock') : w('Lock on the canvas'), LOCK,
            all(toggleLocked, id => !!p.locked?.includes(id), locked))}
        </span></li>`;
  };

  const drag = {
    pointerdown: (e: Event) => { pressed = e.target as Element; },
    dragstart: (e: DragEvent) => {
      const li = rowOf(e);
      if (!li || pressed?.closest('button, input:not([readonly])')) { e.preventDefault(); return; }
      dragging = asRow(li);
      // Firefox starts no drag without data. Not text/plain, which a text field would take if the row is let go over it.
      e.dataTransfer?.setData('application/x-cuelay-row', li.dataset.layer ?? li.dataset.group!);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    },
    dragover: (e: DragEvent) => {
      const li = rowOf(e);
      if (!dragging || !li) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const place = placeOf(li, e);
      unmark(e);
      li.classList.add(`drop-${place}`);
    },
    drop: (e: DragEvent) => {
      const li = rowOf(e);
      const source = dragging;
      if (!source || !li) return;
      e.preventDefault();
      unmark(e);
      dragging = undefined;
      const target = asRow(li);
      const place = placeOf(li, e);
      if (moveRow(p, source, target, place) !== p) on.commit(q => moveRow(q, source, target, place));
    },
    dragend: (e: Event) => { dragging = undefined; unmark(e); },
  };

  // A group's layers are next to each other, so its row goes above the first of them.
  let open: Group | undefined;
  return html`
    ${layers.length < 2 ? nothing : html`<div class="layers-bar">
      <button data-action="group" title=${w('Group the selected layers ({key})', { key: 'Ctrl/⌘+G' })} ?disabled=${ui.selection.length < 2} @click=${group}>${w('Group')}</button>
      ${ui.selection.length < 2 ? html`<span class="hint" data-field="group-hint">${w('Shift-click to pick two or more')}</span>` : nothing}
    </div>`}
    <ul class="layers-list" role="listbox" aria-multiselectable="true" aria-label=${w('Layers')}
      @pointerdown=${drag.pointerdown} @dragstart=${drag.dragstart} @dragover=${drag.dragover} @drop=${drag.drop} @dragend=${drag.dragend}>
      ${layers.map((l, i) => {
        const shrink = panelOf(l);
        if (shrink && layers.findIndex(x => panelOf(x) === shrink) !== i) return ''; // the panels' row is at the topmost
        const g = groupOf(p, l.id);
        const head = g && g !== open ? groupRow(g) : '';
        open = g;
        return html`${head}${layerRow(l, !!g)}`;
      })}
    </ul>`;
}
