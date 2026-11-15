# Cuelay Editor 4a: Shell, Project File, Canvas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser-only editor where a designer opens or creates a `.cuelay` project, sets a reference video, adds text, box and image layers, places them on a canvas over the video frame (drag, resize, snapping guides, numeric X/Y/W/H, constraints), edits their style and timing in a properties panel, undoes any gesture in one step, and saves the project back to a file.

**Architecture:**
- `src/project/` holds the project file: its model, its validator (opening a file is a trust boundary) and its serialization.
- `src/editor/` is the app:
  - **One store** (`commit` starts an undo step, `replace` amends it, so one gesture is one undo step) holds the project. UI state (selection, playhead, frame size) lives outside undo.
  - **Pure actions** change the project.
  - **lit-html templates** render the shell, layers panel and properties.
  - **The canvas** reuses plan 2's `Stage` over a `<video>` backdrop (one render path), with a selection overlay and pure snapping.

**Tech Stack:** TypeScript (strict), Vite, Vitest (happy-dom for DOM tests, jsdom where XML is parsed). New dependency **`lit-html` 3.3.3** (exact pin: newest release outside the owner's 30-day cooldown; its only dependency is `@types/trusted-types`). Editor only: runtime and protocol stay dependency-free.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (§2, §3 anti-goals, §5.2, §6.1, §6.5, §9, §10). Built on plans 1–3: `Stage` / `STAGE_CSS` (`src/runtime/stage.ts`), `boxCss` (`src/runtime/layout.ts`), `parseCreative` (`src/creative/creative.ts`), `Tag` (`src/vast/tag.ts`).

This is plan 4a of 3 editor plans. 4b: timeline, Player track, question cards, preview through `FakePlayer` with a refuse switch. 4c: tag setup (snapshot, paste, checks) and export download.

## Global Constraints

- **Static, browser-only.** The editor builds to static files (`editor/index.html`). No server, no accounts (spec §5, owner: "not a platform yet"). `src/editor` and `src/project` use browser APIs only.
- **UI stack (§6.5):** `lit-html` `render(template, container)` only: no `LitElement`, no Shadow DOM, **one global stylesheet** (`src/editor/editor.css`). No `unsafeHTML`: every user string goes through a lit-html text binding.
- **One store:** every project change goes through `commit` / `replace`; **one gesture = one undo step**. Selection, playhead and frame size are not undoable.
- **One render path:** the canvas renders layers with plan 2's `Stage`, never a second renderer.
- **Units:** box values are design-frame px; time is **seconds** (never pixels).
- **Constraints, not percentages:** each layer pins `h` / `v` to `start | end | both | center | scale` (§6.1).
- **Project files are untrusted input.** `parseProject` validates everything (creative, tags with their snapshots, assets) before the editor uses it. A failed open leaves the current project untouched.
- **A designer never writes HTML/CSS** to get a normal result (§3).

## Review Focus

1. **Opening a broken or hostile `.cuelay`:** wrong version, invalid creative, a tag whose verification string is not a single `<Verification>` element, non-base64 assets. Rejected with a `path: problem` message; the open project is unchanged. Covered in Task 1 (`rejects`) and Task 3 (`a failed open keeps the project`).
2. **A drag that ends badly** (`pointercancel`, pointer released outside the window). The gesture ends, it is one undo step, and nothing stays in drag mode. Covered in Task 4 (`pointercancel ends the gesture`).
3. **Undo granularity:** a drag of 50 moves undoes in one step; typing a value commits on `change`, not per keystroke. Covered in Task 2 (`replace amends the current step`) and Task 4 (`a drag is one undo step`).
4. **Layer names and text containing markup** (`<img src=x onerror=…>`). Shown as text in the layers panel, properties and canvas. Covered in Task 5 (`markup stays text`).
5. **Unsaved work and a reload or tab close:** the browser asks before leaving when there are unsaved changes, and not after a save. Covered in Task 3 (`warns before leaving with unsaved changes`).

## Not in this plan

- **Groups** (§6.1). Multi-select moves layers together. Groups need a tree in the layers panel and flattening on export: a later plan, owner to confirm the need.
- **Curated, subset web fonts** (§9). Text uses system font stacks until then.
- **Timeline, Player track, question cards, preview** (4b). In 4a a layer's timing is edited as numbers (in/out), and a playhead slider moves the backdrop.
- **Tags UI, snapshot, export download, VAST-URL reference video** (4c). Tags are kept and validated in the project file, but not edited.

## Calls made without the owner (check these)

- **The reference video is referenced, not embedded:** an http(s) MP4 URL, or a local file that must be picked again after opening the project (the file keeps its name, size and duration). Embedding videos would make project files tens of MB.
- **Editing happens at the design frame size.** The frame-size switcher (small inline, large inline, fullscreen, vertical) is a preview of how constraints behave, with editing turned off.
- **The properties panel edits one layer at a time.** Multi-select is for move, nudge, delete and duplicate.
- **Snapping threshold 4 design px**, to frame edges and centres and to other layers' edges and centres.

---

### Task 1: Project file model and validator

**Files:**
- Create: `src/project/project.ts`, `src/project/base64.ts`
- Modify: `src/vast/tag.ts`: add `parseTag`.
- Test: `src/project/project.test.ts` (jsdom), `src/vast/tag.test.ts`

**Interfaces:**
- Produces (`src/project/project.ts`):
  - `type ReferenceVideo = { name: string; width: number; height: number; duration: number; url?: string }`: `url` is http(s). Without it the video is a local file the user picks again.
  - `type Project = { version: 1; name: string; baseUrl: string; reference: ReferenceVideo | null; creative: Creative; tags: Tag[]; assets: Record<string, Uint8Array> }`: asset keys are `assets/<name>`. `baseUrl` may be `''` until export setup (4c).
  - `class ProjectError extends Error`: message is `<path>: <problem>`.
  - `emptyProject(): Project`: name `Untitled`, no reference, the creative frame 640×360, duration 30, no layers, no events, no tags, no assets.
  - `parseProject(text: string): Project`: parses the file JSON; throws `ProjectError`.
  - `serializeProject(p: Project): string`: JSON with assets as base64 strings. `parseProject(serializeProject(p))` deep-equals `p`.
- Produces (`src/project/base64.ts`): `toBase64(b: Uint8Array): string`, `fromBase64(s: string): Uint8Array` (throws on invalid input).
- Produces (`src/vast/tag.ts`): `parseTag(v: unknown, path: string): Tag`. It checks the shape of every field. URLs are non-empty strings (agency URLs keep their macros, so they are not URL-parsed). Each `verifications` entry must parse (`DOMParser`, `text/xml`) to exactly one root element named `Verification`.

- [ ] **Step 1: Install** `npm install -E lit-html@3.3.3`. Expected: `package.json` `dependencies` lists `"lit-html": "3.3.3"`.
- [ ] **Step 2: Write the failing tests:**
  - `round trip`: a project with one text layer, one tag (`snapshotFixture()`), and an asset `assets/a.png` with bytes `[0, 255, 7]`. Serialize then parse deep-equals it, and the asset comes back as a `Uint8Array`.
  - `emptyProject parses`.
  - `rejects`: each case throws `ProjectError` with a message matching its pattern:
    - not JSON → `/JSON/`
    - `version: 2` → `/version/`
    - an invalid creative → `/^creative\.layers/`
    - a tag verification `<script>x</script>` → `/tags\[0\]\.snapshot\.m\.verifications\[0\]/`
    - two root elements → same pattern
    - an asset key `x.png` → `/assets/`
    - asset value `!!` → `/assets\["assets\/a\.png"\]/`
    - a reference `url` `javascript:x` → `/reference\.url/`
  - In `tag.test.ts`, `parseTag accepts a snapshot fixture tag`.
- [ ] **Step 3: Run** `npx vitest run src/project src/vast/tag.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.** Hand-written validation (no library), in the style of `parseCreative`. `CreativeError` messages are prefixed `creative.`.
- [ ] **Step 5: Run** the same command. Expected: PASS.
- [ ] **Step 6: Commit** `feat(project): project file model, validator and serialization`.

### Task 2: Store with gesture-sized undo, and pure actions

**Files:**
- Create: `src/editor/store.ts`, `src/editor/actions.ts`
- Test: `src/editor/store.test.ts`, `src/editor/actions.test.ts`

**Interfaces:**
- Produces (`src/editor/store.ts`):
  - `class Store<S>`
  - `constructor(initial: S, limit = 200)`
  - `state: S` (read-only)
  - `commit(f: (s: S) => S): void`: a new undo step.
  - `replace(f: (s: S) => S): void`: amends the current step. With no step yet, it acts as `commit`.
  - `undo(): void`, `redo(): void`, `canUndo: boolean`, `canRedo: boolean`
  - `reset(s: S): void`: new history, used after open or new.
  - `subscribe(fn: () => void): () => void`
  - `version: number`: increments on every change.
  - A `commit` after `undo` drops the redo branch.
- Produces (`src/editor/actions.ts`): pure `(p: Project, …) => Project` functions that never mutate their input:
  - `addLayer(p, kind: 'text' | 'box' | 'image', o?: { src?: string; width?: number; height?: number }): { project: Project; id: string }`: a new layer centred in the frame, timing `{ in: 0, out: creative.duration }`, presets `fade`, a unique id (`text-1`, `box-2`, …).
  - `updateLayer(p, id, f: (l: Layer) => Layer)`
  - `setBox(p, id, box: Partial<Box>)`: rounds x, y, width and height to integers, with a minimum size of 8.
  - `moveLayers(p, ids, dx, dy)`
  - `deleteLayers(p, ids)`
  - `duplicateLayers(p, ids): { project: Project; ids: string[] }`: offsets the copies by 16 px.
  - `reorder(p, id, to: 'up' | 'down' | 'top' | 'bottom')`
  - `setReference(p, r: ReferenceVideo)`: sets `creative.frame` to `r.width × r.height` and `creative.duration` to `r.duration`. It clamps layer timings to the new duration.
  - `addAsset(p, path, bytes)`

- [ ] **Step 1: Write the failing tests:**
  - `commit / undo / redo`.
  - `replace amends the current step`: one `commit` and 50 `replace`s, then a single `undo`, returns the initial state.
  - `commit after undo drops redo`.
  - `limit` (with 3).
  - `reset clears history`.
  - `subscribe fires per change and unsubscribes`.
  - Actions: `addLayer centres and numbers ids`, `setBox rounds and clamps to 8`, `moveLayers moves only the given ids`, `duplicate offsets and keeps order above the source`, `reorder`, `setReference clamps timings` (a layer at 0–30 becomes 0–20 with a 20 s reference), and `actions do not mutate their input` (deep-freeze the input).
- [ ] **Step 2: Run** `npx vitest run src/editor`. Expected: FAIL.
- [ ] **Step 3: Implement.** History is an array of states plus an index. Actions return new objects along the changed path only.
- [ ] **Step 4: Run** `npx vitest run src/editor`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): store with gesture-sized undo and project actions`.

### Task 3: App shell, open/save, shortcuts

**Files:**
- Create: `editor/index.html`, `src/editor/main.ts`, `src/editor/app.ts`, `src/editor/editor.css`, `src/editor/files.ts`
- Modify: `vite.config.ts`: add build input `editor: 'editor/index.html'`.
- Test: `src/editor/app.test.ts` (happy-dom)

**Interfaces:**
- Consumes: `Store`, actions (Task 2), `parseProject` / `serializeProject` / `emptyProject` (Task 1).
- Produces:
  - `src/editor/app.ts`: `type Ui = { selection: string[]; time: number; frame: FrameSize; error?: string }`, `type FrameSize = 'design' | 'small' | 'large' | 'fullscreen' | 'vertical'`, and `mountApp(root: HTMLElement, deps?: AppDeps): { store: Store<Project>; ui: () => Ui; destroy(): void }`.
  - `AppDeps = { download?: (name: string, text: string) => void; pickFile?: (accept: string) => Promise<File | null> }`, so tests stand in for the browser's file dialogs.
  - `src/editor/files.ts`: the default `download` (a Blob plus a temporary `<a download>`) and the default `pickFile` (a hidden `<input type=file>`).
- Layout: a toolbar on top, then three columns (layers, canvas, properties). Task 3 renders the canvas and panels as placeholders.
  - **Toolbar items:** New, Open, Save, Undo, Redo, Add text, Add box, Add image, Reference video (pick a file or enter a URL), the frame-size select, and the playhead slider (`0…duration`, step 0.1).
  - **Shortcuts:**
    - Cmd/Ctrl+Z: undo. Shift+Cmd/Ctrl+Z: redo.
    - Delete / Backspace: delete the selection.
    - Arrows nudge 1 px, Shift+Arrows 10 px. Each press is its own undo step.
    - Cmd/Ctrl+D: duplicate.
    - Shortcuts are ignored while focus is in an `input`, `select` or `textarea`.
  - **Dirty state:** the project is dirty when `store.version` differs from the version at the last save or open. While dirty, `beforeunload` calls `preventDefault()`.
  - **Rerendering:** re-renders on store changes and UI changes.

- [ ] **Step 1: Write the failing tests:**
  - `renders the shell`: the toolbar buttons exist, and the title shows `Untitled`.
  - `save downloads the project`: the stub `download` receives `Untitled.cuelay`, and `parseProject` of its text deep-equals the store state.
  - `open replaces the project and history`: a stub `pickFile` returns a serialized project with 2 layers. Afterwards the store has them and `canUndo` is false.
  - `a failed open keeps the project`: a file containing `{}` leaves the store unchanged, and `ui().error` matches `/version/` and is shown in the page.
  - `shortcuts`: after adding a layer and selecting it, Cmd+Z removes it, Shift+Cmd+Z restores it, ArrowRight moves it 1 px, Delete removes it. A key event while an `input` has focus is ignored.
  - `warns before leaving with unsaved changes`: a dispatched `beforeunload` event is `defaultPrevented` after an edit, and not after a save.
- [ ] **Step 2: Run** `npx vitest run src/editor/app.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/editor && npm run typecheck && npm run build`. Expected: PASS, clean, and `dist/editor/index.html` exists.
- [ ] **Step 5: Commit** `feat(editor): app shell, open/save, shortcuts`.

### Task 4: Canvas: Stage over the video, selection, drag, resize, snapping

**Files:**
- Create: `src/editor/canvas.ts`, `src/editor/snap.ts`
- Modify: `src/editor/app.ts`: mount the canvas in the centre column.
- Test: `src/editor/snap.test.ts`, `src/editor/canvas.test.ts` (happy-dom)

**Interfaces:**
- Consumes: `Stage`, `STAGE_CSS` (plan 2); `Store`, `moveLayers`, `setBox` (Task 2); `Ui` (Task 3).
- Produces:
  - `src/editor/snap.ts`:
    - `type Rect = { x: number; y: number; width: number; height: number }`
    - `snap(moving: Rect, others: Rect[], frame: { width: number; height: number }, threshold = 4): { dx: number; dy: number; guides: { axis: 'x' | 'y'; at: number }[] }`
    - Candidates on each axis are the moving rect's start, centre and end against each other rect's start, centre and end and the frame's 0, centre and size. The nearest candidate within the threshold wins, separately per axis.
  - `src/editor/canvas.ts`: `mountCanvas(host: HTMLElement, o: { store: Store<Project>; ui: () => Ui; setUi: (u: Partial<Ui>) => void; assetUrl: (path: string) => string }): { update(): void; destroy(): void }`.
- Behaviour:
  - **Frame:** the design frame at design size, scaled with CSS `transform: scale(k)` to fit the column. Pointer deltas are divided by `k`.
  - **Backdrop:** a `<video muted playsinline>` of the reference, with `currentTime = ui.time`.
  - **Layers:** a `Stage` rebuilt when the creative changes. Image and font `src` under `assets/` resolve through `assetUrl` (object URLs, made once per asset, revoked on destroy). It updates at `ui.time`, and event-bound layers show as `on`.
  - **Selection:** clicking a layer selects it, Shift-click toggles it, and clicking empty space clears the selection. Selected layers get an outline and 8 resize handles (single selection only).
  - **Drag:**
    - `pointerdown` on a selected layer: `commit(moveLayers(…, 0, 0))`.
    - Each `pointermove`: `replace`, with the snapped total delta.
    - `pointerup` / `pointercancel` / `lostpointercapture`: the gesture ends.
    - Guides show while dragging.
  - **Resize:** from a handle, with the same commit-then-replace pattern; `setBox` clamps to the minimum size.
  - **Other frame sizes:** when `ui.frame !== 'design'`, the frame takes that size (`small` 320×180, `large` 1280×720, `fullscreen` 1920×1080, `vertical` 360×640), fitted to the column. The selection overlay is hidden and pointer editing is off.

- [ ] **Step 1: Write the failing tests:**
  - `snap`:
    - snaps the left edge to another rect's right edge within 4 px
    - snaps the centre to the frame centre
    - does not snap at 5 px
    - picks the nearest candidate per axis
    - returns guides at the snapped coordinates
  - `click selects, shift-click toggles, empty click clears`.
  - `a drag is one undo step`: a pointerdown, 20 pointermoves of +1 px, and a pointerup at scale 1 move the layer 20 px; one `undo` restores it.
  - `drag snaps to the frame centre`.
  - `pointercancel ends the gesture`: a later pointermove changes nothing.
  - `resize from the bottom-right handle` and `resize clamps to 8 px`.
  - `preview sizes disable editing`: with `frame: 'vertical'` the frame is 360×640 and a pointerdown on a layer changes nothing.
- [ ] **Step 2: Run** `npx vitest run src/editor/snap.test.ts src/editor/canvas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use pointer capture on the frame. Layer rects for hit-testing and snapping come from `box` at design size, not from measuring the DOM.
- [ ] **Step 4: Run** `npx vitest run src/editor`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): canvas with selection, drag, resize and snapping`.

### Task 5: Layers panel and properties

**Files:**
- Create: `src/editor/layers-panel.ts`, `src/editor/properties.ts`
- Modify: `src/editor/app.ts`: mount both panels. Add image: `pickFile('image/png,image/jpeg,image/webp,image/svg+xml')` → `addAsset` at `assets/<first 8 hex of SHA-256>.<ext>` (`crypto.subtle.digest`) → `addLayer('image', { src, width, height })`, sized to the image's natural size, fitted inside the frame.
- Test: `src/editor/panels.test.ts` (happy-dom)

**Interfaces:**
- Consumes: actions (Task 2), `Store`, `Ui` (Task 3), `PRESETS`, `Pin` (`src/creative/creative.ts`).
- Produces: `layersPanel(p: Project, ui: Ui, on: PanelEvents): TemplateResult`, `properties(p: Project, ui: Ui, on: PanelEvents): TemplateResult`.
  - `PanelEvents = { select(ids: string[]): void; commit(f: (p: Project) => Project): void }`
- **Layers panel:** top layer first. Click selects and Shift-click toggles. Double-click renames: an input that commits on `change`, with Escape cancelling. Each row has buttons up, down, duplicate and delete.
- **Properties** (single selection; several selected shows `N layers selected`):
  - **Position:** X, Y, W, H number inputs.
  - **Constraints:** an `h` select and a `v` select, using the `Pin` values.
  - **In / Out:** numbers, step 0.1, with `in < out ≤ duration` enforced on commit.
  - **Enter / Exit presets.**
  - **Box style:** fill, radius, border width and colour, opacity.
  - **Text:** a textarea plus family (`system-ui, sans-serif` / `Georgia, serif` / `ui-monospace, monospace`), size, weight, colour, align, line height.
  - **Image:** fit, plus a replace button.
  - **Click:** a checkbox, plus a URL that falls back to the VAST click-through when empty. An invalid URL is shown as an error and not committed.
  - Every field commits on `change`, never on `input`.

- [ ] **Step 1: Write the failing tests:**
  - `panel lists top layer first and selects`.
  - `rename commits once on change, Escape cancels`.
  - `up/down/duplicate/delete`.
  - `X change commits one step`.
  - `in/out validation keeps the old value on in ≥ out`.
  - `click url must be http(s)`.
  - `markup stays text`: a layer named and with text `<img src=x onerror=alert(1)>` creates no `img` element in the panel or properties, and shows the literal text.
  - `add image stores the asset and sizes the layer`: uses a stub `pickFile` returning a 1×1 PNG `File`; asserts the asset key matches `/^assets\/[0-9a-f]{8}\.png$/` and the layer box fits inside the frame.
- [ ] **Step 2: Run** `npx vitest run src/editor/panels.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): layers panel and properties`.

### Task 6: Drive the editor in Chrome

**Files:**
- Modify: `docs/editor-e2e.md` (create): results with screenshots described in words.

- [ ] **Step 1: Serve** `HTTP=1 npx vite --host 127.0.0.1 --port 5173` in the background with its log in the workspace, and open `http://127.0.0.1:5173/editor/` in Chrome.
- [ ] **Step 2: Run** the session below, recording each item as ✅, ⚠️ or ❌:
  1. Set the reference by URL to `https://storage.googleapis.com/interactive-media-ads/media/android.mp4`. The frame becomes 640×360 (or the video's size), and the duration matches the video.
  2. Add text, a box and an image (a small PNG written to the scratchpad, uploaded through the file chooser). Each appears centred.
  3. Drag the box to the frame centre and to the text's edge: guides show and it snaps. One Cmd+Z undoes the whole drag.
  4. Resize from a corner. Type X/Y/W/H. Set the box's pins to `end`/`end`.
  5. Switch frame sizes. The box pinned `end`/`end` stays at the bottom-right corner in `large` and `vertical`, and editing is off there.
  6. Move the playhead past a layer's Out. The layer hides, and the video frame follows the playhead.
  7. Save, then reload. Save first: the unsaved-changes prompt is a browser dialog that would block automation; Task 3's test covers it. Open the saved file. It looks identical.
  8. Rename a layer to `<b>x</b>`: it shows as literal text.
- [ ] **Step 3: Write** the results into `docs/editor-e2e.md`. Run `npm test`. Expected: PASS.
- [ ] **Step 4: Commit** `docs(editor): 4a end-to-end in Chrome`.
