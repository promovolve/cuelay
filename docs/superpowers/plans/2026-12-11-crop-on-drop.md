# Crop on Drop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A dropped (or, standalone, picked) PNG/JPEG/WebP shows on the canvas with a crop box before anything is stored; Done stores only the cut pixels, Use whole stores the file, Cancel stores nothing.

**Architecture:** A new `src/editor/crop.ts` holds the crop maths (pure), the pixel cut (browser canvas) and the crop box UI (`mountCrop`, its own element in the canvas frame, not a layer, not in the store). The canvas exposes `cropImage`, which mounts it at the frame's scale and blocks other gestures while it is open. `app.ts` puts one function, `cropped`, in front of every path that has a `File`: the drop (with or without `takeFile`) and standalone Add image / Replace.

**Tech Stack:** TypeScript, lit-html, Vitest (happy-dom), `createImageBitmap` + `OffscreenCanvas` for the cut.

**Spec:** `docs/superpowers/specs/2026-12-11-crop-on-drop-design.md`

## Global Constraints

- Nothing is uploaded (`takeFile`) or put in `assets` before Done or Use whole. Cancel leaves `store.version` and the host untouched.
- SVGs skip the crop. Images from `chooseFile` (Endcapt's library) are not cropped.
- No re-cropping: a placed image layer behaves exactly as today.
- The cut keeps the type where the browser writes it (`image/jpeg`, `image/png`, `image/webp`); the cut `File`'s name and type follow the blob's actual type (a browser that can't write WebP gives PNG, and the name ends `.png`).
- Editor words go through `w()`. Buttons: `Done`, `Use whole`, `Cancel`. Banner for a drop during a crop: `Finish the crop first.`
- Run for every task: `npx vitest run` and `npx tsc --noEmit`.
- Work on a branch from `main` (`crop-on-drop`), not on whatever branch is checked out.

## Review Focus

1. A file that can't be stored (a PDF, a GIF named .png) dropped or picked: refused with today's message, no crop box ever shows. → Task 4 test.
2. A second file dropped while a crop is open: refused with `Finish the crop first.`, the open crop unchanged. → Task 4 test.
3. Switching View to another frame size, or starting the preview, while cropping: the crop is cancelled, nothing stored. → Task 3 test.
4. A crop edge dragged past the image, or shrunk below `MIN_SIZE`: it stops at the image edge / at `MIN_SIZE`. → Task 1 test.
5. A small image shown scaled up: a crop that rounds to under one pixel still cuts at least 1×1, never outside the image. → Task 1 test.

---

### Task 1: Crop maths and the cut

**Files:**
- Create: `src/editor/crop.ts`
- Test: `src/editor/crop.test.ts`

**Interfaces:**
- Produces (from `crop.ts`):
  - `type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move'`
  - `resizeCrop(start: Rect, handle: CropHandle, dx: number, dy: number, bounds: Rect): Rect` — all in frame units; `bounds` is the image as shown. `move` keeps the size and stays inside `bounds`; an edge handle moves that edge, clamped to `bounds`, the box never under `MIN_SIZE` (from `./actions`) on either side.
  - `toPixels(crop: Rect, shown: Rect, natural: { width: number; height: number }): Rect` — integer pixel rect in the image, inside it, at least 1×1.
  - `cutImage(file: File, px: Rect): Promise<File>` — browser only.
  - `Rect` is `./snap`'s.

- [ ] **Step 1: Write the failing tests** in `crop.test.ts`, `describe('resizeCrop')` with `bounds = { x: 100, y: 50, width: 200, height: 100 }`:
  - `'move' keeps the size and stays inside` — `resizeCrop({ x: 120, y: 60, width: 50, height: 40 }, 'move', 500, -500, bounds)` → `{ x: 250, y: 50, width: 50, height: 40 }`.
  - `'se' grows to the image edge, no further` — from `{ x: 120, y: 60, width: 50, height: 40 }`, `'se', 1000, 1000` → `{ x: 120, y: 60, width: 180, height: 90 }`.
  - `'nw' moves the top-left corner, clamped` — same start, `'nw', -1000, -1000` → `{ x: 100, y: 50, width: 70, height: 50 }`.
  - `never under MIN_SIZE` — same start, `'e', -1000, 0` → `width: 8`, `x: 120`; `'n', 0, 1000` → `height: 8`, `y: 92` (bottom edge stays at 100).
  `describe('toPixels')`:
  - `scales from shown to the image` — `toPixels({ x: 150, y: 75, width: 100, height: 50 }, bounds, { width: 400, height: 200 })` → `{ x: 100, y: 50, width: 200, height: 100 }`.
  - `rounds, stays inside, at least 1×1` — `toPixels({ x: 299.9, y: 149.9, width: 0.05, height: 0.05 }, bounds, { width: 20, height: 10 })` → `{ x: 19, y: 9, width: 1, height: 1 }`.
- [ ] **Step 2: Run** `npx vitest run src/editor/crop.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `resizeCrop` and `toPixels`. Then `cutImage`: `createImageBitmap(file, px.x, px.y, px.width, px.height)` → `OffscreenCanvas(px.width, px.height)` → `drawImage` → `bitmap.close()` → `convertToBlob({ type: file.type, quality: 0.92 })`; return `new File([blob], <file's base name>.<png|jpg|webp from blob.type>, { type: blob.type })`. No unit test for `cutImage` (happy-dom has no canvas); it is checked in Chrome in Task 4.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): crop maths and the pixel cut`

### Task 2: The crop box

**Files:**
- Modify: `src/editor/crop.ts`
- Modify: `src/editor/editor.css` (beside `.cuelay-text-edit`, ~line 210)
- Test: `src/editor/crop.test.ts`

**Interfaces:**
- Consumes: `resizeCrop`, `CropHandle` (Task 1).
- Produces: `mountCrop(parent: HTMLElement, o: { url: string; shown: Rect; scale: () => number }): Promise<Rect | 'whole' | null>` — draws into `parent` (the canvas frame, in frame units) one `.cuelay-crop` element: the image at `shown`, dimmed outside the box (`.cuelay-crop-box`, `data-handle` on 8 `<i>` handles, the box itself is `move`), and three buttons `data-action="crop-done" | "crop-whole" | "crop-cancel"`. Resolves `Rect` (the box, frame units) on Done or Enter, `'whole'` on Use whole, `null` on Cancel or Esc; removes its element and its `document` key listener when it resolves. Its `pointerdown` does `stopPropagation()` so the canvas never sees it. Pointer deltas are divided by `scale()`.

- [ ] **Step 1: Write the failing tests**, `describe('mountCrop')`, `shown = { x: 100, y: 50, width: 200, height: 100 }`, `scale: () => 1`, pointer events as `canvas.test.ts:39` sends them:
  - `the box starts as the whole image` — `.cuelay-crop-box` style left/top/width/height `100px/50px/200px/100px`; `.cuelay-crop img` src is `url`.
  - `Done resolves the box` — drag `[data-handle="se"]` by (−100, −50), click `crop-done` → resolves `{ x: 100, y: 50, width: 100, height: 50 }`; `.cuelay-crop` gone.
  - `drag at 2× zoom moves half as far` — `scale: () => 2`: drag `se` by (−200, −100), then the box (`move`) by (40, 20) → Done resolves `{ x: 120, y: 60, width: 100, height: 50 }`.
  - `Use whole resolves 'whole'; Cancel and Esc resolve null; Enter resolves the box` — one test each.
  - `a press inside does not reach the parent` — a `pointerdown` listener on `parent` is not called when the box is pressed.
- [ ] **Step 2: Run** `npx vitest run src/editor/crop.test.ts` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `mountCrop` with lit-html `render` into its own element; handles styled like the selection outline's (`.cuelay-outline i[data-handle]`); the dimming as four `.cuelay-crop-shade` rects or an outline shadow on the box (builder's choice); buttons under the image, in screen size (counter-scaled like `.cuelay-when`).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): the crop box`

### Task 3: The canvas hosts a crop

**Files:**
- Modify: `src/editor/canvas.ts` (`mountCanvas` return type ~line 148; `onDown`, `onDouble`, `onWheel` guards; `update`; the returned object ~line 583)
- Test: `src/editor/canvas.test.ts`

**Interfaces:**
- Consumes: `mountCrop` (Task 2).
- Produces: canvas API `cropImage(url: string, shown: Rect): Promise<Rect | 'whole' | null>` — mounts into `frame` with `scale: () => scale`; while open, `onDown`, `onDouble` and `onWheel` return at once (`cropping` flag); `update()` resolves it `null` when `!editing()` (another frame size or the preview). `cropping(): boolean` on the API too, for the app's drop check.

- [ ] **Step 1: Write the failing tests:**
  - `a crop blocks the canvas's own gestures` — with a layer present, `cropImage(...)` open, a `pointerdown` on the layer's spot does not select it.
  - `leaving Design cancels the crop` — open a crop, `setUi({ frame: 'small' })` and `update()` → resolves `null`, `.cuelay-crop` gone, `cropping()` false. Same for `setUi({ preview: true })`. (Review Focus 3)
- [ ] **Step 2: Run** `npx vitest run src/editor/canvas.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces. Keep the resolver in the closure so `update` can end it.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(editor): the canvas hosts a crop and holds still meanwhile`

### Task 4: Every file goes through the crop

**Files:**
- Modify: `src/editor/app.ts` (`AppDeps` ~line 57; `imageFrom` ~563; `addImage` ~596; `placeImage` ~607; `dropFiles` ~629; `replaceImage` ~658)
- Test: `src/editor/app.test.ts` (`describe('dropped files')` ~line 579; `importing an image` ~line 342; the `chooseFile`/`takeFile` tests ~line 1975–2080)

**Interfaces:**
- Consumes: `cutImage`, `toPixels` (Task 1); canvas `cropImage`, `cropping` (Task 3).
- Produces:
  - `AppDeps.cutImage?: (file: File, px: Rect) => Promise<File>` — defaults to `crop.ts`'s `cutImage`; tests inject one.
  - `placedBox(frame: { width: number; height: number }, size: { width: number; height: number }, at?: { x: number; y: number }): Rect` — pulled out of `placeImage` (natural size shrunk to fit, centred on `at` or the frame, kept inside); `placeImage` uses it.
  - `cropped(file: File, size: { width: number; height: number }, at?: { x: number; y: number }): Promise<{ file: File; box?: Rect } | null>` — SVG (or no canvas): `{ file }`. Otherwise object URL → `canvas.cropImage(url, placedBox(...))` → revoke → `null` → `null`; `'whole'` → `{ file }`; a `Rect` → `{ file: await cutImage(file, toPixels(rect, shown, size)), box: rect }`.
  - `placeImage` takes an optional `box: Rect`: given, the layer gets exactly that box (the kept part stays where it was seen); otherwise as today. Replace ignores `box` (the layer keeps its own).
  - Order per path: **standalone** (`imageFrom` and Add / Replace / drop without `takeFile`): `imageFrom(file)` first (it refuses bad files and reads the size), then `cropped`; if a cut file came back, `imageFrom(cut)` again. **With `takeFile`:** `imageSize(file)` first (refuses what the browser can't show), then `cropped`, then `takeFile(result, 'image')`. A `null` from `cropped` ends the action with no change and no banner.
  - `dropFiles` refuses with `w('Finish the crop first.')` when `canvas?.cropping()`.

- [ ] **Step 1: Update the existing tests that add a raster image** so they finish the crop: add a helper beside `drop` in `app.test.ts`, `const whole = () => vi.waitFor(() => $('[data-action="crop-whole"]')).then(b => (b as HTMLElement).click());`, and call it after each `drop([png()…])` / `click('add-image')` / `click('replace-image')` with a standalone picker or `takeFile` (the cases at ~lines 593, 607–611, 625, 676, 691, 2054, 2069 in today's file; SVG cases need none). Run `npx vitest run src/editor/app.test.ts` — Expected: they FAIL now (no `crop-whole` yet), which proves they reach the crop.
- [ ] **Step 2: Write the failing new tests**, in `describe('dropped files')` (frame 1280×720 at 1:1, `imageSize` 200×100, `cutImage: vi.fn(async () => new File([PNG], 'logo.png', { type: 'image/png' }))`):
  - `the crop shows where the image lands, before anything is stored` — `drop([png()], 400, 200)` → `.cuelay-crop-box` at `left:300px;top:150px;width:200px;height:100px`; `app.store.version` 0; `assets` `{}`.
  - `Done stores only the cut` — drag `se` by (−100, −50), click `crop-done` → `cutImage` called with `(file, { x: 0, y: 0, width: 100, height: 50 })`; one layer whose asset bytes are the cut file's, with box `{ x: 300, y: 150, width: 100, height: 50 }` (the crop as seen).
  - `Cancel stores nothing` — `crop-cancel` → no layer, `version` 0, `assets` `{}`, no banner.
  - `with takeFile: Cancel never calls the host; Done hands it the cut file` — `takeFile` not called before Done; after Done, called with the `cutImage` result.
  - `an SVG is placed with no crop` — drop an SVG: a layer appears, `.cuelay-crop` never shown.
  - `a file that can't be stored is refused before any crop` — the GIF-named-.png case (~line 653) and a PDF: banner as today, `.cuelay-crop` never shown. (Review Focus 1)
  - `a drop during a crop is refused` — drop `png()`, then `png('b.png')` → banner `Finish the crop first.`; the first crop still open. (Review Focus 2)
  - `standalone Replace crops before the src changes` — layer `image-1`, Replace with `pickFile` → crop shown centred; Cancel leaves `src` unchanged.
- [ ] **Step 3: Run** `npx vitest run src/editor/app.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement** as in Interfaces.
- [ ] **Step 5: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS, clean; the test count is today's plus the new ones.
- [ ] **Step 6: Check in Chrome** (`npm run dev`, https): drop a JPEG photo, crop, Done; Export and open the zip: the asset's pixel size is the crop's and it has no EXIF (`sips -g all` or `exiftool`). Drop a PNG with transparency: it stays transparent. Cancel a crop: nothing in Save's file. With Endcapt (`dev/demo.sh`): drop, crop, Done → the library has only the cut image.
- [ ] **Step 7: Commit** `feat(editor): a dropped or picked image is cropped before it is stored`
