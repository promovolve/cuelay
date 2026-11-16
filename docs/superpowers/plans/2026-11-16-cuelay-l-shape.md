# L-shape (bands that follow the video) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An L-shaped ad whose bands always fill exactly the space the shrinking video leaves — through the transition, on the way back, and when the player stops granting part-way — in the exported ad, the preview and the editor canvas.

**Architecture:** A layer bound to a shrink can be a **band**: one piece of the L (`vertical`, `horizontal`, `corner`), arranged by the shrink's `layout` (pj-simid-client's `ui-ima-simid-video-resize` layouts: `vertical` = pj `right`, `horizontal` = pj `bottom`, `corner` = pj `corner`). One pure function gives a piece's rect for a video scale. The runtime's PlayerTrack reports every resize the player **granted**; the Stage places the bands from that scale (percentages of the stage), and lays each band's content out at its **final** size, pinned to the frame's outer edge and clipped by the band, so the content is revealed as the video shrinks, never squeezed. The editor drives the same Stage with the scale at the playhead.

**Tech Stack:** TypeScript, lit-html (editor), vitest + jsdom. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (Player track bullet; the L-shape paragraph added in `9772cc1` is replaced in Task 6). Reference implementation: `~/pj-simid-client/packages/simid-components/src/components/ui-ima-simid-video-resize/ui-ima-simid-video-resize.tsx`.

## Global Constraints

- No new dependency (30-day npm cooldown; exact pins). Never `npx`.
- Edit source, test and doc files with Edit/Write only — no `sed -i`, heredoc or script edits.
- Tests: `npm test -- <path>`; types: `./node_modules/.bin/tsc --noEmit -p .`. Never `npm run build` (it empties `dist/`).
- Every creative string goes through `textContent` or a style property; nothing parsed as HTML (stage.ts header).
- The creative format stays `version: 1`; new fields are optional, absent when default.
- Layout is pure CSS once placed: a player resize (fullscreen) needs no script to relayout (layout.ts header). Bands use `%` and container units, never px.
- The runtime's own state decides, never the player's follow-up messages (player-track.ts header): band scale comes from the replies to Cuelay's own `Creative:requestResize`.
- English UI copy; no `@name` handles in commits.

## Review Focus

1. A player that grants the first steps and refuses a later one (or refuses the way back): the bands fill what the video actually leaves, at the last granted size — pinned in Task 4.
2. A player resized mid-shrink (fullscreen on/off): bands and their content keep their proportions with no script — pinned in Task 3 (styles are `%`/`cqw`/`cqh` only).
3. Seeking the editor's playhead into the transition and into the way back (after `at + duration`): the canvas draws the video and bands at the scale for that instant — pinned in Task 6.
4. An untrusted `.cuelay` file with a band bound to a pause, to nothing, or a `corner` band under a non-`corner` layout: refused on open with a path-named error — pinned in Task 1.
5. Deleting the shrink, unbinding a band, or switching layout away from `corner`: the band layers become ordinary layers with their content kept, nothing deleted — pinned in Task 5.

---

### Task 1: Band model, geometry and validation

**Files:**
- Create: `src/creative/bands.ts`, `src/creative/bands.test.ts`
- Modify: `src/creative/creative.ts` (types, `parseCreative`), `src/creative/creative.test.ts`, `src/project/project.ts` (`parseProject` ends with `syncBands`)

**Interfaces:**
- Produces (creative.ts):
  - `export type BandPiece = 'vertical' | 'horizontal' | 'corner'`
  - `export type BandLayout = BandPiece` — which piece owns the corner square: `vertical` (full height), `horizontal` (full width), `corner` (its own piece).
  - `Layer.band?: BandPiece`; shrink event `layout?: BandLayout` (absent = `'vertical'`).
- Produces (bands.ts):
  - `type Frac = { x: number; y: number; w: number; h: number }` (fractions of the frame, 0..1)
  - `bandRect(piece: BandPiece, layout: BandLayout, corner: Corner, scale: number): Frac`
  - `bandsOf(c: Creative, shrinkId: string): Layer[]`
  - `syncBands(c: Creative): Creative` — each band's `box` = its rect at the shrink's final `scale`, in frame px rounded, `h: 'scale', v: 'scale'`. Editor-only bookkeeping (selection, outlines); the runtime never reads a band's box.

Geometry, video in the top-left, `u = 1 − s`; other corners mirror (`…right`: `x' = 1 − x − w`; `bottom…`: `y' = 1 − y − h`):

| layout | vertical | horizontal | corner |
|---|---|---|---|
| vertical | s,0,u,1 | 0,s,s,u | — |
| horizontal | s,0,u,s | 0,s,1,u | — |
| corner | s,0,u,s | 0,s,s,u | s,s,u,u |

- [ ] **Step 1: Write the failing tests** in `bands.test.ts`:
  - `bandRect: the three layouts, video top-left at 0.6` — e.g. `bandRect('vertical','vertical','top-left',.6)` ≈ `{x:.6,y:0,w:.4,h:1}`; `('horizontal','horizontal','top-left',.6)` ≈ `{x:0,y:.6,w:1,h:.4}`; `('corner','corner','top-left',.6)` ≈ `{x:.6,y:.6,w:.4,h:.4}` (use `toBeCloseTo` per field).
  - `bandRect mirrors for the other corners` — `('vertical','corner','bottom-right',.6)` ≈ `{x:0,y:.4,w:.4,h:.6}`; `('horizontal','corner','bottom-right',.6)` ≈ `{x:.4,y:0,w:.6,h:.4}`.
  - `bandRect at scale 1 is empty` — every piece has `w * h === 0`.
  - `syncBands sets boxes in frame px` — frame 1000×500, shrink `.6` top-left layout `corner`, three bands: boxes `{600,0,400,300}`, `{0,300,600,200}`, `{600,300,400,200}`, all `h:'scale', v:'scale'`; a non-band layer is returned as the same object.

  In `creative.test.ts`, `parseCreative refuses a band that is not on a shrink` with the exact messages:
  - band with `{in,out}` timing → `layers[0].band: must be bound to a shrink`
  - band bound to a pause → same message
  - `band:'corner'` under a shrink without `layout:'corner'` → `layers[0].band: "corner" needs the shrink's layout "corner"`
  - `band:'diagonal'` → `layers[0].band: must be one of vertical, horizontal, corner`
  - shrink `layout:'x'` → `events[0].layout: must be one of vertical, horizontal, corner`
- [ ] **Step 2:** `npm test -- src/creative` → FAIL (`bands.ts` missing; parse accepts).
- [ ] **Step 3:** Implement the types, `bands.ts`, and the checks in `parseCreative` (follow its existing `fail(path, problem)` style). `parseProject` returns `creative: syncBands(creative)`.
- [ ] **Step 4:** `npm test -- src/creative src/project` → PASS; tsc clean.
- [ ] **Step 5: Commit** `feat(creative): L-shape bands — a layer bound to a shrink can be one piece of the L; the shrink's layout says which piece owns the corner`

### Task 2: The video's scale at a moment

**Files:**
- Modify: `src/runtime/timing.ts`, `src/runtime/timing.test.ts`, `src/runtime/player-track.ts` (import `ease` instead of defining it)

**Interfaces:**
- Produces: `export const ease: (k: number) => number` (moved verbatim from player-track.ts); `export function shrinkScaleAt(e: Shrink, t: number): number` where `Shrink = Extract<PlayerEvent, {type:'shrink'}>`. With `tr = e.transition ?? 0`: `1` before `at` and from `at + duration + tr`; easing down over `[at, at+tr)`; `scale` over `[at+tr, at+duration)`; easing back over `[at+duration, at+duration+tr)` — the runtime starts the way back at `at + duration` (player-track `tick`).

- [ ] **Step 1: Write the failing test** `shrinkScaleAt follows the transition down and back` — shrink `{at:5, duration:3, scale:.6, transition:1}`: `t=4.9 → 1`; `t=5.5 → 0.8` (ease(.5)=.5); `t=6 → .6`; `t=7.9 → .6`; `t=8.5 → .8`; `t=9 → 1`. Without `transition`: `t=5 → .6`, `t=8 → 1`.
- [ ] **Step 2:** `npm test -- src/runtime/timing.test.ts` → FAIL (not exported).
- [ ] **Step 3:** Implement; player-track imports `ease`.
- [ ] **Step 4:** `npm test -- src/runtime` → PASS.
- [ ] **Step 5: Commit** `feat(runtime): shrinkScaleAt — the video's scale at a moment of a shrink, the way back included`

### Task 3: Stage places bands and reveals their content

**Files:**
- Modify: `src/runtime/stage.ts`, `src/runtime/stage.test.ts`

**Interfaces:**
- Consumes: `bandRect`, `BandPiece`, `BandLayout` (Task 1).
- Produces: `Stage.video(shrinkId: string, scale: number): void` — records the scale and restyles that shrink's bands at once (not on the next `update`).

Behaviour:
- `.cuelay-stage` gets `container-type:size`.
- A band's outer element: `left/top/width/height` = `bandRect(piece, layout, corner, current) × 100%`; the layer's `BoxStyle` (fill, radius, border, opacity) goes on the **outer** element, so the whole band is filled while it grows.
- A band's `.cuelay-inner`: `position:absolute`, `width: <final w × 100>cqw`, `height: <final h × 100>cqh`, anchored per axis to the frame's **far** edge (away from the video's corner) when the piece's final rect reaches it, else the near edge. So top-left video: vertical piece → `right:0; top:0`; horizontal → `left:0; bottom:0`; corner → `right:0; bottom:0`. The outer clips (`overflow:hidden`).
- A band's phase: `'on'` while its shrink's recorded scale < 1; otherwise `'before'` if `eventPhase` says `'before'`, else `'after'`. (A refused shrink never shows its bands, whatever the fallback; other bound layers keep the fallback.)
- ponytail: container units need Chrome 105 / Safari 16; on an older CTV browser the content sizes to the band (squeezed), upgrade path is px from `ResizeObserver`.

- [ ] **Step 1: Write the failing tests** (frame 1000×500, shrink-1 `.6` top-left layout `corner`, bands `v`, `h`, `c`):
  - `a band is empty and before until its shrink is granted` — after `update(5, () => 'on')` with no `video` call: phase `before`, and outer `width` is `0%`.
  - `video() places the bands at the granted scale, in percentages` — `video('shrink-1', .8)`: vertical outer `{left:'80%', top:'0%', width:'20%', height:'80%'}`; phase `on` after the next `update`.
  - `a band's content is laid out at the final size, pinned to the far edge` — vertical inner `width:'40cqw', height:'60cqh', right:'0px', top:'0px'`; corner inner `right` and `bottom` `0px`; no style value on any band ends in `px` except the `0px` anchors.
  - `a band's fill is on the band, not its content` — outer `background` is the fill, inner has none.
  - `back to whole: the bands go after` — `video('shrink-1', 1)`, `update(9, () => 'after')` → phase `after`.
  - `a refused shrink shows no bands even with showAnyway` — `update(6, () => 'on')` with no granted scale → `before`.
- [ ] **Step 2:** `npm test -- src/runtime/stage.test.ts` → FAIL.
- [ ] **Step 3:** Implement in `renderLayer`/`update`; `video()` loops `bandsOf`.
- [ ] **Step 4:** `npm test -- src/runtime` → PASS.
- [ ] **Step 5: Commit** `feat(runtime): bands follow the video — placed from the granted scale, content revealed at its final size`

### Task 4: The runtime reports granted resizes

**Files:**
- Modify: `src/runtime/player-track.ts`, `src/runtime/player-track.test.ts`, `src/runtime/overlay.ts`, `src/runtime/overlay.test.ts`

**Interfaces:**
- Produces: `TrackDeps.onVideo?: (shrinkId: string, scale: number) => void` — called when a `Creative:requestResize` Cuelay sent is resolved ok, with the scale that request asked for (`1 − (1 − e.scale) × ease(k)`), including `halt`'s request back to whole. Never on a refusal, never after `destroy`.
- ponytail: replies are trusted in arrival order; a late reply to an earlier step could briefly set an older scale — track a request counter if a player reorders replies.
- `mountOverlay` passes `onVideo: (id, s) => stage?.video(id, s)`.

- [ ] **Step 1: Write the failing tests** (use the file's existing fake session/timers helpers):
  - `each granted step reports its scale` — shrink `.6`, transition `0.1` (3 steps): `onVideo` calls end with `['shrink-1', .6]`, every reported scale is in `[.6, 1)` and they are non-increasing.
  - `a refused later step reports the way back only once granted` — grant step 1, refuse step 2: last report is `['shrink-1', 1]` after the reply to `end shrink`; if that reply is also refused, the last report stays step 1's scale (the bands keep filling what the video really leaves).
  - `the way back reports down to 1`.
  - overlay: `a band follows the granted resize` — mount with a creative carrying a vertical band; after the first granted `requestResize` the band's outer `width` is non-zero.
- [ ] **Step 2:** `npm test -- src/runtime` → FAIL.
- [ ] **Step 3:** Implement in `request()` (`.then` on the send promise).
- [ ] **Step 4:** `npm test -- src/runtime` → PASS.
- [ ] **Step 5: Commit** `feat(runtime): the Player track reports each resize the player granted; the overlay moves the bands with it`

### Task 5: Editor actions

**Files:**
- Modify: `src/editor/actions.ts`, `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `syncBands`, `bandsOf` (Task 1).
- Produces:
  - `addLShape(p, at)` (exists, from `9772cc1`) now: shrink `{scale:.6, corner:'top-left', transition:1, layout:'corner'}`, default fallback (`showAnyway` — bands ignore it, Task 3), three box layers `Side band n`, `Bottom band n`, `Corner band n` with `band` set, fill `#111827`, `enter/exit: 'none'` (the reveal is the motion). Same return type.
  - `setLayout(p: Project, shrinkId: string, layout: BandLayout): Project` — sets it (absent when `'vertical'`); to `corner` adds a `Corner band` if none; away from `corner`, a corner band loses `band` (stays a bound layer, box kept).
  - `updateEvent`, `setReference` end with `syncBands`.
  - `deleteEvent` and `bindLayer(…, null)` drop `band` from the layers they unbind.
  - `movable()` also skips bands (placed by their shrink).
- [ ] **Step 1: Write the failing tests:**
  - update `addLShape: …` — three bands, names, `band`, boxes for frame 1000×500 as in Task 1, shrink has `transition: 1` and `layout: 'corner'`.
  - `setLayout to vertical keeps the corner band as an ordinary bound layer` — its `band` absent, its content and box unchanged, still `{event:'shrink-1'}`; then `setLayout(…, 'corner')` adds a new `Corner band` (4 layers, exactly one with `band:'corner'`).
  - `changing the shrink's scale or corner moves its bands` — `updateEvent` to `.5`, `bottom-right` → vertical band box `{0,250,500,250}`.
  - `deleting the shrink keeps the bands as ordinary layers` — `band` absent, timing a window.
  - `moveLayers leaves a band where its shrink put it`.
- [ ] **Step 2:** `npm test -- src/editor/actions.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test -- src/editor` → PASS (app tests that assert two bands are updated to three here).
- [ ] **Step 5: Commit** `feat(editor): L-shape actions — three bands by default, a layout to change, bands kept in step with their shrink`

### Task 6: Editor canvas, properties, spec

**Files:**
- Modify: `src/editor/canvas.ts`, `src/editor/canvas.test.ts`, `src/editor/properties.ts`, its test (`src/editor/panels.test.ts`), `docs/superpowers/specs/2026-11-14-cuelay-design.md`

**Interfaces:**
- Consumes: `shrinkScaleAt` (Task 2), `Stage.video` (Task 3), `setLayout` (Task 5).

Behaviour:
- `canvas.update()`: for each shrink, `stage.video(e.id, shrinkScaleAt(e, ui.time))` before `stage.update`; the backdrop video uses `shrunk(size, shrinkScaleAt(e, t), e.corner)` (so it eases on the canvas too). Snapping keeps the final scale.
- A band gets no resize handles and is not dragged (like a locked layer); it is still pressable and selectable.
- Properties, shrink event: `select('layout', 'L-shape layout', …)` with options `vertical` "Side full height", `horizontal` "Bottom full width", `corner` "Three pieces", shown only when the shrink has bands.
- Properties, a band layer: the Position and Constraints sections are replaced by `<p class="props-hint">Placed by Shrink n: it fills the space the video leaves</p>`.
- Spec: replace the L-shape paragraph from `9772cc1` with: bands as pieces of the L (three layouts after pj-simid-client), placed from the resizes the player granted, content revealed at its final size, bands shown only while the video is smaller; the canvas draws the scale at the playhead.

- [ ] **Step 1: Write the failing tests:**
  - canvas `mid-transition the video and the bands are drawn at the scale for that instant` — shrink at 5 s, `.6`, transition 1, frame 640×360: at `t=5.5` backdrop width `512px` (0.8 × 640) and the vertical band outer `width` `20%`; at `t=8.5` (way back) the same; at `t=9` bands `after`.
  - canvas `a band has no handles and does not move` — select it, drag: box unchanged, no `[data-handle]`.
  - panels: `a shrink with bands offers the layout; a band says what places it` — the `layout` select's options and the hint text above.
- [ ] **Step 2:** `npm test -- src/editor` → FAIL.
- [ ] **Step 3:** Implement; update the spec.
- [ ] **Step 4:** `npm test` (whole suite) → PASS; tsc clean. Then in Chrome (tab 1296561776, editor at `http://127.0.0.1:5173/editor/` with the IMA sample video): add an L-shape, scrub through 5–6 s and 8–9 s, and run Preview, plus Preview with "Refusing player" — bands never cover the video and never leave the player's black in the L.
- [ ] **Step 5: Commit** `feat(editor): the canvas draws the shrink and its bands at the playhead's instant; L-shape layout in the properties; spec`
