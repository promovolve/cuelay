# File Drop and Row Drag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Designers can drop files from their computer onto the canvas (an image becomes a layer where it lands, a video becomes the reference, a `.cuelay` opens) and can reorder the layers panel by dragging rows, into and out of groups.

**Architecture:**
- **File drop.** A small `src/editor/drop.ts` owns the drag events. It acts only on drags that carry files, outlines the canvas while one is over it, and stops the browser from opening a file dropped anywhere else on the page. Each dropped file goes through the same function the Add image, Open or Reference video button uses, so a drop gets the same checks and the same untrusted-file review.
- **Row drag.** A pure `moveRow` in `src/editor/groups.ts` moves a layer row or a group row above or below another row, changing group membership the way the tree shows it. The layers panel wires HTML5 drag and drop to it.

**Tech Stack:** TypeScript, lit-html, HTML5 drag and drop, vitest (happy-dom). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` §6.1 (the canvas, the layers panel). This is an owner request of 2026-11-16, not in the spec's text: "dropping files on to canvas is convenient", and include row drag-to-reorder. The patterns come from the owner's reference, `~/promovolve/platform/creative-designer/src/ui/image-drop.ts` and `layers.ts` (`wireRowDrag`, `computeDropTarget`).

## Global Constraints

- **Static only, no server.** A dropped image is stored in the project as an asset, exactly as Add image does. Nothing is uploaded.
- **Same checks as the buttons.** A dropped file goes through the button's own code path:
  - an image: type check, `imageSize`, `assetProblem`, `cleanSvg`;
  - a video: `probeVideo`;
  - a `.cuelay`: `parseProject`, `cleanProject`, the review, the discard `confirm`.

  No second copy of any check.
- **Runtime and export.** Nothing in `src/runtime/` or `src/export/` changes.
- **Undo.** A drop or a row drag is one undo step.
- **How files may be changed:**
  - Source and test files change only through the Edit/Write tools: no `sed -i`, no python or perl, no shell heredocs.
  - Don't delete `dist/` or `.superpowers/sdd/*`, and don't run `npm run build`.
  - Never trigger a browser dialog.
- **Commands.** Run tests as `npm test -- <path>`, and the dev server as `HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort`. Never use `npx`.

## Review Focus

1. **A file dropped just outside the canvas** (on a panel, the timeline, the toolbar) must not make the browser open it in the tab, which would lose unsaved work. Nothing happens. Pinned in Task 3 (`a file dropped anywhere else on the page is not opened by the browser`).
2. **A drag that carries no files** (a layer row being reordered, text dragged from a field) passes over the canvas without the outline and without a drop. Pinned in Task 3 (`a drag without files is ignored`).
3. **A dropped file that isn't what it claims**: a GIF named `.png`, a `.cuelay` that isn't JSON, a video the browser can't play, a PDF. Each is refused with the same banner as its button, and the project is unchanged. Pinned in Task 4 (`a dropped file is checked like a picked one`).
4. **A `.cuelay` from elsewhere, dropped** over a project with unsaved changes. It shows the same review as Open and the discard `confirm` only on Open. Pinned in Task 4 (`a dropped project from elsewhere is reviewed`).
5. **A row drag that empties or splits a group.** Dragging a group's last layer out removes the group, and no row drag ever leaves a group's layers apart: every `moveRow` result passes `parseProject(serializeProject(...))`. Pinned in Task 1 (`moving the last layer out removes the group` and the round trip in every case).

---

### Task 1: `moveRow`

**Files:**
- Modify: `src/editor/groups.ts`, `src/editor/groups.test.ts`

**Interfaces:**
- Consumes: `Project`, `Group`, `groupOf`, the layer and group helpers already in `groups.ts` and `actions.ts`.
- Produces:

```ts
export type Row = { layer: string } | { group: string };
/** Moves `source` to just above or below `target`, as the layers panel shows them (top first). Returns `p` itself for a no-op. */
export function moveRow(p: Project, source: Row, target: Row, place: 'above' | 'below'): Project;
```

**The rules.** "Above" means towards the viewer, which is a higher index in `creative.layers`.
- **A group row as the source** moves its whole block. The target's block is the target layer's group (or the layer alone), or the target group. The source lands above or below that block, never inside it.
- **A layer row as the source** first leaves its group; a group left empty is removed. Then:
  - onto a **member** of group G: it lands above or below that member and joins G;
  - onto **G's own row**: `above` puts it above G's block, not in G; `below` puts it at the top of G's block, in G. Both land at the same index; only the membership differs.
  - onto a **loose layer**: it lands above or below that layer, in no group.
- **Returns `p`** when the source is the target, or when a group is dropped on its own block.

- [ ] **Step 1: Write the failing tests.**
  - Start from layers `a b c d e` (bottom to top) with group `G = { id: 'g', layers: ['b', 'c'] }`. The panel shows `e d [G: c b] a`.
  - Assert each result's layer order, as `order(p)` from `actions.test.ts`, and its groups. Every case also asserts `parseProject(serializeProject(r))` deep-equals `r`.

| test | call | order | groups |
|---|---|---|---|
| `a loose layer onto a loose layer` | `({layer:'a'}, {layer:'e'}, 'above')` | `b c d e a` | G = b, c |
| `onto a member joins its group` | `({layer:'e'}, {layer:'b'}, 'below')` | `a e b c d` | G = b, c, e |
| `onto a group row, above: outside the group` | `({layer:'a'}, {group:'g'}, 'above')` | `b c a d e` | G = b, c |
| `onto a group row, below: into the group, at its top` | `({layer:'e'}, {group:'g'}, 'below')` | `a b c e d` | G = b, c, e |
| `a member dragged out leaves its group` | `({layer:'b'}, {layer:'e'}, 'above')` | `a c d e b` | G = c |
| `moving the last layer out removes the group` | add `H = {d}`; `({layer:'d'}, {layer:'a'}, 'below')` | `d a b c e` | G only |
| `a member moved inside its own group stays in it` | `({layer:'b'}, {layer:'c'}, 'above')` | `a c b d e` | G = b, c |
| `a group row moves its whole block` | `({group:'g'}, {layer:'e'}, 'above')` | `a d e b c` | G = b, c |
| `a group onto another group's member lands beside that group` | add `K = {d, e}`; `({group:'g'}, {layer:'e'}, 'above')` | `a d e b c` | G and K whole |
| `no-ops return the same project` | `({layer:'d'}, {layer:'d'}, 'above')` and `({group:'g'}, {layer:'c'}, 'below')` | `toBe(p)` | — |

- [ ] **Step 2: Run** `npm test -- src/editor/groups.test.ts`. Expected: FAIL (`moveRow` not defined).
- [ ] **Step 3: Implement `moveRow`.** Remove the source's layers, work out the insert index from the target in what remains, insert, then fix `groups`: drop the source from its old group, add it to the new one, and prune empty groups.
- [ ] **Step 4: Run** it again, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): move a layer or group row above or below another`.

### Task 2: Drag rows in the layers panel

**Files:**
- Modify: `src/editor/layers-panel.ts`, `src/editor/editor.css`, `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: `moveRow`, `Row` (Task 1); `PanelEvents.commit`.

**Behaviour, from Promovolve's `wireRowDrag`:**
- **Draggable rows.** Every layer row and group row is `draggable="true"`. A drag that starts on a row's button, or on its name while it is being renamed, is cancelled: record the `pointerdown` target, and call `preventDefault` in `dragstart` when it was inside `button` or `input:not([readonly])`.
- **Drag state.** The source `Row` is kept in a module-level variable from `dragstart` and cleared on `dragend`, so an aborted drag (Escape, dropped outside) leaves nothing behind. `dataTransfer.setData('text/plain', …)` is set, because Firefox won't start a drag without it, and `effectAllowed = 'move'`.
- **Placement.** `dragover` on a row accepts only while a row drag is in flight, so a file drag over the panel is not accepted. It sets the row's class `drop-above` or `drop-below` from the pointer's half of the row (`getBoundingClientRect()`), and clears the previous row's class.
- **The drop** commits `moveRow(p, source, target, place)` when the result is not `p`, and clears the indicator.
- **CSS:** `drop-above` is `box-shadow: inset 0 2px 0 0 var(--accent)`, and `drop-below` is the same at the bottom (`inset 0 -2px …`). `--accent` is defined in `editor.css`.

- [ ] **Step 1: Write the failing tests.** Dispatch `Event`s with `dataTransfer` and `clientY` assigned, and stub each row's `getBoundingClientRect` to `{ top: 0, height: 20 }`.
  - `dragging a row onto another's lower half moves it below`. Expect a commit whose result equals `moveRow(p, {layer}, {layer}, 'below')`.
  - `a group row drags its whole group`.
  - `the indicator follows the pointer and clears on drop and on dragend`.
  - `a drag that starts on a row's button does not start`. `dragstart`'s default is prevented and nothing is committed.
  - `a file dragged over the panel is not taken as a row`. `dragover` with `types: ['Files']` is not prevented.
  - `dropping a row on itself commits nothing`.
- [ ] **Step 2: Run** `npm test -- src/editor/panels.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in `layers-panel.ts` and `editor.css`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): reorder the layers panel by dragging rows`.

### Task 3: Drop target and page guard

**Files:**
- Create: `src/editor/drop.ts`, `src/editor/drop.test.ts` (`// @vitest-environment happy-dom`)
- Modify: `src/editor/canvas.ts` (the returned handle), `src/editor/editor.css`

**Interfaces:**
- Produces:

```ts
/** Takes file drops on `target`; elsewhere on `doc` a file drop is only stopped from opening in the tab. Returns the cleanup. */
export function mountDrop(target: HTMLElement, onFiles: (files: File[], at: { clientX: number; clientY: number }) => void, doc: Document = document): () => void;
```

  The canvas handle also gains `toFrame(clientX: number, clientY: number): { x: number; y: number }`: frame coordinates, using the frame's bounding rect and the current `scale`.

**Behaviour, from Promovolve's `mountImageDrop`:**
- **Only file drags.** A drag counts only when `dataTransfer.types` includes `'Files'`.
- **On the target.**
  - `dragenter` raises a depth counter and sets `target.dataset.dropping = ''`.
  - `dragleave` lowers it and removes the attribute at 0. The counter is needed because enter and leave fire for every child the pointer crosses.
  - `dragover` calls `preventDefault`, which the browser requires before it will fire `drop`, and sets `dropEffect = 'copy'`.
  - `drop` calls `preventDefault`, resets the counter, removes the attribute, and calls `onFiles([...files], { clientX, clientY })`.
- **On the document,** for file drags only: `dragover` and `drop` call `preventDefault` (with `dropEffect = 'none'` on dragover), so a file dropped off the target is neither opened by the browser nor handled.
- **CSS:** `.canvas[data-dropping]::after` is a full-size outline with the label `Drop an image, a video or a .cuelay file`: a 2 px dashed accent border, a dark translucent background, `pointer-events: none`, and positioned absolutely over `.canvas`.

- [ ] **Step 1: Write the failing tests** in `drop.test.ts`:
  - `a file drop on the target hands over the files and where they landed`.
  - `the outline stays while the pointer crosses children`. Two `dragenter`, one `dragleave`: the attribute is still set. A second `dragleave` removes it.
  - `a drag without files is ignored`. With `types: ['text/plain']`: no attribute, `dragover` not prevented, `onFiles` not called.
  - `a file dropped anywhere else on the page is not opened by the browser`. `drop` on `doc.body` with files is `defaultPrevented`, and `onFiles` is not called.
  - `cleanup removes every listener`.

  And in `canvas.test.ts`: `toFrame maps a client point to frame coordinates`. With the frame's rect stubbed at left 100, top 50 and scale 2, `toFrame(300, 250)` gives `{ x: 100, y: 100 }`.
- [ ] **Step 2: Run** those tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): a drop target for files, and no file opens in the tab by accident`.

### Task 4: What a dropped file does

**Files:**
- Modify: `src/editor/app.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `mountDrop` (Task 3); the canvas's `toFrame` (Task 3).
- Produces, inside `app.ts`: the picker flows split into a file-taking function and a picking wrapper.
  - `openFile(file: File)`, with `open()` calling `pickFile` and then it.
  - `imageFrom(file: File)`, which is `pickImage` minus the picking.
  - `referenceFromFile(file: File)`, with `referenceFile()` calling `pickFile` and then it.

  Behaviour through the buttons is unchanged; the existing tests prove it.

**Routing:** `mountDrop` on the canvas host. `onFiles` takes the **first** file only, and it is decided by name and type:
- **A `.cuelay` file**, by name: `openFile`.
- **An image**, a type in `IMAGE_EXT`: `imageFrom`, then a layer at the drop point. The layer is sized as Add image sizes it, centred on `toFrame(at)` and clamped inside the frame, with `addAsset` + `addLayer` + `setBox` in **one** commit. It is selected, and any notice from `cleanSvg` goes to the banner.
- **A video**, type starting `video/`: `referenceFromFile`.
- **Anything else:** the banner reads `<name>: drop an image (PNG, JPEG, WebP or SVG), a video or a .cuelay file.`
- **More than one file:** the first is used, and the banner adds ` Only the first of the dropped files was used.`
- **Refusals:**
  - While the preview runs: `Stop the preview to drop a file.`
  - An image while the frame is not Design: `Switch the frame to Design to drop an image.`
  - While the untrusted-file review is shown: nothing happens (the page behind it is inert).
- Errors go through `run(...)` to the banner, as the buttons' do.
- `ponytail:` one file per drop. Several images at once can come when designers ask; each would need a place.

- [ ] **Step 1: Write the failing tests**, dispatching a `drop` on `.canvas` with a `dataTransfer` of `types: ['Files']` and `files`:
  - `a dropped image becomes a layer where it lands, one undo step`. The drop is at frame point 400, 200, through the `imageSize` stub (200 × 100). Expect a layer with box `x 300, y 150, width 200, height 100`, selected, the asset stored, and one `store.undo()` back to no layer.
  - `a dropped image near the edge stays inside the frame`.
  - `a dropped video becomes the reference`, through the `probeVideo` stub.
  - `a dropped .cuelay saved by this browser opens; one from elsewhere is reviewed`.
  - `a dropped file is checked like a picked one`. Expect each banner to equal the button's:
    - a GIF's bytes named `logo.png` with type `image/png`;
    - a `.cuelay` holding `{`;
    - a PDF.
  - `only the first file is used, and the banner says so`.
  - `nothing is dropped while the preview runs, or an image outside Design`.
  - `the buttons still work`. The existing Open, Add image and Reference video tests pass unchanged.
- [ ] **Step 2: Run** `npm test -- src/editor/app.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the split and the routing.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass, clean.
- [ ] **Step 5: Commit** `feat(editor): drop an image, a video or a project file on the canvas`.

### Task 5: Chrome end to end

**Files:**
- Modify: `docs/editor-e2e.md` (add a section "8")

Run on the dev server, in a fresh tab. Start no step that would raise the discard `confirm`.

**Drops from the computer can't be made by the extension.** Stand in for them: in the page, build a `DataTransfer` with a `File` (a small PNG made with a canvas `toBlob`, or the bytes of a project saved earlier in this run), then dispatch real `dragenter`, `dragover` and `drop` events at canvas coordinates. Mark these steps ⚠️ (stood in). If the extension's `left_click_drag` doesn't start an HTML5 drag on a layer row, stand in the same way with `dragstart`, `dragover`, `drop` and `dragend`, and mark it ⚠️.

- [ ] **Step 1: The outline.** A file drag entering the canvas shows the dashed outline and label (screenshot), and leaving the canvas removes it.
- [ ] **Step 2: Drop an image** at a point on the canvas. A layer appears centred there and selected, and one Cmd+Z removes it.
- [ ] **Step 3: Drop a file on the layers panel and on the timeline.** The tab stays on the editor (its URL is unchanged) and the project is unchanged.
- [ ] **Step 4: Drop a project file.** Save, then drop that saved text as a `.cuelay`: it opens without the review. Drop a changed copy: the review appears; Cancel.
- [ ] **Step 5: Drag rows.** With a group `{Text, Box}` and a loose `Image`:
  - drag `Image` onto the lower half of the group row: it joins the group at its top;
  - drag it out onto empty space above the group: it leaves;
  - drag the group row below `Image`: the whole group moves.

  The indicator line shows on the row under the pointer.
- [ ] **Step 6: Record and commit.** Record each step ✅ or ⚠️ with what was seen in `docs/editor-e2e.md` §8. Commit `docs(editor): file drop and row drag end to end`.

## Calls made without the owner

- **No "use as" chooser.** Promovolve asks "Background texture or Image element". Cuelay has no background texture, and the file type decides: image → layer, video → reference, `.cuelay` → open.
- **One file per drop.** Several are refused past the first, with a note.
- **The whole page refuses stray file drops.** Without that, a file dropped beside the canvas replaces the editor in the tab.
- **Row drag moves the dragged row, not the whole selection.** A group moves by its group row.
- **No drop while previewing.** An image needs the Design frame, because the drop point is in design coordinates.

## Not in this plan

- Dropping several images at once; dropping fonts; dragging layers out of the editor.
- Brand-lift destination (§8): deferred by the owner.
