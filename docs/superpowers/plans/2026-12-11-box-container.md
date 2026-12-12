# A Box Holds Layers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A box layer can hold text, image and QR code layers that show, move, enter, exit and clip with it, in the editor and in the exported ad.

**Architecture:** A layer gets `inBox: "<box id>"` (the layer list stays flat, like `inBand`). The Stage draws contents inside the box's element, so the editor canvas (which draws with the Stage) and the exported overlay both get it. One pure function, `syncBoxes`, run from `withLayers` (every layer change in the editor passes through it), keeps each card whole: contents ride their box's moves, take its timing, sit right above it in the list, and go free when the box goes.

**Tech Stack:** TypeScript, lit-html, Vitest (happy-dom / jsdom).

**Spec:** `docs/superpowers/specs/2026-12-11-box-container-design.md`

## Global Constraints

- Kinds that may be in a box: `text`, `image`, `qr`. The holder's content kind is `box`. One level only.
- Neither a holder nor its contents may be a band, be in a band, or be in another box.
- A layer in a box has no `orientation`, `placement` (follows its box) and, unless it is a QR code, no `click`.
- Old projects and exports open and play exactly as before (`inBox` absent = today's behaviour).
- Refusals read `<path>: <problem>`; editor words go through `w()`.
- Test command for every task: `npx vitest run` (whole suite) and `npx tsc --noEmit`.

## Review Focus

1. A box and one of its contents both selected and dragged: the content must move once, not twice. → Task 3 test.
2. A box deleted, hidden or locked: its contents become free with the card's timing / are hidden / are locked with it. → Tasks 3 and 5 tests.
3. A card for one placement (`placement: 'screen'`) played on the web: its contents must go with it, not float free. → Task 1 test (`forPlayer`).
4. A QR code with a member scan put in a box: the scan still finds its QR code and the QR keeps its URL. → Task 4 test.
5. A project saved by an older editor with no `inBox` anywhere parses to the same creative. → Task 1 test.

---

### Task 1: `inBox` in the creative

**Files:**
- Modify: `src/creative/creative.ts` (Layer type ~line 57; the after-loop checks ~line 300; orientation/placement checks ~line 190)
- Modify: `src/creative/orientation.ts` (`follows`)
- Test: `src/creative/creative.test.ts`, `src/creative/orientation.test.ts`

**Interfaces:**
- Produces: `Layer.inBox?: string`; `BOX_KINDS: readonly ['text', 'image', 'qr']` exported from `creative.ts`; `follows(c, layer)` returns the box for a layer in a box.

- [ ] **Step 1: Write the failing tests** in `creative.test.ts`, a `describe('inBox')`:
  - `a text, image or QR code may be in a box` — a creative with box `b` and text `t` `{ inBox: 'b' }` parses and keeps `inBox: 'b'`.
  - `refused, by path` — each throws `CreativeError` matching:
    - `inBox: 'nope'` → `/^layers\[1\]\.inBox: must name a box/`
    - `inBox` naming a text layer → same message
    - a `card` or `marquee` or `box` in a box → `/inBox: only text, an image or a QR code can be in a box/`
    - a layer in a box that has `inBand` or `band` → `/inBox: .*band/`
    - a box that holds layers and has `inBox` itself → `/inBox: .*one level/`
    - a layer in a box with `orientation: 'portrait'` → `/orientation: follows its box/`; same for `placement`
    - a text in a box with `click: { url: 'https://x.example/' }` → `/click: .*box/`; a QR code in a box with a click parses.
  - `no inBox anywhere: unchanged` — `parseCreative(fixture())` deep-equals the fixture (Review Focus 5).
  In `orientation.test.ts`: `forPlayer drops a card's contents with it` — box `b` with `placement: 'screen'`, text `t` in it; `forPlayer(c, { placement: 'web' }).layers` has neither.
- [ ] **Step 2: Run** `npx vitest run src/creative` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the field, the checks (after the loop, beside the `inBand` ones) and `follows` (a layer with `inBox` follows `c.layers.find(l => l.id === x.inBox)`).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(creative): a text, image or QR code layer can be in a box (inBox)`

### Task 2: The Stage draws a card

**Files:**
- Modify: `src/runtime/stage.ts` (constructor's two drawing loops ~line 99; `renderLayer` positioning ~line 196; `update` phase ~line 138; `STYLE` rules ~line 28)
- Test: `src/runtime/stage.test.ts`

**Interfaces:**
- Consumes: `Layer.inBox` (Task 1).

- [ ] **Step 1: Write the failing tests**, `describe('a card')` (box `b` at 100,50 200×100 with `timing { in: 1, out: 5 }`, text `t` in it at 120,60 50×20, timing 0–10):
  - `contents are drawn inside the box's .cuelay-inner` — `el('t').parentElement` is `el('b').querySelector('.cuelay-inner')`.
  - `positioned from the box's corner` — `el('t').style.left` is `calc(20 * var(--u, 1px))` and `top` `calc(10 * var(--u, 1px))` (the box's offset, in the same units `boxCss` writes).
  - `the card's timing, not its own` — at t=0.5 `el('b').dataset.phase` is `before` and `el('t').dataset.phase` is `on`; at t=6 `b` is `after`.
  - `a box whose contents' box is missing draws nothing for them` — creative without `b` (as `forPlayer` leaves it): no element for `t`.
  - `a text in a clickable box is not a target; a press on it is the box's click` — `b.click = {}`; `el('t').hasAttribute('data-click')` false; clicking `el('t')` after `update(2)` calls `click` with layer `b`.
  - `a QR code in a clickable box keeps its own click` — a QR `q` in `b`; clicking `el('q')` calls `click` with `q`.
- [ ] **Step 2: Run** `npx vitest run src/runtime/stage.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Draw `inBox` layers in a third pass, inside the holder's `.cuelay-inner`, only if the holder was drawn. Position with `boxCss({ ...layer.box, x: layer.box.x - holder.box.x, y: layer.box.y - holder.box.y, h: 'start', v: 'start' }, holder.box)`. A content layer's phase is `on` whenever it is drawn. Skip the click wiring for a non-QR layer in a box. The holder's inner already clips (`.cuelay-inner{overflow:hidden}`); make sure the holder's radius clips too (`border-radius` on the inner, or `overflow:hidden` on the outer).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(runtime): a box draws what is in it, positioned from its corner, clipped, with the box's timing`

### Task 3: Cards stay whole in the editor (`syncBoxes`)

**Files:**
- Create: `src/creative/boxes.ts`
- Modify: `src/editor/actions.ts` (`withLayers` line 19, `deleteLayers`, `duplicateLayers`)
- Test: `src/creative/boxes.test.ts`, `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `Layer.inBox`, `BOX_KINDS` (Task 1).
- Produces: `syncBoxes(before: Layer[], after: Layer[]): Layer[]` — pure; `withLayers(p, layers)` calls `syncBoxes(p.creative.layers, layers)` after its band ordering. `contentsOf(layers: Layer[], boxId: string): Layer[]` in `boxes.ts`.

`syncBoxes` rules, in order:
1. A layer whose `inBox` names no box layer in `after` loses `inBox` (keeps its timing).
2. Each content takes its box's `timing`, `enter`, `exit`, `transition`, `from`, `to`.
3. If a box's `x`/`y` changed between `before` and `after` and a content's own `x`/`y` did not, the content moves by the same delta (Review Focus 1).
4. Contents come right after their box, in their existing relative order.

- [ ] **Step 1: Write the failing tests** in `boxes.test.ts`, one per rule above, plus `nothing in a box: the same array back` (`toBe`). In `actions.test.ts`:
  - `moving a box moves its card; moving both moves each once` — `moveLayers(p, ['b'], 10, 0)` moves `t` by 10; `moveLayers(p, ['b', 't'], 10, 0)` moves `t` by 10, not 20.
  - `deleting a box frees its contents with the card's timing` (Review Focus 2).
  - `duplicating a box duplicates it alone`.
- [ ] **Step 2: Run** `npx vitest run src/creative/boxes.test.ts src/editor/actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `boxes.ts` and the `withLayers` call. `duplicateLayers` copies a box without its contents (and a content's copy has no `inBox`).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): a card stays whole: contents ride their box, take its timing, and sit right above it`

### Task 4: Putting a layer in a box, and taking it out

**Files:**
- Modify: `src/editor/actions.ts` (new `putInBox`, next to `placeInBand`)
- Modify: `src/editor/properties.ts` (Shown select ~line 339; the panel's sections for a layer in a box)
- Modify: `src/editor/groups.ts` (`groupLayers`)
- Test: `src/editor/actions.test.ts`, `src/editor/panels.test.ts`, `src/editor/groups.test.ts`

**Interfaces:**
- Consumes: `syncBoxes` via `withLayers` (Task 3), `BOX_KINDS` (Task 1).
- Produces: `putInBox(p: Project, layerId: string, boxId: string): { project: Project; dropped?: string } | { error: string }` — `dropped` is the layer's link when it was lost (the box already had a click).

- [ ] **Step 1: Write the failing tests.** In `actions.test.ts`:
  - `putInBox: in, with the box's timing; its orientation and placement gone` .
  - `a text's link goes to a box with none; with one already, it is dropped and said` — returns `{ project, dropped: 'https://t.example/' }`.
  - `a QR code keeps its click and its member scan` (Review Focus 4: `setMemberScan` on the QR first; after `putInBox`, `scanClash` is undefined and the scan event still names the QR).
  - `refused: a box, a band, a marquee, a question, a box in a box` → `{ error }`.
  - `bindLayer(p, id, null)` on a content clears `inBox` (taking it out via Timeline).
  In `panels.test.ts`:
  - `the Shown select offers In <box> for boxes; choosing it puts the layer in` — options include `['box:b', 'In Box 1']`.
  - `a layer in a box hides Timing's other fields, Enter and exit, Click and Where it shows, and says "Shown with Box 1: moves and is clipped with it"` (`data-field="in-box"`).
  - `a dropped link is said once` (`data-field="link-dropped"`).
  In `groups.test.ts`:
  - `grouping a box groups its contents with it`; `a content alone cannot be grouped apart from its box` → `{ error }`.
- [ ] **Step 2: Run** `npx vitest run src/editor` — Expected: FAIL.
- [ ] **Step 3: Implement.** `putInBox` sets `inBox`, removes `orientation`/`placement`, and for a non-QR layer moves its `click` to the box when the box has none; `withLayers` does the rest. The Shown select's `box:<id>` options list every box that is not a band, not in a band and not in a box, for layers whose kind is in `BOX_KINDS`; `bindLayer` and `placeInBand` clear `inBox`. `groupLayers` adds the contents of every selected box and refuses a selection that holds a content without its box.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): put a layer in a box from its Shown menu; a link it can't keep goes to the box or is said`

### Task 5: Canvas, hiding, locking and the Layers panel

**Files:**
- Modify: `src/editor/canvas.ts` (`visible`, `pressable` ~line 289)
- Modify: `src/editor/actions.ts` (`shippedCreative` ~line 171, `movable` ~line 127)
- Modify: `src/editor/layers-panel.ts` (row order and indent)
- Test: `src/editor/app.test.ts` or `src/editor/canvas.test.ts`, `src/editor/actions.test.ts`, `src/editor/panels.test.ts` (whichever holds the matching `inBand` tests)

**Interfaces:**
- Consumes: `contentsOf` (Task 3).

- [ ] **Step 1: Write the failing tests:**
  - `a hidden box ships without its card` — `shippedCreative` drops `b` and `t` when `b` is hidden.
  - `a locked box's contents do not move` — `moveLayers(p, ['t'], 5, 5)` leaves `t` when `b` is locked.
  - `a content shows and presses exactly when its box does` (canvas).
  - `the Layers panel lists a box's contents right under it, indented` — rows in order `b`, `t` with `t`'s row having `data-in-box`.
- [ ] **Step 2: Run** `npx vitest run src/editor` — Expected: FAIL.
- [ ] **Step 3: Implement** each beside its `inBand` twin: `visible`/`pressable` follow the box; `shippedCreative` and `movable` treat a hidden or locked box as hiding or locking its contents; the Layers panel renders a box's contents right after its row (top-most first), indented one step (CSS left to the builder).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): a card hides, locks and lists as one`
