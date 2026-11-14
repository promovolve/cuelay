# Cuelay Overlay Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the overlay runtime that runs inside the player's iframe. It renders a creative's layers on the video's clock, runs the Player-track events with their fallbacks, shows question cards, and handles clicks. Then prove it on real IMA.

**Architecture:** `src/creative/` holds the creative format and its validator, shared later by the editor (plan 4) and the export (plan 3). `src/runtime/` has four parts:
- **Pure cores:** constraint → CSS layout, a media clock that interpolates between time updates, and phase rules.
- **A DOM `Stage`** that knows nothing about SIMID, so the editor canvas can reuse it (one render path).
- **A `PlayerTrack`** that runs Player-track events through `SimidSession`.
- **`mountOverlay`**, which wires the parts to a session.

`probe/` gains a sample creative and VAST, so the built runtime can be run on real IMA.

**Tech Stack:** TypeScript (strict), Vite, Vitest, `happy-dom` (new dev dependency, DOM tests only). Runtime and protocol keep zero runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (§3 anti-goals, §4, §6.1 Player track / interactions, §6.2 runtime, §6.5, §8 stub, §10). Measured player behaviour: `docs/ima-capabilities.md`.

This is plan 2 of 4. Plan 3 (VAST snapshot + export bundle) inlines a creative into `overlay.html` and writes AdParameters. Plan 4 (editor) reuses `Stage`, `parseCreative` and `mountOverlay` with `FakePlayer` for preview.

## Global Constraints

- Runtime + protocol: plain TS, **zero dependencies**, one small bundle, no lazy-loaded chunks. Budget: the built overlay entry chunk is **≤ 12 KB gzip**.
- Creative JSON is **inlined in `overlay.html`** (`<script type="application/json" id="cuelay-creative">`). **No fetch before answering `init`.** Images and fonts load after.
- Visibility is recomputed from the clock on every update as **`start ≤ t < end`** (seconds, never pixels). Seek, replay and pause are correct by construction.
- **One render path:** `Stage` must not depend on `SimidSession` (`src/protocol/session.ts`) or `src/runtime/player-track.ts`. Pure helpers such as `isHttpUrl` are fine.
- Layout uses **constraints, not percentages**: each axis pins start / end / both / center / scale (spec §6.1, §10).
- Player-track event types: shrink video (size, corner, duration), pause, mute, fullscreen, extend ad duration. Each has a fallback: **`showAnyway`** (show its layers over the full video) or **`skip`** (skip this part).
- Entrance/exit animation: **presets only** (`none fade slide-up slide-down slide-left slide-right pop`, 300 ms).
- Question card: question + choices + optional skip. Answers are an internal event; **the send step is a stub** (spec §8). An answer carries only the card id and the choice: **nothing that identifies the viewer.**
- Anti-goals: the player is never left waiting for `init`/`startCreative`, a refused request never breaks the creative, and creative strings are never parsed as HTML.
- Measured IMA HTML5 behaviour (`docs/ima-capabilities.md`) that this plan must respect:
  - IMA never sends `Player:resize`, even after a granted resize. **Apply state on resolve.**
  - `Media:durationchange` may never arrive. Fall back to `creative.duration`. Never use `getMediaState().duration`.
  - Volume and fullscreen requests are always rejected with 1203, so those events always take their fallback.
  - On iOS, resize is rejected with 1203 under IMA defaults. The runtime learns this only from the reject.
  - `Media:timeupdate` arrives every ~250–266 ms. Interpolate between updates.
  - `Media:play` is not always sent at start. Treat an advancing `timeupdate` as playing.

## Review Focus

1. **A player grants a request but never sends the follow-up** (no `Player:resize`, no `Media:pause`). The runtime's own state, not the player's messages, decides what is shown, and the clock freezes on a granted pause. Covered in Task 4 (`pause freezes the clock without Media:pause`).
2. **A request times out (5 s) or is rejected mid-ad.** It counts as refused. Bound layers follow the fallback, and no layer stays stuck visible. Covered in Task 4 (`timeout counts as refused`).
3. **Creative strings containing markup** (`<img src=x onerror=…>` in text, question or choices). They render as text and no element is created. Covered in Task 3 (`text is never HTML`).
4. **Unparseable or invalid creative JSON in `overlay.html`.** Parsing happens inside the `init` handler, so `init` is rejected exactly once and nothing renders. Covered in Task 5 (`bad JSON rejects init`).
5. **The ad ends while an event is active** (paused with a card showing). Timers clear, the DOM goes away, and nothing is posted after the stop. Covered in Task 5 (`ad stopped mid-pause`).

## Not in this plan

- **Groups:** an editor concept (plan 4). The runtime renders a flat, z-ordered layer list.
- **`skippableState: 'adHandles'`** (a skip button the creative draws). IMA reported `notSkippable`. Task 6 checks what IMA reports for a VAST with `skipoffset`, and only then is it planned.
- **AdParameters content:** plan 3 defines it. The runtime ignores AdParameters for now.
- **Font subsetting** (plan 3) and the frame-size switcher (plan 4). The runtime only loads the `fonts` it is given.

---

### Task 1: Creative format and validator

**Files:**
- Create: `src/creative/creative.ts`, `src/creative/fixture.ts`
- Test: `src/creative/creative.test.ts`

**Interfaces:**
- Produces (`src/creative/creative.ts`):
  - `type Seconds = number`
  - `type Pin = 'start' | 'end' | 'both' | 'center' | 'scale'`: horizontal start = left, vertical start = top.
  - `type Box = { x: number; y: number; width: number; height: number; h: Pin; v: Pin }`: in design-frame px.
  - `type Preset = 'none' | 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'pop'`, `PRESETS: readonly Preset[]`
  - `type TextStyle = { family: string; size: number; weight: number; color: string; align: 'left' | 'center' | 'right'; lineHeight: number }`
  - `type BoxStyle = { fill?: string; radius?: number; borderWidth?: number; borderColor?: string; opacity?: number }`
  - `type Content =`
    - `{ kind: 'box' }`
    - `{ kind: 'text'; text: string; style: TextStyle }`
    - `{ kind: 'image'; src: string; fit: 'contain' | 'cover' | 'fill' }`
    - `{ kind: 'card'; question: string; choices: string[]; skip?: string; text: TextStyle; choice: { fill: string; color: string; radius: number } }`: `skip` is the skip button's label. If it is absent, the card has no skip.
  - `type Timing = { in: Seconds; out: Seconds } | { event: string }`: a layer is either on the timeline or bound to a Player-track event.
  - `type Layer = { id: string; name: string; box: Box; timing: Timing; enter: Preset; exit: Preset; style: BoxStyle; content: Content; click?: { url?: string } }`: `click` present means clickable. A missing `url` means the VAST click-through.
  - `type Fallback = 'showAnyway' | 'skip'`, `type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'`
  - `type PlayerEvent =`
    - `{ id; type: 'shrink'; at; duration; scale: number; corner: Corner; fallback }`
    - `{ id; type: 'pause' | 'mute' | 'fullscreen'; at; duration; fallback }`
    - `{ id; type: 'extend'; by: Seconds; fallback }`
    - (`id: string`, `at`/`duration`: `Seconds`)
  - `type Creative = { version: 1; frame: { width: number; height: number }; duration: Seconds; fonts: { family: string; src: string }[]; layers: Layer[]; events: PlayerEvent[] }`: `duration` is the reference video's length. Layers are bottom-to-top.
  - `class CreativeError extends Error`: message is `<path>: <problem>`, for example `layers[2].timing: out must be > in`.
  - `parseCreative(v: unknown): Creative`: throws `CreativeError` on the first problem and returns the input typed when it is valid.
- Produces (`src/creative/fixture.ts`): `fixture(over?: Partial<Creative>): Creative`. Builds a valid 640×360, 30 s creative: one text layer `t1` (in 1, out 2), no events.

- [ ] **Step 1: Write the failing tests** in `src/creative/creative.test.ts`:
  - `accepts the fixture`: `parseCreative(fixture())` equals `fixture()`.
  - `rejects`: a table of `[mutation, /path/]` pairs. Each one must throw `CreativeError` with a message matching its path:
    - `version: 2` → `/version/`
    - frame width 0 → `/frame/`
    - layer `out <= in` → `/layers\[0\]\.timing/`
    - negative `in`
    - duplicate layer ids → `/layers\[1\]\.id/`
    - binding to an unknown event id → `/layers\[0\]\.timing/`
    - shrink `scale` 0 or 1 → `/events\[0\]\.scale/`
    - two overlapping `shrink` events (5–11 and 10–12) → `/events\[1\]/`
    - two `extend` events
    - `click.url: 'javascript:alert(1)'` → `/click/`
    - card with one choice → `/choices/`
    - clickable card → `/click/`
    - unknown `content.kind`
    - unknown preset
    - non-finite numbers (`NaN`, `Infinity`) in a box
  - `events of different types may overlap`: a shrink 5–11 plus a pause at 6 parses.
- [ ] **Step 2: Run** `npx vitest run src/creative`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `parseCreative`. Write it by hand; no validation library (zero deps). Validation rules:
  - every number is finite;
  - sizes are > 0, times are ≥ 0, durations and `by` are > 0;
  - ids are unique within layers and within events;
  - `click.url`, when present, passes `isHttpUrl` from `src/protocol/messages.ts`;
  - a card has 2–6 non-empty choices and no `click`;
  - events of the same type must not overlap in `[at, at + duration)`, and there is at most one `extend`.
- [ ] **Step 4: Run** `npx vitest run src/creative`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(creative): creative format and validator`.

### Task 2: Layout and timing cores

**Files:**
- Create: `src/runtime/layout.ts`, `src/runtime/timing.ts`
- Test: `src/runtime/layout.test.ts`, `src/runtime/timing.test.ts`

**Interfaces:**
- Consumes: `Box`, `Layer` (Task 1).
- Produces:
  - `boxCss(box: Box, frame: { width: number; height: number }): Partial<Record<'left' | 'right' | 'width' | 'top' | 'bottom' | 'height', string>>`. The result is pure CSS, so a resized player needs no JS. On the horizontal axis, with `R = frame.width - x - width` (vertical is the same with top/bottom/height):
    - `start` → `left: x px`, `width: w px`
    - `end` → `right: R px`, `width: w px`
    - `both` → `left: x px`, `right: R px`
    - `center` → `left: calc(50% ± |x - frame.width/2| px)`, `width: w px`
    - `scale` → `left: x/W %`, `width: w/W %` (at most 4 decimals, trailing zeros dropped)
  - `type Phase = 'before' | 'on' | 'after'`
  - `windowPhase(t: number, start: number, end: number): Phase`
  - `layerPhase(layer: Layer, t: number, eventPhase: (id: string) => Phase): Phase`: a windowed layer uses `windowPhase(t, in, out)`; a bound layer uses `eventPhase(event)`.
  - `class MediaClock { constructor(maxLeadS = 0.5); sync(t: number, nowMs: number): void; play(nowMs: number): void; pause(nowMs: number): void; time(nowMs: number): number }`. While playing, `time` = last synced `t` + elapsed time, capped at `t + maxLeadS` so a stall can't run ahead. `pause` freezes at the current estimate. `sync` with a `t` different from the last one sets playing.

- [ ] **Step 1: Write the failing tests.**
  - **Layout** (frame 640×360):
    - `start`: `{x:40,w:160}` → `{left:'40px', width:'160px'}`
    - `end` → `{right:'440px', width:'160px'}`
    - `both` → `{left:'40px', right:'440px'}`
    - `center` with `x:240` → `{left:'calc(50% - 80px)', width:'160px'}`; with `x:400` → `calc(50% + 80px)`
    - `scale` `{x:64,w:160}` → `{left:'10%', width:'25%'}`
    - vertical `end` `{y:300,h:40}` → `{bottom:'20px', height:'40px'}`
  - **Timing:**
    - `windowPhase(1,1,2)` is `on` and `windowPhase(2,1,2)` is `after`: start inclusive, end exclusive.
    - Clock:
      - `sync(10,0)` then `time(100)` = 10.1; `time(5000)` = 10.5 (cap);
      - `pause(200)` then `time(1000)` = 10.2;
      - `play(1000)` then `time(1100)` = 10.3;
      - `sync(3,2000)` → `time(2000)` = 3 (seek back);
      - after `pause`, `sync` with the same `t` stays paused.
    - `layerPhase` for a bound layer returns whatever `eventPhase` returns for its id.
- [ ] **Step 2: Run** `npx vitest run src/runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** both modules.
- [ ] **Step 4: Run** `npx vitest run src/runtime`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(runtime): constraint layout and media clock`.

### Task 3: Stage (the shared renderer)

**Files:**
- Modify: `package.json` (`npm i -D happy-dom`)
- Create: `src/runtime/stage.ts`
- Test: `src/runtime/stage.test.ts` (first line `// @vitest-environment happy-dom`)

**Interfaces:**
- Consumes: `Creative`, `Layer`, `PRESETS` (Task 1); `boxCss`, `layerPhase`, `Phase` (Task 2).
- Produces (`src/runtime/stage.ts`, **no import of `session.ts` or `player-track.ts`**):
  - `STAGE_CSS: string`. Layers are absolutely positioned. `data-phase="before"` shows the `data-enter` preset's hidden pose and `data-phase="after"` the `data-exit` pose; both are `visibility:hidden; pointer-events:none` after a 300 ms transition. `none` means no transition.
  - `type StageHandlers = { click?: (layer: Layer, e: MouseEvent) => void; answer?: (layer: Layer, choice: number | 'skip') => void }`
  - `class Stage { constructor(creative: Creative, root: HTMLElement, handlers?: StageHandlers); update(t: number, eventPhase: (id: string) => Phase): void; dismiss(layerId: string): void; destroy(): void }`
    - The constructor injects `STAGE_CSS` and one `@font-face` per font, then renders every layer:
      - an outer element `[data-layer=<id>]` carries the box CSS and the preset attributes;
      - an inner element carries `style` (fill, radius, border, opacity) and the content.
    - Content: text via `textContent`; `<img alt=name>` with `object-fit`; a card is a `<p>` question, one `<button>` per choice, and a skip `<button>` only if `skip` is set.
    - `update` sets `data-phase` on each layer. A dismissed layer stays `after`.
    - Clicks reach `handlers.click` only for clickable layers whose phase is `on`.
    - `destroy` removes everything the stage added, the stylesheet included.

- [ ] **Step 1: Write the failing tests:**
  - `renders layers in order with constraint css`: the order of `[data-layer]` in the DOM equals the layer order, and `style.left` equals `boxCss`.
  - `text is never HTML`: text, question and choices set to `<img src=x onerror=alert(1)>` produce no `img` element, and `textContent` round-trips.
  - `update sets phases`: a windowed layer reads before/on/after at t = 0, 1, 2; a bound layer follows `eventPhase`.
  - `dismiss keeps a layer after`: the layer reads `after` even at t = 1.5.
  - `click only when on and clickable`
  - `card answers`: a choice click calls `answer(layer, 1)`; skip calls `answer(layer, 'skip')`; there is no skip button without `skip`.
  - `stylesheet covers every preset`: every name in `PRESETS` appears in `STAGE_CSS`.
  - `fonts become @font-face`
  - `destroy removes everything`: `root.innerHTML === ''` and no `<style>` left in `document.head`.
- [ ] **Step 2: Run** `npx vitest run src/runtime/stage`. Expected: FAIL.
- [ ] **Step 3: Implement** `Stage`. All elements are created with `document.createElement`; `innerHTML` is never used.
- [ ] **Step 4: Run** `npx vitest run src/runtime`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(runtime): stage renderer`.

### Task 4: Player track

**Files:**
- Create: `src/runtime/player-track.ts`
- Test: `src/runtime/player-track.test.ts` (fake timers, `pair()` from `src/protocol/fake-player.ts`)

**Interfaces:**
- Consumes: `PlayerEvent` (Task 1); `MediaClock`, `Phase`, `windowPhase` (Task 2); `SimidSession` (plan 1). The live environment is `session.env!.environmentData`.
- Produces:
  - `type TrackDeps = { session: SimidSession; clock: MediaClock; now: () => number; videoDuration: () => number }`
  - `class PlayerTrack { constructor(events: PlayerEvent[], deps: TrackDeps); tick(t: number): void; phase(id: string, t: number): Phase; resume(id: string): void; ended(): void; destroy(): void }`
  - Per-event state: `idle → pending → active | refused → done`. Each event fires **at most once**.
  - **Firing:** `shrink`, `pause`, `mute` and `fullscreen` fire on the first `tick` with `at ≤ t < at + duration`. An event already past its window when first seen goes straight to `done`. `extend` fires on the first `tick`.
  - **Requests and endings:**

    | Event | Request when fired | Ends when | Request at the end |
    |---|---|---|---|
    | shrink | `requestResize` to a rect `scale` × the creative dimensions in `corner`: 640×360, 0.6, top-right → `{x:256, y:0, width:384, height:216}` | `t ≥ at + duration` | `requestResize` back to the full creative dimensions |
    | pause | `requestPause`; on grant, `clock.pause` | a wall-clock timer of `duration` s, or `resume(id)`, whichever is first | `requestPlay`, then `clock.play` |
    | mute | `requestChangeVolume {volume, muted:true}` | `t ≥ at + duration` | `{muted:false}` |
    | fullscreen | `requestFullscreen`; if `!fullscreenAllowed`, refused without a request | `t ≥ at + duration` | `requestExitFullscreen` |
    | extend | `requestChangeAdDuration {duration: videoDuration() + by}`; if `!variableDurationAllowed`, refused without a request | `ended()` starts a `by`-second wall-clock timer | `requestStop` |

  - A reject or a timeout means `refused`. Refusals and failed end requests are reported with `session.log`.
  - `phase(id, t)`:
    - `idle` and `pending` → `before`;
    - `active` → `on`, except `extend`, which is `before` until `ended()`;
    - `refused` + `skip` → `after`;
    - `refused` + `showAnyway` → `windowPhase(t, at, at + duration)`, or for `extend`, `windowPhase(t, D - by, D)` with `D = videoDuration()`;
    - `done` → `after`.
  - `resume(id)` acts only on an `active` pause. On anything else it does nothing; for example, a card answered while its pause was refused under `showAnyway` just dismisses itself.
  - `destroy` cancels timers; no request is sent after it.

- [ ] **Step 1: Write the failing tests** (a started pair with a 640×360 environment, `videoDuration: () => 30`):
  - `shrink requests, shows, restores`:
    - `tick(4.9)` sends nothing;
    - `tick(5)` sends one `Creative:requestResize` whose `mediaDimensions` is `{x:256,y:0,width:384,height:216}`;
    - after a flush, `phase` is `on`;
    - `tick(11)` sends a resize to `{x:0,y:0,width:640,height:360}`, and `phase` is `after`.
  - `fires each event once`: `tick(5)` five times sends one request.
  - `refused showAnyway follows the window; refused skip hides`: policy `reject`, so `phase` at t = 6 is `on` and `after` respectively.
  - `timeout counts as refused`: policy `ignore`, advance 5000 ms, and the event is refused.
  - `pause freezes the clock without Media:pause`: once granted, `clock.time` stops advancing. After `duration` s, exactly one `requestPlay` is sent and the clock runs again.
  - `resume ends a pause early, once`: `resume` and the later timer together send exactly one `requestPlay`.
  - `fullscreen not allowed → refused without a request`
  - `mute sends muted true then false`
  - `extend`:
    - `tick(0)` sends `requestChangeAdDuration {duration: 35}` (with `by` = 5);
    - `phase` stays `before` until `ended()`, is `on` for 5 s after it, then a `requestStop` is sent.
  - `extend not allowed + showAnyway shows over the last by seconds`: `phase(id, 26)` is `on`.
  - `missed window goes to done`: the first `tick(20)` for an event at 5–11 sends nothing and `phase` is `after`.
  - `destroy during an active pause sends nothing after`
- [ ] **Step 2: Run** `npx vitest run src/runtime/player-track`. Expected: FAIL.
- [ ] **Step 3: Implement** `PlayerTrack`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS (all suites).
- [ ] **Step 5: Commit** `feat(runtime): player track with fallbacks`.

### Task 5: Overlay wiring and production entry

**Files:**
- Modify: `src/protocol/fake-player.ts`: add `notify(type: PlayerNotification, args: object = {}): void`, which sends any `Media:*` or `Player:log` notification.
- Create: `src/runtime/overlay.ts`, `src/runtime/main.ts`
- Test: `src/runtime/overlay.test.ts` (happy-dom, fake timers, `pair()`)

**Interfaces:**
- Consumes: everything above; `SessionHandlers`, `connectToParent` (plan 1).
- Produces (`src/runtime/overlay.ts`):
  - `type Answer = { card: string; choice: number | 'skip' }`
  - `type OverlayOptions = { root: HTMLElement; read: () => unknown; connect: (h: SessionHandlers) => SimidSession; openWindow?: (url: string) => void; onAnswer?: (a: Answer, session: SimidSession) => void; now?: () => number }`. Defaults:
    - `openWindow` = `window.open(url, '_blank', 'noopener')`;
    - `onAnswer` is the **stub**, `session.log('answer <card> <choice>')`;
    - `now` = `performance.now`.
  - `mountOverlay(opts: OverlayOptions): { destroy(): void }`:
    - **`init` handler:** `parseCreative(read())` (any throw rejects `init`), then build the `Stage`, `MediaClock` and `PlayerTrack`, then `update(0)`.
    - **`startCreative`:** starts a 50 ms interval `frame()` = `t = clock.time(now())`, then `track.tick(t)`, then `stage.update(t, id => track.phase(id, t))`.
    - **Media events:**
      - `Media:timeupdate` → `clock.sync`, then `frame()`;
      - `Media:pause` / `Media:play` → `clock.pause` / `clock.play`;
      - `Media:durationchange` sets the video duration (else `creative.duration`);
      - `Media:ended` → `track.ended()`;
      - `Player:adStopped`, `Player:adSkipped` and `Player:fatalError` → `destroy`.
    - **Click:** the URL is `layer.click.url ?? creativeData.clickThruUrl`; with no URL, nothing happens. Then, by `navigationSupport`:
      - `playerHandles` → `clickThru {x, y, playerHandles: true, url}`;
      - `adHandles` → `openWindow(url)` synchronously in the gesture, then `clickThru {…, playerHandles: false, url}`;
      - `notSupported` → nothing.
    - **Answer:** `stage.dismiss(layer.id)`, then `onAnswer`. If the card is bound to a `pause` event, also `track.resume(event)`.
- Produces (`src/runtime/main.ts`): `mountOverlay({ root: document.body, read: () => JSON.parse(document.getElementById('cuelay-creative')!.textContent!), connect: h => connectToParent(h) })`. The parse runs inside `read`, so it happens inside `init`.

- [ ] **Step 1: Write the failing tests:**
  - `invalid creative rejects init and renders nothing`: `read: () => ({})` gives `init` reply `reject` and an empty root.
  - `bad JSON rejects init`: `read` throws a `SyntaxError`, and the `init` reply is `reject`.
  - `time updates drive visibility`: `notify('Media:timeupdate', {currentTime: 1.5})` makes `t1` read `on`.
  - `refusing player: skip-fallback layers never show`: `refuseAll`; a `skip` shrink's bound layer reads `after` throughout.
  - `click`, with one case per `navigationSupport`:
    - `playerHandles` sends `clickThru` with `playerHandles: true` and the url from `init`'s `clickThruUrl`;
    - `adHandles` calls `openWindow` exactly once, then sends `clickThru` with `playerHandles: false`;
    - `notSupported` sends nothing;
    - a layer's own `url` wins over `clickThruUrl`.
  - `answering a pause-bound card resumes and logs only ids`: `received` contains one `Creative:requestPlay` and a `Creative:log` whose message is exactly `answer c1 0`.
  - `ad stopped mid-pause`: after `player.stop()`, the root is empty, and advancing 60 s posts nothing more.
- [ ] **Step 2: Run** `npx vitest run src/runtime/overlay`. Expected: FAIL.
- [ ] **Step 3: Implement** `notify`, `mountOverlay` and `main.ts`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(runtime): overlay wiring and production entry`.

### Task 6: Run the runtime on real IMA

**Files:**
- Create:
  - `probe/overlay.html`: the production runtime page. A `<script type="application/json" id="cuelay-creative">` holds the sample creative, followed by `<script type="module" src="../src/runtime/main.ts">`.
  - `probe/sample.xml`: the same as `vast.xml`, plus:
    - `InteractiveCreativeFile` → `{{BASE}}overlay.html{{QUERY}}`;
    - `<VideoClicks><ClickThrough>https://example.com/</ClickThrough></VideoClicks>`;
    - `skipoffset="00:00:05"` on `<Linear>`.
- Modify:
  - `vite.config.ts`: the middleware and `generateBundle` handle every `probe/*.xml`; the build input adds `overlay: 'probe/overlay.html'`.
  - `probe/host.ts`: `?vast=sample` loads `sample.xml`.
  - `docs/ima-capabilities.md`: add a "Runtime end-to-end" section.
- Test: `src/runtime/sample.test.ts`: `probe sample creative parses`. It reads `probe/overlay.html`, extracts the JSON and passes it through `parseCreative`.

The sample creative (640×360, `duration` 115.3, the length of `android.mp4`):

| Layer | Timing | Box | Enter / exit | Purpose |
|---|---|---|---|---|
| logo | 0–60 | top-left, pinned `start/start` | fade / fade | basic visibility |
| side panel | bound to shrink | left, `start/both` | slide-right / fade | shrink event |
| card `c1` | bound to pause | center | pop / fade | question card + pause |
| muted note | bound to mute | — | — | must never show on IMA |
| fullscreen note | bound to fullscreen | — | — | must never show on IMA |
| CTA | 3–40, clickable, no url | bottom-right, `end/end` | — | VAST click-through |
| thanks | bound to extend | — | — | end card |

Events:
- shrink at 5 s for 6 s, scale 0.6, top-right, `showAnyway`;
- pause at 14 s for 8 s, `showAnyway`;
- mute at 24 s for 3 s, `skip`;
- fullscreen at 28 s for 2 s, `skip`;
- extend by 5 s, `showAnyway`.

- [ ] **Step 1: Write the failing test** `probe sample creative parses`. Run `npx vitest run src/runtime/sample`. Expected: FAIL (no file).
- [ ] **Step 2: Create the sample files**, then make the config and host changes. Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 3: Build and check the budget.** Run `npm run build`, then `gzip -c dist/assets/overlay-*.js | wc -c`. Expected: ≤ 12288 bytes, and a single JS chunk for `overlay.html` (no lazy chunks).
- [ ] **Step 4: Chrome desktop run.** Use the built probe on a public HTTPS host: the owner uploads `dist/` to R2 as in plan 1. Open `…/probe/index.html?vast=sample` and record each item:
  1. the logo appears at 0 s;
  2. at 5 s the video shrinks with the side panel shown, and both restore at 11 s;
  3. at 14 s the video pauses with the card; tapping a choice hides the card and resumes;
  4. the muted and fullscreen notes never appear;
  5. tapping the CTA opens **exactly one** tab, to example.com. Also record `navigationSupport` and whether `creativeData.clickThruUrl` arrived;
  6. after the video ends, "thanks" shows for about 5 s and then the ad ends. Record the AdEvent times;
  7. the `skippableState` IMA reports with `skipoffset`.
- [ ] **Step 5: iPhone runs** (owner), with IMA defaults and with `?vast=sample&iosplayback=own`. Under defaults, item 2 is the shrink fallback: the side panel shows over the full-size video.
- [ ] **Step 6: Act on results.** These were not measured before, so each failure gets a ruling in the ledger, and the fix in Tasks 4–5 gets a failing test first:
  - zero or two tabs opened (item 5): pick the `clickThru` mode that opens exactly one on IMA;
  - IMA ends the ad at video end despite the granted extend (item 6): document it, and report it to the owner as an extend limitation on IMA;
  - `skippableState` is `adHandles` (item 7): report to the owner before plan 3.

  Record every item in `docs/ima-capabilities.md`.
- [ ] **Step 7: Commit** `feat(probe): runtime end-to-end on IMA` (sample files, config, doc).

### Task 7: Skip button when the player hands skip to the creative (owner decision, after Task 6)

Task 6 found that with a VAST `skipoffset`, IMA reports `skippableState: 'adHandles'` and draws no skip button. The owner chose to have the runtime draw one. SIMID's `init` does not carry the skip offset, so it comes from AdParameters, which plan 3's export writes from the agency VAST.

**Files:**
- Create: `src/creative/ad-parameters.ts`, test `src/creative/ad-parameters.test.ts`
- Modify: `src/runtime/overlay.ts`, `src/runtime/overlay.test.ts`

**Interfaces:**
- Produces (`src/creative/ad-parameters.ts`):
  - `type AdParameters = { skipOffset?: number }`: the contract plan 3's export writes into `<AdParameters>` as JSON.
  - `parseAdParameters(s: string): AdParameters`: never throws. Non-JSON, non-objects and a `skipOffset` that is not a finite number ≥ 0 are dropped.
- Overlay behaviour: only when `skippableState === 'adHandles'`, the overlay adds a `<button data-cuelay-skip>` to the root, above the layers, at the right edge 64 px from the bottom. The offset is `skipOffset ?? 5`.
  - While `t < offset` (video clock), the button is disabled and reads `Skip in N` (N = whole seconds left, rounded up).
  - Once `t ≥ offset`, it reads `Skip ›` and is enabled. A tap sends `Creative:requestSkip`; a refusal is logged.
  - `destroy` removes the button.

- [ ] **Step 1: Write the failing tests.**
  - `parseAdParameters`: `'{"skipOffset":7}'` → `{skipOffset:7}`; `'not json'`, `'[]'`, `'{"skipOffset":-1}'` and `'{"skipOffset":"5"}'` → `{}`.
  - `adHandles: skip button counts down, then skips`: with AdParameters `{"skipOffset":5}`, `t=3.2` reads `Skip in 2` (disabled); `t=5` reads `Skip ›`; a click sends one `Creative:requestSkip`; the player's `Player:adSkipped` then empties the root.
  - `default offset is 5 s`: AdParameters `not json` → disabled at `t=4.9`, enabled at `t=5`.
  - `no skip button unless adHandles`: `playerHandles` and `notSkippable` render no `[data-cuelay-skip]`.
- [ ] **Step 2: Run** `npx vitest run src/creative/ad-parameters src/runtime/overlay`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(runtime): skip button when the player hands skip to the creative`.
