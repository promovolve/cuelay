# QR Code Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A QR code layer kind that, while the ad plays, draws a code for the URL a click on it would open: the layer's own click URL, else the VAST click-through the player hands the ad.

**Architecture:** A vendored, trimmed Nayuki encoder is built into a second small IIFE (`virtual:cuelay-qr`) that sets one global. The export inlines it into `overlay.html` only when the creative has a QR layer. The runtime's Stage looks the global up and draws an SVG. One helper, `clickUrl`, resolves the URL for both the click and the code. The editor imports the encoder module directly, so the canvas and the preview always have it.

**Tech Stack:** TypeScript, Vite 8 (Rolldown/oxc), Vitest 4 (happy-dom for DOM tests), lit-html editor, jsQR 1.4.0 (test-only).

**Spec:** `docs/superpowers/specs/2026-11-16-qr-code-design.md` (extends `docs/superpowers/specs/2026-11-14-cuelay-design.md`)

## Global Constraints

- The URL encoded is exactly `layer.click?.url ?? clickThrough`, and the click opens the same URL (spec: "a QR code goes where a click goes").
- Ads without a QR layer get the same `overlay.html` as today, with no QR script.
- The runtime bundle keeps its 12 KB gzip limit and must not contain the encoder.
- Encoder: Project Nayuki QR Code generator, tag `v1.8.0`, `typescript-javascript/qrcodegen.ts`, MIT. Trimmed to byte mode and error-correction level M, versions 1–40, with mask chosen automatically as upstream does. Its MIT notice is a `/*! … */` comment that survives into the built QR script.
- Text is encoded as UTF-8 bytes (`TextEncoder`).
- Quiet zone: 4 modules on every side.
- jsQR is a devDependency pinned exactly: `"jsqr": "1.4.0"`. No other new dependency.
- No string is parsed as HTML or SVG: build the SVG with `createElementNS` and `setAttribute`.
- Nothing in the QR path throws at play time. Problems are logged and the layer's code is not drawn.
- Repo rules: edit source, test and doc files only with Edit/Write (no `sed -i`, no heredocs into source). Never `npx`. Never `npm run build`. Never delete `dist/` or `.superpowers/sdd/*`. Tests: `npm test -- <path>`. Types: `./node_modules/.bin/tsc --noEmit -p .`.
- Copy fixed by the spec, verbatim:
  - "No URL yet: set a click URL, or select a tag with a click-through"
  - "Small modules are hard to scan from a sofa: make the layer bigger or the URL shorter"
  - export error `tags[<n>] "<tag name>": QR "<layer name>" has no URL: give the layer a click URL or the tag a click-through`

## Review Focus

1. **A click-through with VAST macros** (`[CACHEBUSTING]`, `%%CACHEBUSTER%%`, `${GDPR}`). Agency URLs keep their macros (`src/vast/tag.ts`). The code must still be drawn, encoding the text as given. Test in Task 2.
2. **A QR layer inside a squeezeback band** (`inBand`). It must be drawn in the band's inner box and clipped with it, like other content. Test in Task 2.
3. **A non-square box** (400 × 100). The code stays square, centred and whole. Test in Task 2.
4. **Switching the tag in view in the editor.** The canvas code must change to the new tag's click-through without any edit to the project. Test in Task 5.
5. **An untrusted `.cuelay` file with `content.color: "url(https://evil.example/x)"`.** It must be refused like any other colour that loads a resource. Test in Task 2.

---

### Task 1: The encoder and its bundle

**Files:**
- Create: `src/qr/qrcodegen.ts` (the vendored, trimmed encoder)
- Create: `src/qr/main.ts` (IIFE entry: sets the global)
- Create: `src/qr/qrcodegen.test.ts`
- Create: `src/qr/qr-size.test.ts`
- Modify: `vite.config.ts` (a second virtual bundle)
- Modify: `src/virtual.d.ts`
- Modify: `src/export/runtime-size.test.ts` (the runtime must not contain the encoder)
- Modify: `package.json`, `package-lock.json` (jsqr)

**Interfaces:**
- Produces:
  - `encodeQr(text: string): boolean[][] | undefined` from `src/qr/qrcodegen.ts`. It returns square rows of modules (`true` = dark), with no quiet zone, or `undefined` when the UTF-8 bytes don't fit version 40 at level M (2,331 bytes).
  - `QR_GLOBAL = 'cuelayQr'`, exported from `src/qr/main.ts`. The same file sets `globalThis.cuelayQr = encodeQr` on import.
  - `import qrJs from 'virtual:cuelay-qr'`: `src/qr/main.ts` as one minified IIFE, a string.

- [ ] **Step 1: Add jsQR.** Run `npm install -D --save-exact jsqr@1.4.0`. Expected: `package.json` devDependencies has `"jsqr": "1.4.0"`.

- [ ] **Step 2: Write the failing decode tests** in `src/qr/qrcodegen.test.ts`. Use a helper `decode(m: boolean[][])` that rasterises the matrix, with a 4-module white quiet zone at 4 px per module, into an RGBA `Uint8ClampedArray`. It calls `jsQR(data, w, h)` and returns `new TextDecoder().decode(Uint8Array.from(result.binaryData))`.

```ts
test.each([
  ['short', 'https://example.com/'],
  ['tracking', 'https://ad.example/click?' + 'k=v&'.repeat(123) + 'end=1'], // ~500 chars
  ['utf-8', 'https://例え.jp/オファー?q=日本語'],
  ['macros', 'https://ad.example/c?cb=[CACHEBUSTING]&x=%%CACHEBUSTER%%&g=${GDPR}'],
])('a %s URL decodes back exactly', (_, url) => {
  const m = encodeQr(url)!;
  expect(m.length).toBe(m[0].length);
  expect(decode(m)).toBe(url);
});
test('2,331 bytes fit; 2,332 do not', () => {
  expect(encodeQr('a'.repeat(2331))).toHaveLength(177); // version 40
  expect(encodeQr('a'.repeat(2332))).toBeUndefined();
});
test('the level is M', () => {
  expect(encodeQr('https://ex.com/a')).toHaveLength(25);         // 16 bytes: L would be version 1 (21)
  expect(encodeQr('https://example.com/abcd')).toHaveLength(25); // 24 bytes: Q or H would be version 3 (29)
});
```

  (Byte capacities: version 1 holds L 17, M 14, Q 11 and H 7 bytes; version 2 holds L 32, M 26, Q 20 and H 14. Only M gives version 2 for both lengths.)

- [ ] **Step 3: Run and watch them fail.** Run: `npm test -- src/qr/qrcodegen.test.ts`. Expected: FAIL, because `./qrcodegen` can't be resolved.

- [ ] **Step 4: Vendor and trim the encoder into `src/qr/qrcodegen.ts`.** Fetch `https://raw.githubusercontent.com/nayuki/QR-Code-generator/v1.8.0/typescript-javascript/qrcodegen.ts`. Keep its copyright and permission notice, opened with `/*!` instead of `/*`, plus one line saying it was trimmed and from which tag. Keep only what byte mode at level M needs: segment building, version choice, error correction, interleaving, function patterns, masks and penalty. Drop numeric/alphanumeric/kanji/ECI modes, `boostEcl`, other levels, and the namespace wrappers. Export `encodeQr` with the signature above.

- [ ] **Step 5: Run the tests.** Run: `npm test -- src/qr/qrcodegen.test.ts`. Expected: PASS (6 tests).

- [ ] **Step 6: Write the failing bundle tests.**
  - `src/qr/qr-size.test.ts`, with the same `gzipSize` helper as `runtime-size.test.ts`:
    - `qrJs` contains `'Copyright (c) Project Nayuki'` and `'Permission is hereby granted'`.
    - It has no `import` (same regexes as the runtime test).
    - Its gzip size ≤ `QR_LIMIT_KB * 1024`.
    - After evaluating it with `new Function(qrJs)()`, `typeof globalThis.cuelayQr === 'function'`, and the function returns 25 rows for `'https://example.com/'`.
  - In `runtime-size.test.ts`, add `expect(runtimeJs).not.toContain('Project Nayuki')`.

- [ ] **Step 7: Run and watch it fail.** Run: `npm test -- src/qr/qr-size.test.ts`. Expected: FAIL, because `virtual:cuelay-qr` can't be resolved.

- [ ] **Step 8: Write `src/qr/main.ts` and the bundle.** In `vite.config.ts`, turn `runtimeBundle` into `bundle(id: string, entry: string, name: string): Plugin`. Register it twice: `('cuelay-runtime', 'src/runtime/main.ts', 'cuelay')` and `('cuelay-qr', 'src/qr/main.ts', 'cuelayQrBundle')`. Keep the one-chunk check. If the licence test fails, the legal comment is being dropped by the minifier. Set the inner build's legal-comments option to keep it (Rolldown: `build.rolldownOptions.output.legalComments: 'inline'`) and check that the runtime test still passes. Declare `virtual:cuelay-qr` in `src/virtual.d.ts`.

- [ ] **Step 9: Measure and set the limit.** Print the QR script's gzip size once with a temporary `console.log` in the test, then remove it. Set `QR_LIMIT_KB` to that size rounded up to the next whole KB, with a comment giving the measured bytes. Record the measured size in the task report: the owner sees it at the end.

- [ ] **Step 10: Run the tests and types.** Run: `npm test -- src/qr src/export/runtime-size.test.ts && ./node_modules/.bin/tsc --noEmit -p .`. Expected: PASS, no type errors.

- [ ] **Step 11: Commit.** Message: `feat(qr): vendored Nayuki encoder (byte mode, level M) and its own small bundle`.

---

### Task 2: The QR layer in the creative and the runtime

**Files:**
- Create: `src/runtime/qr.ts`, `src/runtime/qr.test.ts`
- Modify: `src/creative/creative.ts` (the `Content` union, `KINDS`, `content()`)
- Modify: `src/runtime/stage.ts` (case `'qr'`, clickable, options, log)
- Modify: `src/runtime/overlay.ts` (click through `clickUrl`; Stage gets the click-through and the log)
- Test: `src/creative/creative.test.ts`, `src/runtime/stage.test.ts`, `src/runtime/overlay.test.ts`

**Interfaces:**
- Consumes: `globalThis.cuelayQr` (`QR_GLOBAL`) from Task 1. The runtime never imports `src/qr/qrcodegen.ts`. Tests install it with `globalThis.cuelayQr = encodeQr` and delete it afterwards.
- Produces:
  - `Content` gains `{ kind: 'qr'; color: string; background: string }`.
  - From `src/runtime/qr.ts`:
    - `clickUrl(layer: Layer, clickThrough: string | undefined): string | undefined`, which is `layer.click?.url ?? clickThrough`.
    - `type QrProblem = 'no-url' | 'not-http' | 'too-long' | 'no-encoder'`.
    - `qrFor(url: string | undefined): { modules: boolean[][] } | { problem: QrProblem }`. It checks in that order (`isHttpUrl` for not-http) and reads the encoder from `globalThis.cuelayQr`.
    - `drawQr(parent: Element, modules: boolean[][], color: string, background: string): SVGSVGElement`.
  - The Stage constructor becomes `new Stage(creative, root, handlers = {}, opts: { clickThrough?: string } = {})`.
  - `StageHandlers` gains `log?: (line: string) => void`.

- [ ] **Step 1: Write the failing tests.**
  - **creative.test.ts:**
    - `{ kind: 'qr', color: '#000000', background: '#ffffff' }` parses.
    - A missing `background` fails with `layers[0].content.background: must be a string`.
    - `color: 'url(https://evil.example/x)'` fails with `layers[0].content.color: must be a colour, not an image or a URL` (Review Focus 5).
    - A QR layer with `click: { url: 'https://brand.example/' }` parses.
  - **qr.test.ts:**
    - `clickUrl` prefers the layer URL and falls back to the click-through.
    - `qrFor(undefined)` returns `{ problem: 'no-url' }`, and `qrFor('ftp://x')` returns `{ problem: 'not-http' }`.
    - `qrFor('https://x/' + 'a'.repeat(2400))` returns `{ problem: 'too-long' }`.
    - With the global deleted, `qrFor('https://x/')` returns `{ problem: 'no-encoder' }`.
    - Macros: `qrFor('https://ad.example/c?cb=[CACHEBUSTING]&x=%%CACHEBUSTER%%')` has `modules` (Review Focus 1).
    - **`drawQr` attributes:** the svg has `viewBox` `-4 -4 ${n + 8} ${n + 8}`, `preserveAspectRatio="xMidYMid meet"`, `shape-rendering="crispEdges"`, and width and height `100%`. Its first child is a `rect` filling the viewBox with `fill=background`. Its second child is one `path` with `fill=color`.
    - **`drawQr` path:** its `d` is a list of horizontal runs `M<x> <y>h<len>v1h-<len>z`. Expanding them gives exactly the set of dark modules of the matrix.
  - **stage.test.ts:**
    - With the global installed, a QR layer with no click and `opts.clickThrough = 'https://brand.example/?c=tokyo'` puts one `svg` in its `.cuelay-inner`.
    - It has `data-click`.
    - Pressing it calls `handlers.click` once.
    - With no click-through: no svg, and `log` gets `qr <id> not drawn: no-url`. With the global deleted: `qr <id> not drawn: no-encoder`.
    - A QR layer in a band (`inBand`) is drawn inside the band's `.cuelay-inner` (Review Focus 2).
    - In a 400 × 100 box, the svg keeps `preserveAspectRatio="xMidYMid meet"` and fills the box: width and height `100%` (Review Focus 3).
    - Two QR layers, one with its own URL and one without, get different paths.
  - **overlay.test.ts:**
    - With the init `clickThruUrl` set to `https://brand.example/?c=osaka`, clicking a QR layer with no `click` sends `Creative:clickThru` with `url: 'https://brand.example/?c=osaka'`.
    - With `click.url` set, that URL is sent instead.

- [ ] **Step 2: Run and watch them fail.** Run: `npm test -- src/creative/creative.test.ts src/runtime`. Expected: the new tests FAIL. There is no `'qr'` kind, and `./qr` can't be resolved.

- [ ] **Step 3: Implement.**
  - **creative.ts:** add `'qr'` to `KINDS`. Its validation is `colour(c.color)` and `colour(c.background)`. A QR layer may have `click`, which is checked as today.
  - **qr.ts:** as in Interfaces.
  - **stage.ts:**
    - Wire the click when `layer.click || layer.content.kind === 'qr'`.
    - In `case 'qr'`, call `qrFor(clickUrl(layer, this.opts.clickThrough))`. With modules, `drawQr` into `inner`. Otherwise call `handlers.log?.(`qr ${layer.id} not drawn: ${problem}`)`. That happens once, at construction.
  - **overlay.ts:** `click` uses `clickUrl(layer, init?.creativeData.clickThruUrl)`. The Stage is built with `{ click, answer, log: line => session.log(line) }` and `{ clickThrough: args.creativeData.clickThruUrl }`.
  - Fix any switch over `Content['kind']` that tsc reports (e.g. `mapStrings`, layers-panel icons), giving `'qr'` the same treatment as `'box'` where no text is involved.

- [ ] **Step 4: Run the tests and types.** Run: `npm test -- src/creative src/runtime && ./node_modules/.bin/tsc --noEmit -p .`. Expected: PASS. tsc may still report errors in `src/editor` for the new kind; those are Task 4. Note each in the report and leave them. Expected otherwise: clean.

- [ ] **Step 5: Commit.** Message: `feat(qr): a QR layer draws the URL its click opens (layer URL, else the player's click-through)`.

---

### Task 3: Export ships the encoder only with QR layers

**Files:**
- Modify: `src/vast/tag.ts` (add `tagClickThrough`), `src/vast/write.ts:31` (use it)
- Modify: `src/export/overlay-html.ts`, `src/export/export.ts`
- Test: `src/export/export.test.ts`, `src/export/overlay-html.test.ts` (create it if it doesn't exist)

**Interfaces:**
- Consumes: `qrJs` (`virtual:cuelay-qr`) and `encodeQr` from Task 1; the `'qr'` kind from Task 2.
- Produces:
  - `tagClickThrough(tag: Tag): string | undefined`, which is `tag.clickThrough ?? tag.snapshot.linear.clickThrough`.
  - `overlayHtml(creative: Creative, runtimeJs: string, qrJs?: string): string`.
  - `exportBundle(i: ExportInput, runtimeJs: string = runtime, qrScript: string = qrJs)`.

- [ ] **Step 1: Write the failing tests.**
  - **overlayHtml:**
    - Given `qrJs`, it puts a `<script>` with it before the runtime's `<script>`, with the same `</script` escaping.
    - Without `qrJs`, the output is byte-identical to today's for the same input.
  - **exportBundle:**
    - A creative with no QR layer gives an `overlay.html` without `'Project Nayuki'`.
    - One with a QR layer contains it, before the runtime.
    - A QR layer with no click URL, with a tag whose `tagClickThrough` is undefined, throws `ExportError` with exactly `tags[0] "Spring – Osaka": QR "Offer code" has no URL: give the layer a click URL or the tag a click-through`.
    - The same layer with `click.url` set exports.
    - A QR layer whose static URL (layer click URL, or else the tag's click-through) is longer than 2,331 bytes throws `tags[0] "Spring – Osaka": QR "Offer code" URL is too long for a QR code`.
  - **write.test.ts:** the existing click-through tests still pass after the refactor to `tagClickThrough`.

- [ ] **Step 2: Run and watch them fail.** Run: `npm test -- src/export src/vast`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** In `exportBundle`, after `parseCreative`, take the QR layers. For each tag and each QR layer, resolve `clickUrl(layer, tagClickThrough(t))` and check:
  - it's present;
  - `encodeQr` gives a code.

  Pass `qrScript` to `overlayHtml` only when there's at least one QR layer.

- [ ] **Step 4: Run the tests and types.** Run: `npm test -- src/export src/vast && ./node_modules/.bin/tsc --noEmit -p .`. Expected: PASS. Any tsc errors are only the editor ones noted in Task 2.

- [ ] **Step 5: Commit.** Message: `feat(qr): export inlines the encoder only for ads with a QR layer, and refuses a QR with no URL`.

---

### Task 4: Adding and editing a QR layer

**Files:**
- Modify: `src/editor/actions.ts` (`DEFAULTS`, `newContent`, the style map at `:66`)
- Modify: `src/editor/icons.ts` (add `QR`), `src/editor/app.ts` (toolbar button)
- Modify: `src/editor/tags.ts` (add `tagInView`)
- Modify: `src/editor/properties.ts` (QR section; Click section for QR)
- Test: `src/editor/actions.test.ts`, `src/editor/panels.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `qrFor`, `clickUrl` (Task 2); `tagClickThrough` (Task 3); `encodeQr` (Task 1, imported directly: the editor has it anyway).
- Produces: `tagInView(p: Project, ui: Ui): Tag | undefined`, which is `p.tags.find(t => t.id === ui.tag) ?? p.tags[0]`. Ruling: `ui.tag` is cleared whenever a layer is selected (`app.ts:94`), so without the first-tag fallback a selected QR layer would never show a code. The hint names the tag, so the fallback is visible.

- [ ] **Step 1: Write the failing tests.**
  - **actions.test.ts:** adding `'qr'` gives a layer named `QR code`, 200 × 200, centred like other new layers, with content `{ kind: 'qr', color: '#000000', background: '#ffffff' }` and no `click`.
  - **app.test.ts:** `[data-action="add-qr"]` exists in the Add group, with `aria-label="Add a QR code"`, and clicking it adds the layer.
  - **panels.test.ts:**
    - **QR section:** a selected QR layer shows colour fields `data-field="qr-color"` and `data-field="qr-background"`, and changing them commits.
    - **Click section, no checkbox:** for a QR layer it has no `data-field="click"` checkbox, and the `click-url` field is always shown.
    - **Empty URL, a tag in view:** the hint says `The code shows <tag name>'s click-through`.
    - **Empty URL, no tag:** the status `data-field="qr-status"` reads exactly `No URL yet: set a click URL, or select a tag with a click-through`.
    - **Module status:** with a URL, the status reads `<n> modules wide · <px> px each`. Here n = `modules.length` and px = `min(width, height) / (n + 8)`, with one decimal: a 200 × 200 box with a 25-module code gives `25 modules wide · 6.1 px each`.
    - **Small modules:** below 4 px it also shows `Small modules are hard to scan from a sofa: make the layer bigger or the URL shorter`.
    - **Bad URL problems:** `not-http` reads `Not an http(s) URL: the code isn't drawn`, and `too-long` reads `Too long for a QR code: use a shorter URL`.

- [ ] **Step 2: Run and watch them fail.** Run: `npm test -- src/editor/actions.test.ts src/editor/panels.test.ts src/editor/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - The toolbar button goes after the marquee's: `title="Add a QR code: viewers scan it to open where a click would go"`.
  - The `QR` icon is a 16 px glyph in the style of the others: three finder squares and a few modules.
  - The `add()` kind type admits `'qr'`.
  - The properties status uses `qrFor` on `clickUrl(l, tagClickThrough(tagInView(p, ui)))`. It calls `encodeQr` directly rather than through the global: the Ruling is that the editor imports the module, which is the same code.
  - Fix the remaining editor tsc errors from Task 2.

- [ ] **Step 4: Run the tests and types.** Run: `npm test -- src/editor && ./node_modules/.bin/tsc --noEmit -p .`. Expected: PASS; tsc clean.

- [ ] **Step 5: Commit.** Message: `feat(qr): add a QR code from the toolbar; its panel shows the URL it encodes and how scannable it is`.

---

### Task 5: The canvas and the preview draw the code

**Files:**
- Modify: `src/editor/main.ts` (`import '../qr/main'`)
- Modify: `src/editor/canvas.ts` (the Stage gets the tag in view's click-through; it is rebuilt when that changes)
- Modify: `src/editor/preview.ts` (`PreviewOptions.clickThrough` → `player.init(adParameters, clickThrough)`)
- Modify: `src/editor/app.ts` (`playPreview` passes `tagClickThrough(tagInView(store.state, ui))`)
- Test: `src/editor/canvas.test.ts`, `src/editor/preview.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `tagInView` (Task 4), `tagClickThrough` (Task 3), the Stage `opts.clickThrough` (Task 2), `QR_GLOBAL` / `src/qr/main.ts` (Task 1).
- Produces: `PreviewOptions.clickThrough?: string`.

- [ ] **Step 1: Write the failing tests.** In each test file, install the global by importing `../qr/main`.
  - **canvas.test.ts:**
    - With two tags whose click-throughs are `…?c=tokyo` and `…?c=osaka`, the canvas draws a QR layer's svg for tokyo, the first tag in view.
    - After `setUi({ tag: <osaka id> })` and `update()`, with no change to the project, the svg path differs (Review Focus 4).
    - With no tags, the layer's `.cuelay-inner` has no svg.
  - **preview.test.ts:**
    - With `clickThrough: 'https://brand.example/?c=tokyo'`, the overlay inside the preview draws an svg for that URL. The path equals `drawQr` of `encodeQr` of that URL.
    - Without it, there's no svg.
  - **app.test.ts:** pressing Preview with a QR layer and a tag passes that tag's click-through. Check the svg appears in `.cuelay-preview-overlay`.

- [ ] **Step 2: Run and watch them fail.** Run: `npm test -- src/editor/canvas.test.ts src/editor/preview.test.ts src/editor/app.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** In canvas.ts, add the click-through to the Stage rebuild condition, next to `drawn` and `drawnHidden`. Leave the preview's `adParameters` as they are, from `ui.tag` only.

- [ ] **Step 4: Run the whole suite and types.** Run: `npm test && ./node_modules/.bin/tsc --noEmit -p .`. Expected: all tests pass (today 773 + the new ones), and tsc is clean.

- [ ] **Step 5: Commit.** Message: `feat(qr): canvas and preview draw the code for the tag in view's click-through`.
