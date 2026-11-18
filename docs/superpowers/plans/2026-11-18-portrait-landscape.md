# Landscape and Portrait in One Ad Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each layer and Player event can be marked Landscape only or Portrait only; the runtime drops what isn't for the player's shape at start, and the editor shows and sets it.

**Architecture:** One optional `orientation` field on `Layer` and `PlayerEvent`, and one pure module `src/creative/orientation.ts` that works out each thing's effective shape (following what it hangs on) and filters a creative to one shape. The parser, the overlay, the editor's actions and its views all go through that module.

**Tech Stack:** TypeScript, lit-html, Vitest (happy-dom / jsdom), Vite.

**Spec:** `docs/superpowers/specs/2026-11-18-portrait-landscape-design.md`

## Global Constraints

- `orientation?: 'landscape' | 'portrait'`; absent = both. `Creative.version` stays `1`.
- Things that follow carry no `orientation` of their own: a layer with `timing: { event }`, a layer with `inBand`, a `scanned` event.
- Player shape: `videoDimensions` taller than wide = portrait; otherwise (square, 0×0, missing) landscape. Chosen once, at `init`.
- Event limits count per shape: same-type overlaps, one `extend`, one member scan. Unmarked counts in both.
- Design frame shows everything; Small, Large, Fullscreen = landscape view; Vertical = portrait view.
- A new squeezeback's shrink is `orientation: 'landscape'`. Everything else defaults to both. No migration of saved projects.
- `<cuelay-video>` is not changed.
- User-facing words: "Shown in", "Both", "Landscape only", "Portrait only", "Follows {name}: …".

## Review Focus

- A player that reports `videoDimensions` 0×0, or none at all, gets the landscape ad, not a crash (Task 1, Task 2 tests).
- A project with no `orientation` anywhere filters to itself, unchanged, for either shape (Task 1 test).
- A member scan's reply layers follow the scan, which follows its QR code, which may follow its own event: a chain of three (Task 1 test).
- Marking a portrait-only shrink back to Both while a landscape squeezeback overlaps it is refused with the overlap message, not saved (Task 3 test).
- In the Vertical view, a landscape-only squeezeback neither draws its panels nor moves the backdrop video (Task 4 test).

---

### Task 1: The field, the module, and the parser rules

**Files:**
- Modify: `src/creative/creative.ts` (types at `Layer` / `PlayerEvent`; `layer()`, `event()`, `parseCreative()`)
- Create: `src/creative/orientation.ts`
- Test: `src/creative/orientation.test.ts`, `src/creative/creative.test.ts`

**Interfaces:**
- Produces, in `src/creative/creative.ts`: `export type Orientation = 'landscape' | 'portrait'`; `orientation?: Orientation` on `Layer` and on the `shrink`, `pause | mute | fullscreen` and `extend` members of `PlayerEvent` (not `scanned`).
- Produces, in `src/creative/orientation.ts`:
  - `follows(c: Creative, x: Layer | PlayerEvent): Layer | PlayerEvent | undefined` — what `x` takes its shape from: the event of `timing.event`, the band of `inBand`, the QR layer of a `scanned` event; undefined when `x` has its own.
  - `shapeOf(c: Creative, x: Layer | PlayerEvent): Orientation | undefined` — the effective shape, following `follows` to the end; undefined = both.
  - `together(a: Orientation | undefined, b: Orientation | undefined): boolean` — can play in the same ad: either is undefined, or they are equal.
  - `forOrientation(c: Creative, o: Orientation): Creative` — `c` without the layers and events whose `shapeOf` is the other shape. Returns `c` itself when nothing is dropped.
  - `playerShape(d: { width: number; height: number } | undefined): Orientation`.

- [ ] **Step 1: Write the failing tests** in `src/creative/orientation.test.ts`, building creatives with `fixture.ts` helpers or literals:
  - `playerShape`: `{360,640}` → `'portrait'`; `{640,360}`, `{500,500}`, `{0,0}`, `undefined` → `'landscape'`.
  - `forOrientation(c, 'portrait')` and `(c, 'landscape')` on a creative with no `orientation` anywhere: `toBe(c)`.
  - A landscape-only shrink with a band (`band: 'vertical'`, `timing: { event }`) and a text `inBand` that band: `forOrientation(c, 'portrait')` has none of the three; `'landscape'` has all.
  - The chain: QR layer bound to a `pause` marked `'portrait'`, a `scanned` event on that QR, a text bound to the scan. `shapeOf` of the text is `'portrait'`; `forOrientation(c, 'landscape')` drops the pause, the QR, the scan and the text.
  - `together`: `(undefined,'portrait')` true, `('landscape','landscape')` true, `('landscape','portrait')` false.

- [ ] **Step 2: Write the failing parser tests** in `src/creative/creative.test.ts`:
  - `orientation: 'sideways'` on a layer → throws `layers[i].orientation: must be one of landscape, portrait`.
  - `orientation` on a layer with `timing: { event }` → throws `layers[i].orientation: follows its event`; on an `inBand` layer → `follows its band`; on a `scanned` event → `events[i].orientation: follows its QR code`.
  - Two shrinks overlapping in time, one `'landscape'`, one `'portrait'` → parses. Same pair with one unmarked → throws `overlaps events[k] of the same type`.
  - Two extends, `'landscape'` and `'portrait'` → parses; two unmarked → `only one extend event is allowed`.
  - Two QR layers (`'landscape'`, `'portrait'`) each with a `scanned` event → parses; both unmarked → `an ad has one member scan`.

- [ ] **Step 3: Run them to verify they fail**

Run: `npx vitest run src/creative/orientation.test.ts src/creative/creative.test.ts`
Expected: FAIL (module not found; parser accepts what it should reject and rejects what it should accept).

- [ ] **Step 4: Implement** the types, `src/creative/orientation.ts`, and the parser rules. In `parseCreative`, keep the raw `orientation` per event and per layer to apply `together` to the existing overlap, extend and scan checks; a scan's shape is its QR layer's own `orientation`, or that layer's event's when the QR is event-bound.

- [ ] **Step 5: Run the tests and the suite**

Run: `npx vitest run src/creative && npm run -s typecheck`
Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add src/creative
git commit -m "feat(creative): a layer or event can be for landscape or portrait only; what follows something takes its shape"
```

### Task 2: The overlay picks the shape at start

**Files:**
- Modify: `src/runtime/overlay.ts` (the `init` handler)
- Test: `src/runtime/overlay.test.ts`

**Interfaces:**
- Consumes: `forOrientation`, `playerShape` (Task 1).

- [ ] **Step 1: Write the failing tests** in `src/runtime/overlay.test.ts`, with the existing FakePlayer setup and a creative holding a `'landscape'` text and a `'portrait'` text, both 0–30 s:
  - `videoDimensions` 360×640: after init and a timeupdate at 1 s, only the portrait text's element is in the root.
  - Default FakePlayer (640×360): only the landscape one.
  - `videoDimensions` 0×0: only the landscape one.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/runtime/overlay.test.ts`
Expected: FAIL (both texts drawn).

- [ ] **Step 3: Implement**: in `init`, `const c = forOrientation(fillVariables(parseCreative(opts.read()), params.vars ?? {}), playerShape(args.environmentData?.videoDimensions))`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/runtime && npm run -s typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/runtime
git commit -m "feat(runtime): the ad takes the player's shape at start: landscape or portrait"
```

### Task 3: Editor rules: overlaps per shape, the squeezeback default, setting the shape

**Files:**
- Modify: `src/editor/actions.ts` (`eventProblem`, `addEvent`, `addSqueezeback`, `setMemberScan`; new `setOrientation`)
- Test: `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `shapeOf`, `together` (Task 1).
- Produces:
  - `addEvent(p, type, at, orientation?: Orientation)` — the new event carries it; the overlap check sees it.
  - `setOrientation(p: Project, id: string, o: Orientation | undefined): Project | { error: string }` — sets or clears `orientation` on a layer or event that may carry it; for an event, the result goes through `eventProblem`; for a QR layer with a member scan, refused when another scan's QR would then play together with it (`'{name} already replies to member scans'`). `undefined` removes the key.

- [ ] **Step 1: Write the failing tests** in `src/editor/actions.test.ts`:
  - `addSqueezeback(p, 5)`: its shrink has `orientation: 'landscape'`; with a `'portrait'` shrink already at 5 s, it still succeeds.
  - `eventProblem` passes a `'portrait'` pause overlapping a `'landscape'` pause, and returns `Overlaps …` when one is unmarked.
  - A second extend: refused unmarked (`The ad already has an extend`), accepted when the two are `'landscape'` and `'portrait'`.
  - `setOrientation` on the portrait shrink above back to `undefined` → `{ error }` starting `Overlaps`; the project is unchanged.
  - `setOrientation` on a band, an `inBand` layer or a scan → returned project unchanged (`toBe(p)`).
  - `setMemberScan` on a second QR: refused while both QRs are unmarked; accepted when they are `'landscape'` and `'portrait'`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/editor/actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**: `eventProblem` skips any other event that isn't `together` with `e` (for both the overlap and the extend checks); `addSqueezeback` calls `addEvent(p, 'shrink', at, 'landscape')`; `setMemberScan` looks only at scans whose QR's `shapeOf` is `together` with this QR's; `setOrientation` as in Interfaces.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/editor && npm run -s typecheck`
Expected: PASS (existing squeezeback tests may need `orientation: 'landscape'` added to expected shrinks: update those).

- [ ] **Step 5: Commit**

```bash
git add src/editor/actions.ts src/editor/actions.test.ts
git commit -m "feat(editor): event limits count per shape; a new squeezeback is landscape only"
```

### Task 4: The canvas shows one viewer's ad per frame size

**Files:**
- Modify: `src/editor/canvas.ts` (`FRAME_SIZES` neighbourhood; `update()`)
- Test: `src/editor/canvas.test.ts`

**Interfaces:**
- Consumes: `forOrientation`, `playerShape`, `shapeOf` (Task 1).
- Produces: `export function viewShape(frame: FrameSize): Orientation | undefined` in `canvas.ts` — undefined for `'design'`, else `playerShape(FRAME_SIZES[frame])`.

- [ ] **Step 1: Write the failing tests** in `src/editor/canvas.test.ts`:
  - `viewShape`: `'design'` → undefined; `'vertical'` → `'portrait'`; `'small'`, `'large'`, `'fullscreen'` → `'landscape'`.
  - Squeezeback (landscape) at 5 s, `at(6, { frame: 'vertical' })`: no `.cuelay-layer[data-band]` in the stage root; `.cuelay-backdrop` has no inline `left`/`width` and no `.cuelay-player` note. With `frame: 'large'`: the panels are drawn.
  - Design frame, a selected `'portrait'` text: its outline has a `.cuelay-when` note containing `Portrait only`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/editor/canvas.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**: in `update()`, `const view = viewShape(ui.frame)`; the Stage gets `forOrientation(shippedCreative(p), view)` when `view` is set; `scales`, `playing` and `eased` read events from that same filtered creative. The selection note adds `Landscape only` / `Portrait only` from `shapeOf` (joined with ` · ` after the existing "Shown …" text when both apply).

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/editor && npm run -s typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/editor/canvas.ts src/editor/canvas.test.ts
git commit -m "feat(editor): Vertical shows the portrait ad and the other sizes the landscape one; Design shows all"
```

### Task 5: Timeline and Layers panel: badges and greying

**Files:**
- Modify: `src/editor/timeline.ts` (`event`, `row`), `src/editor/layers-panel.ts` (`layerRow`), `src/editor/editor.css`
- Test: `src/editor/timeline.test.ts`, `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: `shapeOf`, `together` (Task 1); `viewShape` (Task 4).
- Produces: markup the tests and CSS rely on: a `<span class="shape-badge">` reading `Landscape only` or `Portrait only` inside a row's label or an event chip whose `shapeOf` is set; `data-other-shape` on a timeline row, a Player event chip or a layers `li` that isn't `together` with `viewShape(ui.frame)`, with `title` naming its shape.

- [ ] **Step 1: Write the failing tests**:
  - Timeline, squeezeback added, `frame: 'design'`: the "Shrink N panels" row's label and the shrink chip each hold a `.shape-badge` reading `Landscape only`; nothing has `data-other-shape`.
  - Same with `frame: 'vertical'`: that row and that chip have `data-other-shape`; an unmarked text row doesn't.
  - Layers panel (`panels.test.ts`): the panels row has the badge; with `ui.frame = 'vertical'` it has `data-other-shape`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/editor/timeline.test.ts src/editor/panels.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** the attributes and badge; CSS: `[data-other-shape]` at the opacity hidden rows use; `.shape-badge` small and muted, in the row label's line.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/editor && npm run -s typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/editor/timeline.ts src/editor/layers-panel.ts src/editor/editor.css src/editor/timeline.test.ts src/editor/panels.test.ts
git commit -m "feat(editor): marked layers and events carry a shape badge, and grey out in the other shape's view"
```

### Task 6: Properties: "Shown in"

**Files:**
- Modify: `src/editor/properties.ts` (layer panel, `eventFields`)
- Test: `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: `setOrientation` (Task 3); `follows`, `shapeOf` (Task 1); the existing `select()` helper, which shows a returned error on the field.
- Produces: `select` with `data-field="orientation"`, options `['', 'Both'], ['landscape', 'Landscape only'], ['portrait', 'Portrait only']`; for a layer that follows, `<p class="props-hint" data-field="orientation-follows">Follows {name}: {Landscape only | Portrait only | both shapes}</p>`.

- [ ] **Step 1: Write the failing tests** in `src/editor/panels.test.ts`:
  - A free text layer: `orientation` select offered; choosing `portrait` sets `orientation: 'portrait'`, one undo step; choosing Both removes the key.
  - A pause event: the select is offered and works; for the squeezeback shared view, it sets the shrink's `orientation`.
  - The portrait shrink overlap case from Task 3 through the select: the field shows the `Overlaps …` error and the project is unchanged.
  - A text bound to the squeezeback's shrink (`timing: { event }`): no select; `orientation-follows` reads `Follows Shrink N: Landscape only`.
  - A `scanned` event's panel: no select.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/editor/panels.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**: the select in the layer panel's timing section and in `eventFields` (not for `scanned`), applying `setOrientation` and returning its error; the follows line where the select would be.

- [ ] **Step 4: Run the whole suite, typecheck, and look at it**

Run: `npm test && npm run -s typecheck`
Expected: all pass. Then in the editor (`npm run dev`, `/editor/`): add a squeezeback, check the badge, switch to Vertical and Preview: no panels, no shrink; mark a text Portrait only and see it only in Vertical.

- [ ] **Step 5: Commit**

```bash
git add src/editor/properties.ts src/editor/panels.test.ts
git commit -m "feat(editor): Shown in: Both, Landscape only or Portrait only, and what a layer follows"
```
