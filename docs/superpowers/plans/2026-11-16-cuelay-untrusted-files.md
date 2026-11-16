# Untrusted Project Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `.cuelay` file that this browser did not save opens only after the designer has seen what it would put in front of publishers and viewers, and no project file can put anything except images and fonts on the agency's CDN.

**Architecture:**
- `src/project/assets.ts` owns the asset rules, used at the two places assets enter: Open and image import.
  - Byte signatures are checked against each asset's extension.
  - A cleaner strips scripts, event handlers and external references from SVGs.
- `src/project/trust.ts` turns a project into a report: scripts, hosts, click destinations.
- The editor shows that report in an in-page review before replacing the current project. It skips the review for a file whose exact text this browser saved, found by sha-256 in `localStorage`.

**Tech Stack:** TypeScript, lit-html, vitest (jsdom / happy-dom), `DOMParser` / `XMLSerializer`, `crypto.subtle`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md`. See §6.4, the last bullet, "Project files from elsewhere are untrusted" (owner, 2026-11-16). §3 is the source of the anti-goals "Breaking the agency's own measurement" and "A creative that silently breaks". This plan must not remove the agency's scripts or pixels; it only shows them.

## Global Constraints

- **Static only.** "Everything Cuelay produces must be servable as static files from any CDN the user chooses." No server and no network call is added, so the review is computed in the browser.
- **The runtime does not change.** Nothing in `src/runtime/` is touched, and it stays ≤ 12288 B gzip (`src/export/runtime-size.test.ts`).
- **Text is shown as text.** Every string from the file (vendor, URL, host, asset name, removed part) is bound as lit text, never as HTML.
- **Never trigger a browser dialog.** The review is DOM in the page, not `alert`, `confirm` or `<dialog>.showModal()`. The existing discard `confirm` stays as it is. Chrome runs start from a saved state so it never fires.
- **How files may be changed:**
  - Source and test files change only through the Edit/Write tools: no `sed -i`, no python or perl, no shell heredocs.
  - Don't delete `dist/` or `.superpowers/sdd/*`. Don't run `npm run build` in Task 6 (it empties `dist/`), and use the dev server.
- **Commands.** Run tests as `npm test -- <path>`, the dev server as `./node_modules/.bin/vite`, and never `npx`: the supply-chain guard judges an unversioned `npx` package by npm's latest.
- **Agency measurement stays as it is.** Scripts and pixels are listed, never dropped or rewritten.

## Review Focus

1. **A file this browser saved, then edited by hand** (for example one tracking URL changed in a text editor) is a different text. It must be reviewed, not opened silently. Pinned in Task 5 (`a saved file changed by hand is reviewed`).
2. **`localStorage` is unavailable or throws** (private window, blocked site data). Every file is then reviewed, and Open and Save still work. Pinned in Task 4 (`storage that throws knows nothing and keeps working`).
3. **A real-world SVG** whose drawing sits inside `<a href>`, with Inkscape/Illustrator metadata and a `#gradient` reference, keeps its drawing. Only the link wrapper and the unsafe parts go. Pinned in Task 2 (`an exporter's SVG keeps its drawing`).
4. **A JPEG saved under `.png`.** Import names a file by its reported type, so this exists in saved projects. It must still open, while a non-image renamed `.png` must not. Pinned in Task 1 (`a raster under another raster extension opens`).
5. **Cancel in the review** leaves the current project, its unsaved changes and its undo history exactly as they were. Pinned in Task 5 (`cancel keeps the current project and its undo`).

---

### Task 1: Asset types and signatures at the trust boundary

**Files:**
- Create: `src/project/assets.ts`, `src/project/assets.test.ts` (`// @vitest-environment jsdom`), `src/project/fixture.ts`
- Modify: `src/project/project.ts:78-83` (asset loop), `src/export/export.ts:19` (`ASSET`), plus fixtures in `src/project/project.test.ts` and any other test that puts fake bytes under an image key and then parses a project (`grep -rn "parseProject\|serializeProject" src --include='*.test.ts'`).

**Interfaces:**
- Produces:
  - `assetProblem(key: string, bytes: Uint8Array): string | undefined`, in `src/project/assets.ts`.
  - `PNG_BYTES: Uint8Array`, the 8-byte PNG signature, in `src/project/fixture.ts`, for tests.

- [ ] **Step 1: Write the failing tests** in `assets.test.ts`:

```ts
const sig = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
const PNG = sig(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), JPEG = sig(0xff, 0xd8, 0xff), WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
test.each([['assets/a.png', PNG], ['assets/a.jpg', JPEG], ['assets/a.JPEG', JPEG], ['assets/a.webp', WEBP], ['assets/a.svg', SVG], ['assets/f.woff2', new TextEncoder().encode('wOF2xxxx')]])('%s is accepted', (k, b) => expect(assetProblem(k, b)).toBeUndefined());
test('a raster under another raster extension opens', () => { expect(assetProblem('assets/a.png', JPEG)).toBeUndefined(); expect(assetProblem('assets/a.webp', PNG)).toBeUndefined(); });
test.each([
  ['assets/x.html', new TextEncoder().encode('<script>'), 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/x', PNG, 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/a.png', new TextEncoder().encode('<html>'), 'is not a PNG, JPEG or WebP image'],
  ['assets/a.svg', new TextEncoder().encode('<html><body/></html>'), 'is not an SVG image'],
  ['assets/a.svg', new TextEncoder().encode('<svg'), 'is not an SVG image'],
  ['assets/f.woff2', PNG, 'is not a WOFF2 font'],
])('%s is refused', (k, b, msg) => expect(assetProblem(k, b)).toBe(msg));
```

In `project.test.ts`: `test('an asset that is not what its name says is refused', ...)`. Given `assets: { 'assets/a.png': '<base64 of "<html>">' }`, `parseProject` throws `assets["assets/a.png"]: is not a PNG, JPEG or WebP image`.

In `export.test.ts`: `test('an image src that is not an image file name is refused')`. With `src: 'assets/x.html'` present in the assets, `exportBundle` throws `creative.layers[0].content.src: must be an http(s) URL or assets/<name>`.

- [ ] **Step 2: Run** `npm test -- src/project src/export/export.test.ts`. Expected: FAIL (`assetProblem` not defined; the HTML asset is accepted).

- [ ] **Step 3: Implement `assetProblem`.**
  - **Extension:** case-insensitive, one of `png jpg jpeg webp svg woff2`.
  - **Raster extensions:** accept bytes starting with any of the PNG signature `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, or WebP (`RIFF` at 0 and `WEBP` at 8).
  - **`svg`:** `DOMParser` with `image/svg+xml`. Refuse it if there is no `parsererror` element but the root is not `svg` in `http://www.w3.org/2000/svg`, and also if there is a `parsererror`.
  - **`woff2`:** the bytes start with `wOF2`.
  - **`parseProject`:** call it per asset after base64, failing with `assets[<JSON key>]: <problem>`.
  - **Export:** `ASSET` becomes `/^assets\/[\w.-]+\.(png|jpe?g|webp|svg|woff2)$/i`. The subset fonts are set directly and don't pass through it.

- [ ] **Step 4: Update the fixtures.** Change every existing test that parses a project with fake image bytes to use `PNG_BYTES`, then run `npm test`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(project): assets must be images or fonts whose bytes match`.

### Task 2: SVG cleaner

**Files:**
- Modify: `src/project/assets.ts`, `src/project/assets.test.ts`

**Interfaces:**
- Produces:
  - `cleanSvg(text: string): { svg: string; removed: string[] }`. When nothing is removed, `svg === text` exactly, so the bytes and the asset name stay stable. `removed` lists each kind once, in order of first appearance.
  - `cleanProject(p: Project): { project: Project; cleaned: { asset: string; removed: string[] }[] }` (only `.svg` keys; asset keys unchanged; a project with nothing removed is returned as the same object).

- [ ] **Step 1: Write the failing tests:**

```ts
const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
test('a clean SVG comes back unchanged, byte for byte', () => { const s = `<svg ${NS}><rect width="1" height="1" fill="url(#g)"/></svg>`; expect(cleanSvg(s)).toEqual({ svg: s, removed: [] }); });
test.each([
  [`<svg ${NS}><script>alert(1)</script><rect/></svg>`, ['<script>']],
  [`<svg ${NS} onload="x()"><rect onclick="y()"/></svg>`, ['onload', 'onclick']],
  [`<svg ${NS}><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>`, ['<foreignObject>']],
  [`<svg ${NS}><set attributeName="href" to="javascript:x()"/><animate/></svg>`, ['<set>', '<animate>']],
  [`<svg ${NS}><image href="https://t.example/p.png"/><use xlink:href="other.svg#a"/></svg>`, ['href="https://t.example/p.png"', 'xlink:href="other.svg#a"']],
  [`<svg ${NS}><style>@import url(https://t.example/a.css); rect{fill:red}</style><rect style="fill:url(https://t.example/b)"/></svg>`, ['<style>', 'style="fill:url(https://t.example/b)"']],
  [`<?xml-stylesheet href="https://t.example/s.css"?><svg ${NS}/>`, ['<?xml-stylesheet?>']],
])('removes the unsafe parts of %s', (s, removed) => {
  const r = cleanSvg(s);
  expect(r.removed).toEqual(removed);
  expect(r.svg).not.toMatch(/script|onload|onclick|foreignObject|<set|<animate|t\.example|other\.svg/);
});
test('an exporter\'s SVG keeps its drawing', () => {
  const s = `<svg ${NS} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata><defs><linearGradient id="g"/></defs><a href="https://brand.example/"><path d="M0 0h1v1z" fill="url(#g)" inkscape:label="logo"/></a><image href="data:image/png;base64,iVBORw0KGgo="/></svg>`;
  const r = cleanSvg(s);
  expect(r.removed).toEqual(['<a>']);
  const doc = new DOMParser().parseFromString(r.svg, 'image/svg+xml');
  expect(doc.querySelector('path')!.getAttribute('fill')).toBe('url(#g)');
  expect(doc.querySelector('path')!.parentElement!.localName).toBe('svg'); // unwrapped, not dropped
  expect(doc.querySelector('image')!.getAttribute('href')).toMatch(/^data:image\/png/);
  expect(doc.querySelector('metadata')).not.toBeNull();
});
test('cleanProject cleans only SVG assets and names what it removed', () => { /* a project with assets/a.png (PNG_BYTES) and assets/b.svg (with <script>): cleaned = [{ asset: 'assets/b.svg', removed: ['<script>'] }], the PNG bytes are the same object */ });
```

- [ ] **Step 2: Run** `npm test -- src/project/assets.test.ts`. Expected: FAIL (`cleanSvg` not defined).

- [ ] **Step 3: Implement.** Parse with `DOMParser` (`image/svg+xml`) and walk the tree. Serialize with `XMLSerializer` only when something was removed. The rules:
  - **SVG-namespace elements** are allowed if they are in `svg g defs symbol use title desc metadata path rect circle ellipse line polyline polygon text tspan textPath linearGradient radialGradient stop pattern clipPath mask marker image filter switch view style`, or are any `fe*` filter primitive.
  - **`a` is unwrapped**: its children are kept in its place. Every other SVG element is removed with its subtree.
  - **XHTML-namespace elements** are removed with their subtree. Elements in any other namespace (Inkscape, Sodipodi, RDF, …) are kept, since they are inert.
  - **Attributes.**
    - Remove any whose local name starts with `on`, case-insensitive.
    - Keep `href` / `xlink:href` only if the trimmed value starts with `#` or matches `/^data:image\/(png|jpeg|webp|gif);base64,/i`.
    - Remove a `style` attribute whose value has `@import`, or a `url(` whose target, after optional quotes and spaces, doesn't start with `#`.
  - **`<style>` elements** are removed under that same rule for their text.
  - **Processing instructions** other than the XML declaration are removed and reported as `<?name?>`.
  - **Report names:** `<localName>` for elements, the attribute name for event handlers, and `name="value"` for refused links and styles.
  - **`cleanProject`** decodes UTF-8, cleans, and re-encodes only the assets that changed.

- [ ] **Step 4: Run** `npm test -- src/project`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(project): strip scripts, handlers and external references from SVGs`.

### Task 3: Trust report

**Files:**
- Create: `src/project/trust.ts`, `src/project/trust.test.ts` (`// @vitest-environment jsdom`, for `verificationSummary`'s DOMParser)

**Interfaces:**
- Consumes: `verificationSummary(v): { vendor; scripts }` from `src/vast/vast.ts`; `Project`, `Tag`, `Creative`.
- Produces:

```ts
export type Use = 'video' | 'impression' | 'tracking' | 'click tracking' | 'viewability' | 'error' | 'measurement script' | 'image' | 'font';
export type TrustReport = {
  /** Scripts the exported VAST asks players to run on publishers' pages. Deduped by url, in tag order. */
  scripts: { vendor: string; url: string }[];
  /** Hosts viewers' browsers will contact. Sorted by host; `uses` in the order of Use above, each once. */
  hosts: { host: string; uses: Use[] }[];
  /** Hosts a viewer's click opens (tag click-through, else the snapshot's; layer click urls). Sorted, deduped. */
  clicks: string[];
};
export function trustReport(p: Project): TrustReport;
```

- [ ] **Step 1: Write the failing tests:**
  - `every URL the export sends viewers to is listed by host`. Use a tag built from `src/vast/fixtures.ts` (`WRAPPER` + `INLINE` through `snapshot()`, as `snapshot.test.ts` does) with `extraImpressions: ['https://extra.example/i']`. Expect:
    - `hosts` to contain `{ host: 'dsp.example', uses: ['impression', 'tracking', 'click tracking'] }`;
    - `{ host: 'extra.example', uses: ['impression'] }`;
    - the media file's host with `'video'`;
    - every verification script host with `'measurement script'`.
  - `scripts name their vendor`. `scripts.map(s => s.vendor)` equals `['wrapper-vendor', 'inline-vendor']`.
  - `the creative's own URLs count`. An image layer with `src: 'https://img.example/a.png'` and `creative.fonts: [{ family: 'X', src: 'https://fonts.example/x.woff2' }]` gives `img.example` → `['image']` and `fonts.example` → `['font']`. `assets/...` srcs add nothing.
  - `clicks`. A layer `click: { url: 'https://shop.example/x' }` and a tag `clickThrough: 'https://brand.example/'` give `['brand.example', 'shop.example']`.
  - `a URL whose host is a macro is listed as written`. With `https://[DOMAIN]/p` in impressions, a host is listed (either `[domain]` or the raw URL), and nothing throws.
  - `an empty project reports nothing`. `{ scripts: [], hosts: [], clicks: [] }`.

- [ ] **Step 2: Run** `npm test -- src/project/trust.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `trustReport`.**
  - **Host:** `new URL(u).host`, falling back to `u` when it doesn't parse.
  - **Click fallback:** when the tag has no `clickThrough`, use the snapshot's `linear.clickThrough`.
  - **Snapshot fields:** `m.errors` → `'error'`; `m.viewable.*` → `'viewability'`.

- [ ] **Step 4: Run** it again. Expected: PASS.

- [ ] **Step 5: Commit** `feat(project): report what a project sends viewers and publishers to`.

### Task 4: Files this browser saved

**Files:**
- Create: `src/editor/known.ts`, `src/editor/known.test.ts` (`// @vitest-environment happy-dom`)

**Interfaces:**
- Produces:
  - `fileHash(text: string): Promise<string>`: hex sha-256 of the UTF-8 text, via `crypto.subtle`.
  - `knownFiles(storage?: Pick<Storage, 'getItem' | 'setItem'>): { has(hash: string): boolean; add(hash: string): void }`. It defaults to `localStorage`, read lazily inside try/catch. The key is `cuelay.saved`, holding a JSON array of the newest 100 hashes.

- [ ] **Step 1: Write the failing tests:**
  - `a saved hash is known after a reload`. Two `knownFiles(mem)` over the same in-memory storage: `add` in one, `has` in the other.
  - `only the newest 100 are kept`. After 101 adds, the first is unknown and the last is known.
  - `storage that throws knows nothing and keeps working`. With `getItem`/`setItem` throwing, `has` returns false and `add` does not throw.
  - `a corrupt entry is ignored`. With `getItem` returning `'{'`, `has` returns false.
  - `fileHash is the sha-256 of the text`. `await fileHash('abc')` equals `'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'`.

- [ ] **Step 2: Run** `npm test -- src/editor/known.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `ponytail:` it is a per-browser list. A file saved on another machine is reviewed once, which is the safe side.

- [ ] **Step 4: Run** it again. Expected: PASS.

- [ ] **Step 5: Commit** `feat(editor): remember the files this browser saved`.

### Task 5: Review before opening; clean SVGs on import

**Files:**
- Create: `src/editor/review.ts` (template only)
- Modify: `src/editor/app.ts` (`open`, `save`, `pickImage`, `AppDeps`, draw), `src/editor/editor.css`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes:
  - `parseProject` (Task 1), `cleanProject` / `cleanSvg` (Task 2), `trustReport` (Task 3), `fileHash` / `knownFiles` (Task 4).
- Produces:
  - `AppDeps.known?: { has(hash: string): boolean; add(hash: string): void }`, defaulting to `knownFiles()`.
  - `review(r: { file: string; report: TrustReport; cleaned: { asset: string; removed: string[] }[] }, on: { open(): void; cancel(): void }): TemplateResult`.

- [ ] **Step 1: Write the failing tests** in `app.test.ts`, using the existing `pickFile` stub and a `known` stub:
  - `a file this browser did not save is reviewed before it opens`. Open a file with one verification script and one impression host. Expect:
    - `.review[role="dialog"][aria-modal="true"]` shows the vendor and script URL, `dsp.example` with `impression`, and the click host;
    - the store still holds the old project;
    - `click('review-open')` loads the new project and the review is gone.
  - `cancel keeps the current project and its undo`. Make one change (unsaved), open a foreign file, then `click('review-cancel')`:
    - the state is the same object as before;
    - `canUndo` is true;
    - the discard `confirm` stub was never called.
  - `Escape cancels the review`.
  - `a file this browser saved opens without a review`. Save, then open the exact text that `download` received: no `.review`, and the project is loaded.
  - `a saved file changed by hand is reviewed`. Change one character of that text (for example an impression URL), then open it: `.review` is shown.
  - `SVG parts removed on open are listed and the cleaned bytes are loaded`. A foreign file with `assets/b.svg` containing `<script>`: the review lists `assets/b.svg: <script>`; after Open, `store.state.assets['assets/b.svg']` has no `script`.
  - `Removed from the SVG on import`. Importing an SVG file with `onload`:
    - the stored asset has no `onload`;
    - its name is the hash of the cleaned bytes;
    - the banner reads `logo.svg: removed onload`.
  - `the review is text`. A vendor named `<b>v</b>` shows literally, and `.review b` is null.

- [ ] **Step 2: Run** `npm test -- src/editor/app.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **`open`:**
    1. Pick the file, read `text`, then run `parseProject` (its errors as today), then `cleanProject`.
    2. If `known.has(await fileHash(text))` and nothing was cleaned, call `discardOk()` and `load()` as today.
    3. Otherwise keep `pendingReview = { file: file.name, project, report: trustReport(project), cleaned }` and draw.
    4. `review-open` runs `discardOk()` and then `load(project)`. Clear `pendingReview` before loading, and when `discardOk` says no.
    5. `review-cancel` and Escape clear it and draw, nothing else.
  - **`save`:** call `known.add(await fileHash(text))` on the exact text passed to `download`. `save` becomes async, so wire it through `run(...)` like `open`. The saved mark still updates.
  - **`pickImage`:** for an SVG, run `cleanSvg` on the text before hashing, and name the asset by the cleaned bytes. When something was removed, report `<file name>: removed <parts joined by ', '>` to the existing banner as a notice. The image is still added.
  - **The review template:**
    - Heading: `Open <file>?`.
    - Intro: `This file was not saved in this browser. Check what it will make publishers' pages and viewers' browsers load.`
    - Sections, each `None` when empty: `Scripts that run on publishers' pages` (`<vendor> — <url>`), `Hosts viewers' browsers contact` (`<host> — <uses joined by ', '>`) and `Clicks open`. A `Removed from SVG images` section (`<asset>: <removed joined by ', '>`) appears only when something was cleaned.
    - Note: `To replace a tag's copy with the agency's current VAST, re-sync it after opening.`
    - Buttons `Cancel` (`data-action="review-cancel"`, focused when shown) and `Open` (`data-action="review-open"`).
    - It is drawn over the app as a fixed full-window layer, and the page behind it is `inert`.

- [ ] **Step 4: Run** `npm test`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(editor): review a project file from elsewhere before it opens`.

### Task 6: Chrome end to end

**Files:**
- Modify: `docs/editor-e2e.md` (add a section "6")

**Steps.** Run on the dev server (`./node_modules/.bin/vite`), not a build. Start from a fresh tab with no unsaved changes, so the discard `confirm` never fires.

- [ ] **Step 1: Make a foreign file.** Write it from a script in the scratchpad, not in the repo. It is a valid `.cuelay` with:
  - one tag whose snapshot has two verification scripts;
  - an image layer of `assets/logo.svg` containing `<script>`, `onload` and `<image href="https://t.example/p.png">`;
  - a layer click to `https://shop.example/`.
- [ ] **Step 2: Open it with Open.**
  - Use the Open button and the extension's file upload on the picker input. If the picker can't be driven, stand in as plan 4c did (`docs/editor-e2e.md`, top) and mark the step ⚠️.
  - Check that the review lists both scripts, `t.example` nowhere (the cleaner removed it), `shop.example` under clicks, and `assets/logo.svg: <script>, onload, href="https://t.example/p.png"`.
- [ ] **Step 3: Cancel, then open again.** Cancel: the previous project is still there. Open again and choose Open: the project loads and the logo is drawn on the canvas.
- [ ] **Step 4: Export and Save.**
  - Export: `unzip -p <zip> assets/logo.svg | grep -c -E 'script|onload|t\.example'` prints `0`.
  - Save: opening that saved file shows no review.
- [ ] **Step 5: Record and commit.** Record each step ✅ or ⚠️ with what was seen in `docs/editor-e2e.md` §6. Commit `docs(editor): untrusted project files end to end`.

## Calls made without the owner

- **Review, not refusal.** A foreign file's scripts and pixels are shown, not removed. Removing them would break the agency's measurement (§3 anti-goal), and re-sync already replaces a tag's copy with the agency's current VAST.
- **Trust is by exact text.** Only a byte-identical file this browser saved skips the review. There are no signatures or accounts, since Cuelay has no server.
- **SVG: strip and open, don't refuse.** A designer's file still opens. What was removed is listed in the review and in the import banner.
- **Assets are restricted to images and WOFF2.** WOFF2 is kept because the project format already allows a hand-written `creative.fonts` src. Upload stays deferred (§9).
- **Not listed:** the reference video URL (only the editor fetches it, never viewers) and the URLs inside a verification's own `<TrackingEvents>` (they belong to the same vendor as its script).

## Not in this plan

- **Groups**: their own plan, owner-confirmed.
- **Brand-lift destination (§8)**: deferred by the owner.
- **Re-sync every tag on open**: one click per tag exists. Add a bulk button if designers ask for it.
