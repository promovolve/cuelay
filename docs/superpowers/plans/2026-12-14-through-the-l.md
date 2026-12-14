# Seen Through the L Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A text, image, QR code or box layer can be seen through a squeezeback's L: fixed on the frame, cut to the L's shape at every step, so the shrinking video uncovers it.

**Architecture:** A new layer flag `throughL: true` on a layer bound to a shrink. The runtime draws each shrink's such layers inside one full-frame holder whose `clip-path` is the frame minus the video's current rectangle, updated in `Stage.video()`. The editor offers it in the Shown menu, keeps such layers right above the bands, refuses mixed groups, and presses them only in the L.

**Tech Stack:** TypeScript, lit-html, vitest (jsdom).

**Spec:** docs/superpowers/specs/2026-12-14-through-the-l-design.md

## Global Constraints

- Branch `squeeze-settle` (it already holds the spec). Test command for every task: `sh -c 'npx vitest run && npx tsc --noEmit'`.
- Files without `throughL` parse and render exactly as before.
- Offered for text, image, QR code and box only (not a marquee, a question card or a band).
- A layer seen through the L has no orientation or placement of its own ("follows its event") and no entrance or exit of its own.
- Runtime gzip budget 13 KB (`src/export/runtime-size.test.ts`).
- Copy (English source strings, through `w()`): Shown option `Through the L ({event})`; hint `Seen only through the L: uncovered as the video shrinks`; group refusal `A layer seen through the L can only be grouped with others seen through it.`

## Review Focus

1. A player that refused the shrink (no scale ever granted, `fallback: 'showAnyway'`): a through-L layer is never seen. → Task 2 test.
2. After the shrink, the video whole again (scale 1): nothing of it is seen, and its phase is `after`. → Task 2 test.
3. A shrink to the bottom-right corner: the hole is anchored right and bottom, not top-left. → Task 2 test (`videoFrac`).
4. A box seen through the L holding contents: the contents are drawn inside the box, inside the holder. → Task 2 test.
5. Deleting the squeezeback: its through-L layers become free timeline layers where the shrink was, and the file reopens. → Task 3 test.

---

### Task 1: Data — `throughL`

**Files:**
- Modify: `src/creative/creative.ts` (Layer type next to `inBox` ~line 58; per-layer checks ~line 189; after-loop checks)
- Test: `src/creative/creative.test.ts`

**Interfaces:**
- Produces: `Layer.throughL?: true` — "Seen only through the L of the shrink it is bound to."

- [ ] **Step 1: Write the failing tests** in `describe('throughL')`, using the file's existing fixture helpers:
  - `a layer bound to a shrink can be seen through its L` — a text with `timing: { event: <shrink id> }, throughL: true` parses; the same file without `throughL` parses to the same layers otherwise.
  - `refused` — each of these throws: `throughL: false` (must be `true`); timing on the timeline; timing bound to a pause; a band with `throughL`; a layer with `inBand` and `throughL`; a layer with `inBox` and `throughL`; a marquee; a question card.
- [ ] **Step 2: Run** `npx vitest run src/creative/creative.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the check beside the `band` check: `throughL` must be `true`; `'event' in t && shrinks.get(t.event)` (truthy only for a shrink); not with `band`, `inBand` or `inBox`; content kind in `['text', 'image', 'qr', 'box']`. Orientation and placement are already refused for any event-bound layer.
- [ ] **Step 4: Run** the test command — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(creative): a layer bound to a squeezeback can be seen through its L (throughL)`

### Task 2: Runtime — the holder and its clip

**Files:**
- Modify: `src/creative/bands.ts` (new helper), `src/runtime/stage.ts` (constructor drawing pass, `video()`, `update()` phase, `renderLayer` enter/exit)
- Test: `src/creative/bands.test.ts` (or the file holding `bandRect` tests), `src/runtime/stage.test.ts`

**Interfaces:**
- Consumes: `Layer.throughL` (Task 1).
- Produces: `videoFrac(corner: Corner, scale: number): Frac` in `src/creative/bands.ts` — the shrunk video's rectangle as fractions of the frame (`{ x, y, w: scale, h: scale }`, x = `1 - scale` for a right corner, y = `1 - scale` for a bottom corner). Used by Task 5.

- [ ] **Step 1: Write the failing tests:**
  - `videoFrac` — `('top-left', 0.6)` → `{ x: 0, y: 0, w: 0.6, h: 0.6 }`; `('bottom-right', 0.6)` → `{ x: 0.4, y: 0.4, w: 0.6, h: 0.6 }` (toBeCloseTo).
  - stage `describe('seen through the L')`, with a shrink `{ id: 'shrink-1', at: 1, duration: 4, scale: 0.6, transition: 1, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' }` and an image layer `p` bound to it with `throughL: true`:
    - `drawn in a full-frame holder, positioned in the frame` — `el('p').parentElement` has class `cuelay-l` and `data-shrink="shrink-1"`; `el('p').style.left` equals `boxCss(p.box, frame).left`.
    - `the holder's clip is the frame minus the video` — after `s.video('shrink-1', 0.6)`, the holder's `style.clipPath` contains `evenodd` and `60%`.
    - `on while the video is smaller, like a band` — `s.video('shrink-1', 0.8); s.update(1.5, () => 'on')` → phase `on` (not held back as other shrink-bound layers are); after `s.video('shrink-1', 1); s.update(6, () => 'after')` → `after`.
    - `never on when the player refused the shrink` — no `video()` call; `s.update(2, () => 'on')` → `before`.
    - `no entrance or exit of its own` — `dataset.enter` and `dataset.exit` are `none`.
    - `a box seen through the L keeps its contents inside it` — a box `pb` with `throughL` and a text in it (`inBox: 'pb'`): the text's parent is `pb`'s `.cuelay-inner`, and `pb`'s parent is the holder.
- [ ] **Step 2: Run** `npx vitest run src/runtime/stage.test.ts src/creative` — Expected: FAIL.
- [ ] **Step 3: Implement:**
  - `videoFrac` as above.
  - Constructor: through-L layers are not appended to the container directly. For each shrink with any, create one `div.cuelay-l` (`data-shrink`), placed right after that shrink's bands (or first in the container when it has none), and append its layers to it in array order. Add CSS `.cuelay-l{position:absolute;inset:0;pointer-events:none}` (its layers keep `pointer-events:auto`).
  - `video(shrinkId, scale)`: set the holder's `clipPath` to `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, <hole corners from videoFrac in %>, <first hole corner again>)`. Before any `video()` call the holder is fully clipped: `clip-path: inset(50%)`.
  - `update()`: a through-L layer's phase is the band rule (`scale < 1` → on, else before/after by `eventPhase`), and it is excluded from `settled()`.
  - `renderLayer`: `enter`/`exit` `none` for a through-L layer, as for a box's contents.
- [ ] **Step 4: Run** the test command (includes the runtime size test) — Expected: PASS, clean, under 13 KB.
- [ ] **Step 5: Commit** `feat(runtime): layers seen through the L, cut to it at every step of the shrink`

### Task 3: Editor actions

**Files:**
- Modify: `src/editor/actions.ts` (`withLayers`, `dropBand`/`following`, new action), `src/editor/groups.ts` (`groupLayers`)
- Test: `src/editor/actions.test.ts`, `src/editor/groups.test.ts`

**Interfaces:**
- Consumes: Task 1's field.
- Produces: `seeThroughL(p: Project, layerId: string, shrinkId: string): Project | { error: string }` in `actions.ts` — binds the layer to the shrink (`timing: { event: shrinkId }`), sets `throughL: true`, drops orientation, placement, `inBand`, `inBox`; refuses a kind outside text/image/qr/box, a band, a marquee, or an id that is not a shrink.

- [ ] **Step 1: Write the failing tests** (`describe('seen through the L')`, project from `addSqueezeback`):
  - `seeThroughL binds and marks the layer; the file reopens` — `timing.event` is the shrink, `throughL` true, `parseProject(serializeProject(q))` does not throw.
  - `refused for a marquee, a band, and a pause` — each returns `{ error }`.
  - `such layers sit right above the bands, under every other layer` — order after `seeThroughL` on the topmost text is `[...bands, thatText, ...rest]`; a later `reorder(q, thatText, 'top')` keeps it there.
  - `choosing anything else takes it out` — `bindLayer(q, id, null)` and `bindLayer(q, id, otherEventId)` give a layer without `throughL`.
  - `deleting the squeezeback leaves it a free timeline layer where the shrink was` — after `deleteEvent`, no `throughL`, timing `{ in, out }` = the shrink's window, file reopens. (Review Focus 5)
  - `a duplicate is seen through the same L` — `duplicateLayers` copy has `throughL` and the same event.
  - groups: `a group may not mix layers seen through the L with others` — `groupLayers` returns `{ error }` with the Global Constraints copy; two through-L layers of the same shrink group fine.
- [ ] **Step 2: Run** `npx vitest run src/editor/actions.test.ts src/editor/groups.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement:** `seeThroughL` as in Interfaces; `dropBand` (and so `following`/`freed`) also strips `throughL`, so every other Shown choice and `deleteEvent` take it out; `withLayers` orders bands, then through-L layers, then the rest (each keeping its relative order) before `syncBoxes`; `groupLayers` refuses a mix.
- [ ] **Step 4: Run** the test command — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): see a layer through a squeezeback's L; it stays above the bands and groups only with its kind`

### Task 4: Panel — the Shown option and what it hides

**Files:**
- Modify: `src/editor/properties.ts` (Shown select ~line 345; sections)
- Test: `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: `seeThroughL` (Task 3).

- [ ] **Step 1: Write the failing tests** (`describe('seen through the L')`):
  - `Shown offers Through the L for each squeezeback, right after its entry` — option value `through:<shrinkId>`, text `Through the L (<eventLabel>)`; not offered for a marquee.
  - `choosing it sees the layer through the L` — `change('timing', 'through:<id>')` → layer has `throughL`.
  - `with it chosen: the hint, and no Start/End, Where it shows or Enter and exit` — `field('through-l')` text is the hint copy; no `[data-field]` of `in`, `out`, `enter`, `exit`, `placement`.
- [ ] **Step 2: Run** `npx vitest run src/editor/panels.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement:** the select's value is `through:${t.event}` for a through-L layer; options add `[`through:${e.id}`, w('Through the L ({event})', …)]` after each shrink's own entry, for text/image/qr/box; `through:` routes to `seeThroughL` (an `{ error }` is returned as the refusal, like `box:`); hint `<p class="props-hint" data-field="through-l">`; hide the sections as listed.
- [ ] **Step 4: Run** the test command — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): Through the L in the Shown menu`

### Task 5: Canvas — pressed only in the L

**Files:**
- Modify: `src/editor/canvas.ts` (`visible` ~line 289, `pressable` ~line 301, `hitAt` ~line 463, drag-select ~line 535)
- Test: `src/editor/canvas.test.ts`

**Interfaces:**
- Consumes: `videoFrac` (Task 2), `seeThroughL` (Task 3).

- [ ] **Step 1: Write the failing tests** (`describe('seen through the L on the canvas')`, a squeezeback at 5 s and a full-frame image seen through its L; playhead inside the shrink):
  - `a press in the L selects it` — press at a point in the L → selection is the image.
  - `a press on the video area does not` — press inside `videoFrac` × frame → selection does not contain the image.
  - `a drag-select over the video area leaves it out`.
  - `outside the shrink it can't be pressed` — playhead before the shrink → press in the L does not select it.
- [ ] **Step 2: Run** `npx vitest run src/editor/canvas.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement:** `visible` treats a through-L layer as a band (`shrunkNow` of its shrink); a helper `inVideo(l, x, y)` true when `l.throughL` and (x, y) in design px is inside `videoFrac(shrink.corner, shrinkScaleAt(shrink, time))` × frame; `hitAt`'s `inside` and the drag-select's `touched` skip a layer when `inVideo` (for the drag-select, when the selection box lies wholly inside the video rect).
- [ ] **Step 4: Run** the test command — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): a layer seen through the L is pressed only in the L`
