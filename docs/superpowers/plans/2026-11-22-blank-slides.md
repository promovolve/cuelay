# Blank slides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A slide is a blank page with a background colour and an optional background picture; Add slide adds a blank one.

**Architecture:** `Slide.src` becomes optional and `Slide.color` is added (project data only). The encoder fills each slide with its colour and draws its picture if any. The editor's slides panel gets a colour input and a picture pick/remove per row; the canvas shows the colour under the picture.

**Tech Stack:** TypeScript, lit-html, vitest. Checks: `npm test`, `npm run typecheck`, `npm run build`.

**Spec:** `docs/superpowers/specs/2026-11-22-blank-slides-design.md`

## Global Constraints

- `Slide = { src?: string; color?: string; seconds: number }`; `color` is `#rrggbb`; absent = black `#000000`; new slides get `color: '#ffffff'` and 8 seconds.
- `slidesKey` of a slide without `color` is the same text as before this change.
- Background pictures stay PNG, JPEG or WebP (`'Use a PNG, JPEG or WebP picture for a slide.'` for an SVG).
- No change to `src/creative`, the player, or Endcapt. Never stage `README.md`.
- Copy spells "Colour" (as the properties panel does).

## Review Focus

1. A slide show saved before this change opens with its video still current (no re-render): Task 1 key test.
2. A show mixing blank and picture slides: each slide filled with its own colour, only pictures loaded: Task 1 encoder test.
3. Changing a slide's colour or picture makes Save render the video again: Task 2 test.
4. Removing a picture from an old slide (no `color`) leaves a black slide, not a broken image: Task 2 canvas test.
5. A blank slide's row and canvas show no `<img>` (no broken-image icon): Task 2 tests.

---

### Task 1: Slides may be blank: the project, the slide edits and the video

**Files:**
- Modify: `src/project/project.ts` (`Slide`, `slides()` parser)
- Modify: `src/editor/slides.ts` (`slidesKey`, `addSlide`, new `setSlideColor`, `setSlidePicture`, `slideColor`)
- Modify: `src/editor/encode.ts` (fill colour, picture only when `src`)
- Test: `src/project/project.test.ts`, `src/editor/slides.test.ts`, `src/editor/encode.test.ts`

**Interfaces:**
- Produces (in `src/editor/slides.ts`):
  - `export const NEW_SLIDE_COLOR = '#ffffff'`
  - `export const slideColor = (s: Slide): string` → `s.color ?? '#000000'`
  - `addSlide(p: Project, src?: string): Project | { error: string }` — without `src`, adds `{ color: NEW_SLIDE_COLOR, seconds: 8 }`; with `src`, `{ src, color: NEW_SLIDE_COLOR, seconds: 8 }`
  - `setSlideColor(p: Project, i: number, color: string): Project`
  - `setSlidePicture(p: Project, i: number, src: string | null): Project` — `null` removes `src`
  - Both setters change only that item (no relayout; `rendered` untouched, so the key makes it stale).

- [ ] **Step 1: Failing tests**

`project.test.ts`, in `slides survive save and open…` add:
```ts
const blank = { ...slides, items: [{ color: '#ffffff', seconds: 8 }, { src: 'https://x.example/a.png', color: '#123abc', seconds: 3 }] };
expect(parseProject(serializeProject({ ...project(), slides: blank })).slides).toEqual(blank);
expect(bad(s => { s.items[0].color = 'red'; })).toThrow('slides.items[0].color');
expect(bad(s => { s.items[0].color = '#fff'; })).toThrow('slides.items[0].color');
```

`slides.test.ts`, new test `'blank slides, their colour and picture'`:
```ts
const p = addSlide(emptyProject()) as Project;
expect(p.slides!.items).toEqual([{ color: '#ffffff', seconds: 8 }]);
const q = setSlidePicture(setSlideColor(p, 0, '#ff0000'), 0, a);
expect(q.slides!.items).toEqual([{ src: a, color: '#ff0000', seconds: 8 }]);
expect(setSlidePicture(q, 0, null).slides!.items).toEqual([{ color: '#ff0000', seconds: 8 }]);
expect(slidesKey(q.slides!)).not.toBe(slidesKey(p.slides!));
expect(slideColor({ seconds: 1 })).toBe('#000000');
// a slide show saved before colours: the same key as then, so its video stays current
const old = { frame: { width: 1920, height: 1080 }, items: [{ src: a, seconds: 8 }] };
expect(slidesKey(old)).toBe(JSON.stringify({ frame: { width: 1920, height: 1080 }, items: [{ src: a, seconds: 8 }] }));
```
Update `addSlide, the limit…`: `addSlide(emptyProject(), a)` now gives `[{ src: a, color: '#ffffff', seconds: 8 }]`.

`encode.test.ts`, new test `'each slide is filled with its colour; only pictures are loaded'`: make `Canvas.getContext()` record `fills` (the `fillStyle` at each `fillRect`) and count `drawImage`; with
`items: [{ color: '#ff0000', seconds: 1 }, { src: 'a.png', seconds: 1 }]` and `load = vi.fn(...)`, after `await expect(encodeSlides(...)).rejects.toThrow('the encoder broke')`:
```ts
expect(fills).toEqual(['#ff0000', '#000000']);
expect(load).toHaveBeenCalledTimes(1); expect(load).toHaveBeenCalledWith('a.png');
expect(draws).toBe(1);
```

- [ ] **Step 2: Run** `npx vitest run src/project/project.test.ts src/editor/slides.test.ts src/editor/encode.test.ts` — expect the new assertions to FAIL.

- [ ] **Step 3: Implement**
  - `project.ts`: `Slide = { src?: string; color?: string; seconds: number }`; the parser keeps `src` only when present (still http(s)), and `color` only when present, failing `${at}.color` with `'must be a colour like #ffffff'` unless `/^#[0-9a-f]{6}$/i`. Update the `Slide` doc comment ("pictures" → "pages: a colour and an optional picture").
  - `slides.ts`: `slidesKey` maps each item to `{ src: i.src, color: i.color, seconds: i.seconds }` (undefined fields vanish in JSON, so old keys match).
  - `encode.ts`: `ctx.fillStyle = slideColor(item)`, `fillRect`, then load and draw `cover` only if `item.src`. Update the header comment.

- [ ] **Step 4: Run** the three files, then `npm test` and `npm run typecheck` — PASS. `app.test.ts`'s `make a slide show` expects `{ src, seconds }` items: update that expectation to include `color: '#ffffff'` (the only app-test change in this task).

- [ ] **Step 5: Commit**
```bash
git add src/project/project.ts src/project/project.test.ts src/editor/slides.ts src/editor/slides.test.ts src/editor/encode.ts src/editor/encode.test.ts src/editor/app.test.ts
git commit -m "feat(slides): a slide is a colour with an optional picture"
```

### Task 2: The editor: Add slide is blank; colour and picture per slide; the canvas shows the colour

**Files:**
- Modify: `src/editor/app.ts` (`addSlideImage` → `addBlankSlide` + `pickSlidePicture(i)`, `slidesPanel`)
- Modify: `src/editor/canvas.ts:312-321` (the slide backdrop)
- Modify: `src/editor/editor.css:123,257-259`
- Test: `src/editor/app.test.ts` (the slide-show `describe`)

**Interfaces:**
- Consumes: `addSlide`, `setSlideColor`, `setSlidePicture`, `slideColor`, `NEW_SLIDE_COLOR` from Task 1.

**Decisions:**
- `data-action="add-slide"` commits `addSlide(p)` at once (no chooser; works without `chooseFile` being called).
- Each row, after the seconds input: `<input type="color" data-field="slide-color" aria-label="Colour of slide N">` (commit on `change`, value `slideColor(it)`), then either `<button data-action="slide-picture" aria-label="Background picture for slide N">Picture…</button>` (no `src`) or `<button data-action="slide-no-picture" aria-label="Remove the picture from slide N">No picture</button>` (with `src`). `slide-picture` uses the existing chooser path and SVG refusal message.
- Thumbnail button: `style="background:<slideColor>"`; an `<img>` inside only when `src`. CSS: give `.slides-list .thumb` a fixed `height: 40px; border-radius: 3px`.
- Canvas: `.cuelay-slide` becomes a `div` (absolute, inset 0, `pointer-events: none`) with `backgroundColor = slideColor(item)` and an `<img>` child (width/height 100%, `object-fit: cover`) only when the slide has `src`. It is present whenever the slide show has items on the design frame (the video is hidden then, as now).

- [ ] **Step 1: Failing tests** (in the slide-show `describe`)
  - Change `twoSlides()` to add two slides and then click `[data-slide="i"] [data-action="slide-picture"]` for i = 0, 1, so the tests that expect `pics` still hold. `make a slide show` clicks `add-slide` directly: give it the same two `slide-picture` clicks so its `pics` expectations hold.
  - New `'Add slide adds a blank white slide'`: after `start()`, `click('add-slide')` → `slides().items` equals `[{ color: '#ffffff', seconds: 8 }]` without awaiting a chooser; `[data-slide="0"] img` is null; `.canvas .cuelay-slide` has `style.backgroundColor` `rgb(255, 255, 255)` and no `img`.
  - New `'a slide\'s colour and picture'`: on a blank slide, set `[data-field="slide-color"]` to `#ff0000` and dispatch `change` → item color `#ff0000`; click `slide-picture` → item has `src: pics[0]` and the canvas `.cuelay-slide img` src is `pics[0]`; click `slide-no-picture` → no `src`, no canvas `img`, background still red.
  - New `'a changed colour makes the video again'`: `twoSlides()`, save (encodeSlides called once), change slide 0's colour, save again → `encodeSlides` called twice.
  - New `'an old slide without a colour shows black'`: open a project whose slides are `[{ src: pics[0], seconds: 8 }]` (via the store/commit the suite already uses), click `slide-no-picture` → `.canvas .cuelay-slide` `style.backgroundColor` is `rgb(0, 0, 0)`.
  - Move `'an SVG is refused as a slide'` to `slide-picture` (add a blank slide first; expect the same alert and the item still without `src`).
  - Update `'the canvas shows the slide at the playhead…'` to read `.canvas .cuelay-slide img`.

- [ ] **Step 2: Run** `npx vitest run src/editor/app.test.ts -t "slide"` — the new ones FAIL.

- [ ] **Step 3: Implement** per Decisions.

- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run build` — all PASS. Then `cd ~/endcapt/design && npm run build` (Endcapt's editor host builds from this checkout) — PASS.

- [ ] **Step 5: Commit**
```bash
git add src/editor/app.ts src/editor/app.test.ts src/editor/canvas.ts src/editor/editor.css
git commit -m "feat(editor): Add slide adds a blank page; each slide has a colour and an optional picture"
```
