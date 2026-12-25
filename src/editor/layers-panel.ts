// The layers panel (§6.1): the top layer first, and a group as a row with its layers under it. A
// template of the project and the Ui; every change goes out through PanelEvents. Names are bound as
// values and text, never as HTML.
import { html, nothing, type TemplateResult } from 'lit-html';
import { BOX, EYE, EYE_OFF, IMAGE, LOCK, MARQUEE, QR, QUESTION, SHAPE_ICONS, TEXT } from './icons';
import { meets, whereOf } from '../creative/orientation';
import { KIND_NAMES, placeBadge, shapeBadge, viewer as viewing } from './canvas';
import type { Layer } from '../creative/creative';
import type { Group, Project } from '../project/project';
import { boxesFor, droppedLink, eventName, putInBox, reorder, scanClash, toggleHidden, toggleLocked, updateLayer } from './actions';
import type { Ui } from './app';
import { groupOf, moveRow, panelOf, pressSelection, renameGroup, reorderGroup, toggleSelection, wholeGroup, type Row } from './groups';
import { w } from './words';
import { contentsOf } from '../creative/boxes';

export type PanelEvents = {
  select(ids: string[]): void;
  /** One undo step. */
  commit(f: (p: Project) => Project): void;
  /** Amends the last undo step instead: a colour being picked. */
  amend?(f: (p: Project) => Project): void;
  /** Pick another image for an image layer (the app owns the file dialog and the assets). */
  replaceImage?(id: string): void;
  /** Cut the subject out of an image layer's picture; absent where the result could not be stored. */
  removeBackground?(id: string): void;
  /** A picture's shape (width over height) by its src, once shown. */
  shapeOf?(src: string): number | undefined;
  /** Why a change was not made, or what one that was made cost (a link a box could not keep), for the banner. */
  refuse?(message: string): void;
  /** Show the selected card's thank-you on the canvas, or its question again. */
  showThanks?(on: boolean): void;
  /** `false`: the host sets the answer link, so the Ad panel doesn't offer it. */
  answers?: boolean;
  /** `false`: the host's players don't read AdParameters, so the Ad panel offers no QR URL or Click URL. */
  adUrls?: boolean;
  /** `true`: the host reports member scans, so a QR code's panel offers one (AppDeps.scans). */
  scans?: boolean;
  /** Shows what a member's scan puts on the screen: in the preview, started when it isn't running. */
  tryScan?(): void;
  /** Picks an image that shows on the screen when a member scans the QR layer `qr`. */
  addScanImage?(qr: string): void;
  /** `false`: the host's players always have the ad's shape, so a layer's panel offers no pins (AppDeps.pins). */
  pins?: boolean;
};

/** A layer's kind, drawn as the Add menu draws it. */
const KIND: Record<Exclude<Layer['content']['kind'], 'shape'>, TemplateResult> = { text: TEXT, box: BOX, image: IMAGE, card: QUESTION, marquee: MARQUEE, qr: QR };

// Row drag, after Promovolve's wireRowDrag. One drag at a time, so the source lives here from dragstart
// to dragend, and an aborted drag leaves nothing behind.
// ponytail: only the dragged row moves, not the whole selection; a group moves by its group row.
let dragging: Row | undefined;
let pressed: Element | null = null; // where the last press was, since dragstart fires on the row itself
/** The row under a drag of a row; a drag of files from the computer never is one. */
const rowOf = (e: DragEvent): HTMLElement | null =>
  e.dataTransfer?.types.includes('Files') ? null : ((e.target as Element).closest?.<HTMLElement>('li[data-layer], li[data-group]') ?? null);
const asRow = (li: HTMLElement): Row => (li.dataset.group ? { group: li.dataset.group } : { layer: li.dataset.layer! });
const draggedLayer = (p: Project): Layer | undefined => p.creative.layers.find(l => dragging && 'layer' in dragging && l.id === dragging.layer);
const fits = (p: Project, l: Layer | undefined, box?: string): boolean => !!l && boxesFor(p.creative, l).some(b => b.id === box);
/** The row's upper or lower half; on a box that can hold the dragged layer, its middle is `in` and its edges are beside it. */
const placeOf = (p: Project, li: HTMLElement, e: DragEvent): 'above' | 'below' | 'in' => {
  const r = li.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
  if (y >= 0.25 && y < 0.75 && fits(p, draggedLayer(p), li.dataset.layer)) return 'in';
  return y < 0.5 ? 'above' : 'below';
};
const MARKS = ['drop-above', 'drop-below', 'drop-in', 'drop-under'];
const unmark = (e: Event): void =>
  (e.currentTarget as HTMLElement).querySelectorAll(MARKS.map(c => `.${c}`).join()).forEach(li => li.classList.remove(...MARKS));

export function layersPanel(p: Project, ui: Ui, on: PanelEvents): TemplateResult {
  // Top first; what is in a box is listed right under it, its own top first.
  const layers = [...p.creative.layers].reverse().flatMap(l => (l.inBox ? [] : [l, ...contentsOf(p.creative.layers, l.id).reverse()]));
  const viewer = viewing(ui); // a frame size or place showing one viewer's ad greys what is for the other
  if (!layers.length) return html`<p class="empty">${w('No layers yet. Add text, a QR code, a question, a box, an image, a marquee or a shape from Layers.')}</p>`;

  const select = (e: MouseEvent | KeyboardEvent, ids: string[]): void =>
    on.select(e.shiftKey ? toggleSelection(ui.selection, ids) : ids);
  /** `aria`: the label with the row's name in it. */
  const button = (aria: string, action: string, label: string, glyph: string, disabled: boolean, f: () => void) => html`
    <button data-action=${action} title=${label} aria-label=${aria} ?disabled=${disabled}
      @click=${(e: Event) => { e.stopPropagation(); f(); }}>${glyph}</button>`;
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
      name => on.commit(q => renameGroup(q, g.id, name)), html``, // moved as a layer row is (dragged, Alt+Up/Down); ungrouped from Layers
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
    const name = shrink ? w('{event} bands', { event: eventName(shrink) }) : l.name;
    const r = row(ids, name, w('Layer name'), html`<span class="row-kind" title=${KIND_NAMES[l.content.kind]}>${l.content.kind === 'shape' ? SHAPE_ICONS[l.content.shape] : KIND[l.content.kind]}</span>`,
      // No duplicate or delete on the row: they took the name's room on the row being acted on. ⌘D, Delete and the
      // panel's 削除 do both.
      name => on.commit(q => updateLayer(q, l.id, x => ({ ...x, name }))), html``,
      (q, dir) => (shrink ? q : reorder(q, l.id, dir)));
    const where = whereOf(p.creative, l);
    // What is in a hidden or locked box is so with it (shippedCreative, the canvas): its row shows it, and its
    // toggle, which could not undo it, says whose it is.
    const holder = p.creative.layers.find(x => x.id === l.inBox);
    const withBox = (list?: string[]) => (holder && list?.includes(holder.id) ? holder.name : undefined);
    const hiddenWith = withBox(p.hidden), lockedWith = withBox(p.locked);
    const hidden = !!hiddenWith || every.every(id => p.hidden?.includes(id));
    const locked = !!lockedWith || every.every(id => p.locked?.includes(id));
    /** Each of the row's layers not already so, so they all end up the same. */
    const all = (f: (q: Project, id: string) => Project, now: (id: string) => boolean, on_: boolean) => (q: Project) =>
      every.filter(id => now(id) === on_).reduce(f, q);
    // Always there when on, so a hidden or locked layer can be told at a glance; on hover otherwise.
    const toggle = (action: string, on_: boolean, aria: string, title: string, icon: TemplateResult, f: (q: Project) => Project, off = false) => html`
      <button class="row-toggle" data-action=${action} aria-pressed=${String(on_)} aria-label=${aria} title=${title} ?disabled=${off}
        @click=${(e: Event) => { e.stopPropagation(); on.commit(f); }}>${icon}</button>`;
    return html`
      <li data-layer=${l.id} ?data-panels=${!!shrink} ?data-in-box=${!!l.inBox} class=${grouped ? 'in-group' : ''} role="option" aria-label=${name} tabindex="0" draggable=${shrink ? 'false' : 'true'}
        aria-selected=${String(ids.every(id => ui.selection.includes(id)))} ?data-hidden=${hidden} ?data-locked=${locked} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        ?data-other-shape=${!meets(where, viewer)}
        @click=${r.click} @dblclick=${rename} @keydown=${r.key}>${r.body}${shrink ? nothing : shapeBadge(where.orientation) /* a squeezeback is always landscape: the help says so */}${placeBadge(where.placement)}
        <span class="row-toggles">
          ${hiddenWith ? toggle('hide', true, w('Hidden with {box}', { box: hiddenWith }), w('Hidden with {box}', { box: hiddenWith }), EYE_OFF, q => q, true)
            : toggle('hide', hidden, hidden ? w('Show {name}', { name }) : w('Hide {name}', { name }), hidden ? w('Hidden: not in the ad. Show') : w('Hide: leave it out of the ad'), hidden ? EYE_OFF : EYE,
              all(toggleHidden, id => !!p.hidden?.includes(id), hidden))}
          ${lockedWith ? toggle('lock', true, w('Locked with {box}', { box: lockedWith }), w('Locked with {box}', { box: lockedWith }), LOCK, q => q, true)
            : locked ? toggle('lock', true, w('Unlock {name}', { name }), w('Locked on the canvas. Unlock'), LOCK, // only to undo a lock a file came with
              all(toggleLocked, id => !!p.locked?.includes(id), true)) : nothing}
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
      const place = placeOf(p, li, e);
      unmark(e);
      // The line goes where the row will land (moveRow): under a box is under the last of its contents, and what the
      // box can't hold lands beside it from a content row too.
      const from = draggedLayer(p), onto = li.dataset.layer, box = p.creative.layers.find(l => l.id === onto)?.inBox;
      const beside = box !== undefined && from?.inBox !== box && !fits(p, from, box);
      const last = contentsOf(p.creative.layers, (beside ? box : onto) ?? '')[0];
      const under = place === 'below' && last && (beside ? last.id === onto : from?.inBox !== onto);
      const row = (id: string) => (e.currentTarget as HTMLElement).querySelector(`[data-layer="${id}"]`)!;
      if (under) row(last.id).classList.add('drop-under');
      else if (beside) row(box).classList.add('drop-above');
      else li.classList.add(`drop-${place}`);
    },
    drop: (e: DragEvent) => {
      const li = rowOf(e);
      const source = dragging;
      if (!source || !li) return;
      e.preventDefault();
      unmark(e);
      const target = asRow(li);
      const place = placeOf(p, li, e);
      dragging = undefined;
      const q = moveRow(p, source, target, place);
      if (q === p) return;
      const clash = scanClash(q); // a QR code with a member scan, now where another scan's QR code shows
      if (clash) return on.refuse?.(clash);
      on.commit(() => q);
      const box = 'layer' in source ? q.creative.layers.find(l => l.id === source.layer)!.inBox : undefined;
      const put = box && 'layer' in source && putInBox(p, source.layer, box);
      if (put && 'dropped' in put && put.dropped) on.refuse?.(droppedLink(p, put.dropped, box)); // after the commit, which clears the banner
    },
    dragend: (e: Event) => { dragging = undefined; unmark(e); },
  };

  // A group's layers are next to each other, so its row goes above the first of them.
  let open: Group | undefined;
  return html`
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
