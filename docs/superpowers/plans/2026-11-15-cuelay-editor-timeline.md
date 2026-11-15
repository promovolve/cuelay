# Cuelay Editor 4b: Timeline, Player Track, Cards, Marquee, Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The designer can:
- time layers on a timeline,
- script Player-track events (shrink, pause, mute, fullscreen, extend), each with a fallback,
- build brand-lift question cards and marquee bands,
- watch the creative run through the real overlay runtime over the reference video, with a switch that makes the player refuse every request.

**Architecture:**
- **Marquee:** a new content kind in the creative format, drawn by the runtime's `Stage`, so the editor and the player share one render path. Its position is pure CSS (`left` % of the band plus `translateX` % of the text), recomputed from `t` on every `Stage.update`. No measuring, so fonts and resizes cannot put it out of place.
- **Events and timings:** pure actions in `src/editor/actions.ts`. Every refusal is a designer-facing message, never an invalid project.
- **Timeline:** plain TS plus lit-html, the same pattern as the canvas. Gestures follow 4a's rule: the first move past 3 px commits, later moves replace.
- **Preview:** mounts the runtime's `mountOverlay` in the editor page. It talks to a `FakePlayer` over microtask messages, and the preview applies each granted request to a `<video>`: pause, play, resize, mute and stop.

**Tech Stack:** TypeScript (strict), Vite, Vitest (happy-dom), lit-html 3.3.3 (already installed). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md`: §3, §6.1 (timeline, Player track, cards, marquee, preview), §6.2, §8 (answers stay a stub). Built on 4a (`src/editor/*`, `src/project/project.ts`) and plan 2:
- `Stage`, `STAGE_CSS` (`src/runtime/stage.ts`)
- `mountOverlay` (`src/runtime/overlay.ts`)
- `PlayerTrack` (`src/runtime/player-track.ts`)
- `FakePlayer` (`src/protocol/fake-player.ts`)
- `SimidSession` (`src/protocol/session.ts`)

This is plan 4b of 3 editor plans. 4c covers tag setup (snapshot, paste, checks), the export download (zip) and per-tag text variables.

## Global Constraints

- **Static, browser-only.** No server (owner: "not a platform yet").
- **UI stack (§6.5):**
  - lit-html `render(template, container)` only: no `LitElement`, no Shadow DOM.
  - One global stylesheet, `src/editor/editor.css`.
  - No `unsafeHTML`: every creative and user string goes through a text binding or `textContent`.
- **One store:** every project change goes through `commit` / `replace`, and one gesture is one undo step. Selection, the selected event, the playhead, the frame size and preview mode are UI state and not undoable.
- **One render path:** the canvas and the preview draw layers with `Stage`. The preview runs the real `mountOverlay`.
- **Time is seconds, never pixels.** Timeline edits round to 0.1 s.
- **Runtime:**
  - `src/runtime`, `src/protocol` and `src/creative` stay dependency-free.
  - The runtime bundle stays **≤ 12 KB gzip** (`src/export/runtime-size.test.ts`).
- **The project is always valid:** every committed project passes `parseCreative`. An edit that would break it is refused with a message and not committed, so a saved file always reopens.
- **Marquee (§6.1):**
  - It crosses once, right to left, from `in` to `out`.
  - Its position is a function of `t`, so seek is exact and pause freezes it.
  - No looping, no hover pause, no left-to-right direction.
  - Timeline timing only: a marquee cannot be bound to an event.
- **Brand-lift answers (§8):** the runtime's stub only (a `Creative:log` line). Nothing identifying the viewer is added anywhere.

## Review Focus

1. **An event dragged or typed into an overlap with another event of the same type, or a second extend.** It is refused, the drag stops at the last valid place, and nothing invalid is committed. Covered in Task 2 (`addEvent refuses…`, `updateEvent refuses…`), Task 3 (`drag an event; an overlap stops it`) and Task 4 (`event properties`).
2. **Deleting an event that layers are bound to.** The layers fall back to the event's window on the timeline and never name a missing event; otherwise the saved file would not reopen. Covered in Task 2 (`deleteEvent rebinds its layers`).
3. **Leaving the preview mid-pause or mid-request.** No timers, stylesheets, listeners or playing video are left behind, and a second preview starts fresh. Covered in Task 5 (`destroy leaves nothing behind`).
4. **Seek and pause with a marquee.** The position follows `t` exactly: seeking back shows the earlier position, and the same `t` gives the same position. Covered in Task 1 (`marquee crosses once…`).
5. **Markup in a card's question or choices, or in marquee text** (`<img src=x onerror=…>`). Shown as text in the canvas, properties and preview. Covered in Task 1 (`marquee text is never HTML`) and Task 4 (`markup stays text`).

## Not in this plan

- **Groups** (§6.1): still waiting on the owner.
- **Tags, snapshot, export zip, text variables** (4c).
- **The player's skip button in the preview.** The preview player is `notSkippable`; the skip button was checked against IMA in plan 2.

## Calls made without the owner (check these)

- **Marquee position by CSS percentages, not measured text width.** This is exact under font loading and resizes, and needs no `document.fonts` wait. It replaces the earlier note "measure after fonts load".
- **A marquee cannot be bound to a Player event:** its crossing is defined by in and out.
- **Event defaults:**
  - each event lasts 3 s from the playhead, moved back to fit before the end
  - shrink is 60 % to the top-left
  - extend adds 5 s
  - fallback is "Show layers anyway"
- **New layer defaults:**
  - **Card:** 280×200 white.
  - **Marquee:** a full-width band 48 px high, pinned to the bottom.
  - **Marquee timing:** 0 to 10 s (or the whole video, if shorter).
- **Timeline snapping:** values round to 0.1 s, and an edge snaps to the playhead within 6 screen px.
- **An event can't end past the video's end** when added or edited. Events left past the end by a shorter reference video are flagged, not moved.
- **Extend in the timeline:** a chip at the end of the Player row, edited in properties, not dragged.
- **The preview runs the runtime in the editor page,** not `overlay.html` in an iframe. The bundled `overlay.html` path is covered by plan 3's IMA run.
- **Preview requires a reference video the browser can play.** A granted fullscreen is logged, not shown.

---

### Task 1: Marquee content kind, in the format and in Stage

**Files:**
- Modify: `src/creative/creative.ts`, `src/runtime/stage.ts`
- Test: `src/creative/creative.test.ts`, `src/runtime/stage.test.ts`

**Interfaces:**
- Produces (`src/creative/creative.ts`):
  - `Content` gains `{ kind: 'marquee'; text: string; style: TextStyle }`.
  - `parseCreative` validates it like text.
  - It rejects a marquee whose `timing` is `{ event }`, with `layers[i].timing: a marquee needs in/out timing`.
- Produces (`src/runtime/stage.ts`):
  - **DOM:** a marquee's `.cuelay-inner` gets class `cuelay-marquee` and holds one `<span>` with the text (`textContent`). The text style goes on the inner element.
  - **CSS:** `STAGE_CSS` adds `.cuelay-marquee{position:relative}` and `.cuelay-marquee>span{position:absolute;top:0;height:100%;display:flex;align-items:center;white-space:nowrap}`.
  - **Position:** on every `update(t)`, with `p = clamp((t − in)/(out − in), 0, 1)` rounded to 4 decimals, set `span.style.left = (100 − 100p)%` and `span.style.transform = translateX(−100p%)`. Write `0%`, never `-0%`. Skip the write when `p` is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - **creative.test:**
    - `a marquee parses`.
    - `rejects a marquee bound to an event`: matches `/^layers\[0\]\.timing/`.
  - **stage.test**, `marquee crosses once, right to left, on the video's clock`: a marquee in 10–20. `[left, transform]` at:
    - t = 5 and t = 10: `['100%', 'translateX(0%)']`
    - t = 15: `['50%', 'translateX(-50%)']`
    - t = 20 and t = 25: `['0%', 'translateX(-100%)']`
    - back at t = 15 after t = 25: `['50%', 'translateX(-50%)']` again
  - **stage.test**, `marquee text is never HTML`: text `<img src=x onerror=alert(1)>` creates no `img`, and `span.textContent` is the literal text.
- [ ] **Step 2: Run** `npx vitest run src/creative src/runtime/stage.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Also add `M` for marquee to `KIND` in `src/editor/layers-panel.ts`, and treat marquee like text wherever 4a switches on `content.kind` (`npm run typecheck` finds every place).
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS (`runtime-size.test.ts` included: ≤ 12 KB gzip), clean.
- [ ] **Step 5: Commit** `feat(runtime): marquee layer kind`.

### Task 2: Actions for events, cards, marquees and timings

**Files:**
- Modify: `src/editor/actions.ts`
- Test: `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `PlayerEvent`, `Layer`, `Content`, `parseCreative` (`src/creative/creative.ts`); `Project` (4a).
- Produces (`src/editor/actions.ts`, all pure). An action that can refuse returns `{ error: string }` instead of a `Project`; callers test `'error' in r`.
  - **`addLayer(p, kind: Content['kind'], o?)`** now also takes `'card'` and `'marquee'`:
    - **Card:** name `Question n`, 280×200, centred, style `{ fill: '#ffffff', radius: 12 }`.
      - Content: question `Have you heard of this brand?`, choices `['Yes', 'No']`, skip `Skip`.
      - Text: `system-ui, sans-serif`, 18, 600, `#111827`, left, 1.3.
      - Choice: fill `#2563eb`, colour `#ffffff`, radius 6.
    - **Marquee:** name `Marquee n`.
      - Box: x 0, y `frame.height − 48`, width `frame.width`, height 48, `h: 'both'`, `v: 'end'`.
      - Style: `{ fill: '#111827' }`. Enter and exit: `none`.
      - Text: `Your message here`, in `system-ui, sans-serif`, 24, 600, `#ffffff`, left, 1.2.
      - Timing: `{ in: 0, out: min(duration, 10) }`.
  - **`eventWindow(p, e: PlayerEvent): { in: number; out: number }`:** `[at, at + duration]`, or for extend `[max(0, duration − by), duration]`.
  - **`eventProblem(p, e: PlayerEvent): string | undefined`:** checks `e` against the project's other events (by id), and returns:
    - an overlap with the same type: `Overlaps the <type> at <at>–<end> s` (times with one decimal)
    - a second extend: `The ad already has an extend`
    - `at + duration > creative.duration`: `Ends after the video (<duration> s)`
  - **`addEvent(p, type, at): { project; id } | { error }`:**
    - ids are `<type>-n`, using 4a's numbering, across events
    - defaults as in "Calls made"
    - `at` is rounded to 0.1, and moved back so a 3 s event fits before the end
  - **`updateEvent(p, id, f: (e) => PlayerEvent): Project | { error }`:** refuses through `eventProblem`.
  - **`deleteEvent(p, id): Project`:** layers bound to it get timing `eventWindow(p, e)`.
  - **`setTiming(p, id, t: { in: number; out: number }): Project`:** rounds to 0.1, clamps to `0 ≤ in`, `out ≤ duration`, `out − in ≥ 0.1`.
  - **`bindLayer(p, id, eventId: string | null): Project`:**
    - With an id, timing becomes `{ event: eventId }` (a marquee is left unchanged).
    - With `null`, a bound layer goes back to `eventWindow` of its event.

- [ ] **Step 1: Write the failing tests:**
  - `addLayer card and marquee defaults`
  - `every added kind survives parseCreative`: one layer of each of the five kinds, plus one event of each type, then `parseCreative(p.creative)` does not throw.
  - `addEvent at the playhead`
  - `addEvent near the end moves back to fit`: at 29 in a 30 s video, `at` becomes 27.
  - `addEvent refuses an overlap and a second extend`: messages match `/Overlaps the pause at 4\.0–7\.0 s/` and `/already has an extend/`.
  - `updateEvent refuses an overlap and an end past the video`
  - `deleteEvent rebinds its layers to its window`
  - `setTiming rounds and clamps`
  - `bindLayer to an event and back; a marquee stays on the timeline`
  - The 4a `actions do not mutate their input` test, extended to the new actions.
- [ ] **Step 2: Run** `npx vitest run src/editor/actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/editor`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): actions for player events, cards, marquees and timings`.

### Task 3: Timeline, event selection, toolbar additions

**Files:**
- Create: `src/editor/timeline.ts`
- Modify: `src/editor/app.ts`, `src/editor/editor.css`
- Test: `src/editor/timeline.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: Task 2's actions; 4a's `Store`.
- Produces:
  - `Ui` gains `event?: string` (the selected Player event).
    - The app's `setUi` enforces exclusivity: a non-empty `selection` clears `event`, and a set `event` clears `selection`.
    - The store subscription also drops an `event` that no longer exists.
  - `mountTimeline(host: HTMLElement, o: { store: Store<Project>; ui: () => Ui; setUi: (u: Partial<Ui>) => void }): { update(): void; destroy(): void }`, mounted in a full-width row under the three columns.
- **Layout:**
  - A 120 px label column. Track width is `host.clientWidth − 120`, or 600 when that is ≤ 0. Pixels per second = track width / duration.
  - Rows from the top:
    - a ruler `[data-ruler]` with whole-second ticks and a label every 5 s
    - the Player row `[data-row="player"]`, with events as `[data-event="<id>"]` at `at…at+duration`, and an extend as a chip `[data-event]` at the row's right end, labelled `+<by> s`
    - one row per layer, top layer first, each with a bar `[data-bar="<layerId>"]` and handles `[data-edge="in"]` / `[data-edge="out"]`
  - A layer bound to an event draws its bar at `eventWindow` with `data-bound`. It has no handles and cannot be dragged.
  - An event whose window ends after the video gets `data-beyond` and the title `Past the end of the video`.
  - The playhead is `[data-playhead]` across all rows.
- **Gestures:** pointer capture on the timeline element, and `pointerup` / `pointercancel` / `lostpointercapture` end a gesture.
  - **The ruler:** pointerdown sets `ui.time` and moves on drag. This is `setUi`, never an undo step.
  - **A bar body:** moves in and out together.
  - **An edge:** changes that side through `setTiming`.
  - **An event:** moves `at` through `updateEvent`. A refused position is not applied, so the event stays at the last valid place.
  - **First move:** commits after 3 screen px; later moves replace.
  - **Snapping:** values round to 0.1 s, and a bar edge or event start within 6 screen px of the playhead snaps to `ui.time`.
  - **A press without movement selects:**
    - a bar selects its layer, and Shift toggles it
    - an event selects it
    - empty track space clears both
- **App:**
  - Toolbar buttons `data-action="add-card"` and `add-marquee`.
  - A select `data-field="add-event"` (Shrink, Pause, Mute, Fullscreen, Extend) adds at `ui.time` and resets to its placeholder. A refusal goes to `ui.error`.
  - Delete / Backspace with an event selected calls `deleteEvent` (one step).

- [ ] **Step 1: Write the failing tests** (`timeline.test.ts`, host `clientWidth` 720, so a 30 s video is 20 px/s):
  - `rows: player track first, then layers top first`: a layer at 5–10 has its bar at left `100px` and width `100px`.
  - `click the ruler moves the playhead; drag scrubs; not an undo step`
  - `drag a bar moves in and out together, one undo step, 0.1 s steps`
  - `drag an edge changes in or out; never past the other edge or the video`
  - `an edge snaps to the playhead within 6 px`
  - `drag an event; an overlap stops it at the last valid place`
  - `click selects a layer or an event; shift toggles; empty clears`
  - `a layer bound to an event shows under the event, without handles`
  - `an event past the end of the video is flagged`
  - `pointercancel ends the gesture`
  - In `app.test.ts`:
    - `selecting an event clears the layer selection and back; Delete removes the event; undo restores it`
    - `add card, add marquee, add event at the playhead; an overlapping event shows an error`
- [ ] **Step 2: Run** `npx vitest run src/editor/timeline.test.ts src/editor/app.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/editor && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): timeline with player track`.

### Task 4: Properties for events, cards, marquees and timing binding

**Files:**
- Modify: `src/editor/properties.ts`, `src/editor/app.ts` (pass `ui.event` through)
- Test: `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: Task 2's actions, Task 3's `Ui.event`, and 4a's `number` / `select` / `color` / `refuse` helpers in `properties.ts`.
- Produces: `properties(p, ui, on)` shows the event panel when `ui.event` is set. All fields commit on `change`. A refusal (a returned `{ error }`) is shown on the field with 4a's `refuse`.
- **Event panel:**
  - Title: the type and id.
  - Fields:
    - **At:** step 0.1, min 0.
    - **Duration:** step 0.1, min 0.1. Not for extend.
    - **Scale %:** 10–90, shrink only.
    - **Corner:** shrink only.
    - **Adds (s):** `by`, 0.1–30, extend only.
    - **Fallback** select: `showAnyway` → `Show layers anyway over the full video`, `skip` → `Skip this part`.
  - The names of the layers bound to it.
  - A `data-action="delete-event"` button.
- **Layer timing:** a select `data-field="timing"` with `Timeline` plus one option per event (`With <type> at <at> s`; extend: `With extend (+<by> s)`). It changes the layer through `bindLayer`. A marquee has no such select. The In / Out fields show only for timeline timing.
- **Card section:**
  - The question as a textarea.
  - One input per choice (`data-field="choice-<i>"`), each with a remove button (disabled at 2). An `add-choice` button is disabled at 6.
  - An empty choice is refused with `A choice needs a label`.
  - Skip: a checkbox `skip-on` and a label input `skip`. An empty skip label is refused.
  - The question text style uses the 4a text controls, keyed on `content.text`.
  - Choice fill, colour and radius.
  - Replaces 4a's "edited in a later version" note.
- **Marquee section:** the text and the text controls, without Align.

- [ ] **Step 1: Write the failing tests:**
  - `event properties: at, duration, scale, corner, fallback; an overlap is refused on the field`
  - `extend: adds`
  - `delete event`
  - `timing select binds a layer to an event and back`
  - `card: question, choices 2–6, empty choice refused, skip on/off, empty skip refused, choice colours`
  - `marquee: text and style, no timing select`
  - `markup stays text`: a card question and choice, and a marquee text, each `<img src=x onerror=alert(1)>`. No `img` element appears in the properties or the canvas, and the literal text shows.
- [ ] **Step 2: Run** `npx vitest run src/editor/panels.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): properties for player events, cards and marquees`.

### Task 5: Preview through FakePlayer, with a refusing player

**Files:**
- Create: `src/editor/preview.ts`
- Modify: `src/protocol/fake-player.ts`, `src/editor/canvas.ts`, `src/editor/app.ts`, `src/editor/editor.css`
- Test: `src/editor/preview.test.ts`, `src/protocol/fake-player.test.ts` (create if absent, or extend `conformance.test.ts`), `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `mountOverlay` (plan 2), `SimidSession`, `FakePlayer`.
- Produces:
  - **`FakePlayerOptions` gains two hooks:**
    - `onGranted?: (type: CreativeRequest, args: Record<string, unknown>) => void`, called after a request is resolved
    - `onLog?: (message: string) => void`, for `Creative:log`
  - **`src/editor/canvas.ts` exports, moved out of `mountCanvas` unchanged:**
    - `shownCreative(c: Creative, assetUrl): Creative`
    - `fitFrame(host, el, size): number`, which sets the size, scale and offset, and returns the scale
  - **`mountPreview(host: HTMLElement, o: { creative: Creative; videoUrl: string; log: (line: string) => void }): { refuse(on: boolean): void; destroy(): void }`:**
    - **DOM:** a `.cuelay-preview` frame at `creative.frame`, fitted with `fitFrame`. It holds a `<video playsinline>` and an overlay root (`inset: 0`).
    - **Wiring:**
      - Messages run session ⇄ player through `queueMicrotask`.
      - `mountOverlay({ root, read: () => JSON.parse(JSON.stringify(creative)), connect: h => (session = new SimidSession({ post }, h)) })`.
      - Start-up order: `session.start()`, then `player.init('{}')`, then `player.startCreative()`, then `video.play()`.
      - The player env sets `creativeDimensions` and `videoDimensions` to the frame.
    - **Video to player:**
      - `timeupdate` → `player.timeupdate(currentTime)`
      - `play`, `pause`, `ended` → `Media:play` / `Media:pause` / `Media:ended`
      - `durationchange` → `Media:durationchange { duration }`
    - **Granted request to video:**
      - `requestPause` → `pause()`; `requestPlay` → `play()`
      - `requestResize` → the video box becomes `args.mediaDimensions` (px in the frame)
      - `requestChangeVolume` → `muted = args.muted`
      - `requestStop` / `requestSkip` → `pause()`, logging `ad stopped`
      - `requestFullscreen` → logs `fullscreen (not shown in the preview)`
    - **Log:**
      - each granted request, as `granted <request name without "Creative:">`
      - each `Creative:log` message, as is (the runtime's `refused …` lines and the §8 stub's `answer <card> <choice>`)
    - **`refuse(on)`:** sets `player.refuseAll`.
    - **`destroy()`:** calls the overlay's destroy synchronously, pauses the video and drops its `src`, and removes the frame.
  - **App:**
    - **Preview button:** `data-action="preview"` toggles `Ui.preview?: boolean`. It is disabled with the title `Set a reference video to preview` while `videoUrl()` is null.
    - **While previewing:**
      - the preview covers the canvas column
      - the toolbar shows `data-field="refuse"` (`Refusing player`) and the log (`.preview-log`, newest last)
      - the layers, properties and timeline are `inert`
      - shortcuts are off
    - **Leaving:** leaving the preview, or any project change, destroys it.

- [ ] **Step 1: Write the failing tests** (happy-dom; the test stubs `video.play` / `video.pause` to dispatch `play` / `pause`):
  - `fake player reports granted requests and creative logs`
  - `preview runs the creative through the runtime`: a text layer at 0–5. After start-up, a `timeupdate` at 1 s shows `[data-layer]` with phase `on` inside the preview.
  - `a granted shrink shrinks the video`: shrink at 1 s, scale 0.5, top-right. After t = 1, the video style is `left: 320px; width: 320px; height: 180px`, and the log has `granted requestResize`.
  - `a refusing player applies the fallback`: with `refuse(true)`, a shrink with fallback `skip` and a bound layer leaves the layer `after`, and the log matches `/refused shrink/`.
  - `a pause event pauses the video, and its card's answer resumes it`: a pause at 1 s with a bound card. After t = 1, `video.pause` was called. Clicking choice 0 logs `answer card-n 0` and calls `video.play`.
  - `destroy leaves nothing behind`: destroy mid-pause, then advance fake timers 10 s. No request is sent after destroy, the `document.head` style count is back to where it was, the host is empty, and the video `src` is dropped.
  - In `app.test.ts`: `preview needs a reference video, locks editing while on, and ends on exit`.
- [ ] **Step 2: Run** `npx vitest run src/editor/preview.test.ts src/protocol src/editor/app.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): preview through a fake player with a refusing switch`.

### Task 6: Drive 4b in Chrome

**Files:**
- Modify: `docs/editor-e2e.md` (add a "4b" section).

- [ ] **Step 1: Serve** `HTTP=1 npx vite --host 127.0.0.1 --port 5173` in the background, with its log in the workspace. Open `http://127.0.0.1:5173/editor/`.
- [ ] **Step 2: Run** the session below, recording each item as ✅, ⚠️ or ❌. Save before any reload: the unsaved-changes prompt is a browser dialog.
  1. Set the reference by URL to `https://storage.googleapis.com/interactive-media-ads/media/android.mp4`.
  2. Add a marquee. Scrub the playhead: the text enters at the right at In, is halfway at the midpoint, and is gone at Out.
  3. Add a pause at 4 s and a card bound to it. Add a shrink at 8 s. Drag the shrink onto a second shrink: it stops before the overlap. Drag a bar and its edges, then undo each in one step.
  4. Preview with a granting player:
     - the marquee moves smoothly
     - the video pauses at 4 s with the card shown, and answering resumes it (the log shows `answer …`)
     - the video shrinks to a corner at 8 s and comes back
  5. Preview with `Refusing player` on: no pause and no shrink happen, each fallback shows (or skips) its layers, and the log shows `refused …`.
  6. Leave the preview mid-pause: no sound or video continues, and editing works again.
  7. Put `<b>x</b>` in a card question and a marquee text: it shows as literal text in the canvas and the preview.
  8. Save, open the file again: events, card and marquee are all intact.
- [ ] **Step 3: Write** the results into `docs/editor-e2e.md`. Run `npm test`. Expected: PASS.
- [ ] **Step 4: Commit** `docs(editor): 4b end-to-end in Chrome`.
