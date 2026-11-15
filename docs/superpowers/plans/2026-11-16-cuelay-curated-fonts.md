# Curated Fonts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Designers pick from a curated set of OFL web fonts. The canvas and preview show them, and the export ships each font subset to the characters the overlay can show, with its licence.

**Architecture:**
- **Font files.** Six variable TTFs and their `OFL.txt` are committed in `src/fonts/files/`. The editor's build serves them as hashed assets.
- **What the project stores.** A text style's `family` is the font's CSS stack (`"Inter", system-ui, sans-serif`). The project file stores no font bytes, and `creative.fonts` stays as the user left it.
- **Canvas and preview.** `shownCreative` adds an `@font-face` for each curated font in use, pointing at the editor's full file.
- **Export.** Subsetting happens on Export only. The editor loads harfbuzz's standalone `harfbuzz-subset.wasm`, subsets each used font, and passes the results to `exportBundle`. `exportBundle` names each subset by its content hash, adds a `creative.fonts` entry with the weight range, and writes the licence beside it.
- **Runtime.** It only gains a `font-weight` range in `@font-face`.

**Tech Stack:**
- TypeScript, Vite, vitest (happy-dom and node), lit-html.
- `harfbuzzjs` 1.6.3, pinned exactly. It is new, used only in the editor and the tests.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (§9 fonts, §6.2 runtime, §4 static only). Base: `main` at `cf0d6b6`, branch `feat/fonts`.

## Global Constraints

- **Static only:** "Everything Cuelay produces must be servable as static files from any CDN the user chooses." Fonts are subset in the browser, and no server is involved.
- **Runtime:** "Zero dependencies, one small bundle, no lazy-loaded chunks." It must stay ≤ 12288 B gzip (`src/export/runtime-size.test.ts`). No `src/fonts/` module may be imported from `src/runtime/`.
- **Text:** text is always rendered with `textContent`. Font families and srcs reach CSS only through `JSON.stringify`, as `stage.ts` already does.
- **npm cooldown:** the supply-chain guard enforces a 30-day publish cooldown. `harfbuzzjs@1.6.3` was published 2026-10-06; 1.6.4 (2026-10-22) is too new. Pin `"harfbuzzjs": "1.6.3"` exactly in `dependencies`. Add no other dependency.
- **Downloads:** font files come only from `https://github.com/google/fonts`, at one commit recorded in `catalogue.ts`. This happens once, in Task 1, and only with the owner's approval in the brief. Use `curl -fL` and never `-k`.
- **How files may be changed:**
  - Source and test files change only through the Edit/Write tools: no `sed -i`, no python or perl, no shell heredocs.
  - Don't delete `dist/` or `.superpowers/sdd/*`.
  - Never trigger a browser dialog.
- **Licences:** each exported font travels with its `OFL.txt`, and no font's family name may contain a Reserved Font Name.

## Review Focus

1. **A tag's variable value uses characters found nowhere in the creative's text**, for example a tag sets `store = 渋谷`. The glyphs must still be in the subset, so the filled text renders in the font rather than a fallback. Pinned in Task 4 (`a tag's variable value is in the real subset`).
2. **Re-export after a copy change.** A CDN that cached the old subset must never serve it to the new overlay, which could miss glyphs. The subset's file name changes with its bytes. Pinned in Task 4 (`the file name follows the subset's bytes`).
3. **A character the font doesn't have** (an emoji, kanji in Inter). The export succeeds, and the browser falls back along the stack. Pinned in Task 2 (`characters the font lacks are skipped`) and Task 1 (`every stack ends in a generic family`).
4. **A font the editor can't load** (offline, 404) **or bytes that aren't a font.** The export fails naming the font, nothing is downloaded, and the button is usable again. Pinned in Task 2 (`bytes that are not a font throw`) and Task 5 (`a font that can't be loaded fails the export`).
5. **Licence and names.** Every exported font ships with its OFL text, and no family name uses its licence's Reserved Font Name. Pinned in Task 1 (`each font has its licence and no reserved name`) and Task 4 (`exportBundle writes the subset, its licence and its face`).

## Calls made without the owner

- **The six fonts:**
  - Inter, Montserrat, Playfair Display and Oswald cover sans, display serif and condensed.
  - JetBrains Mono is the mono, and Noto Sans JP covers Japanese.
  - All are variable fonts with a `wght` axis, so one file covers every weight.
  - Noto Sans JP is most of the repo weight (about 9 MB).
- **Output is TTF, not WOFF2.** harfbuzz can't write WOFF2. A subset of a few hundred glyphs is small anyway.
  - `ponytail:` WOFF2 would add a brotli encoder; do it when a subset is measured too big for a placement.
- **Variable fonts stay variable**: no axis pinning.
- **What a subset keeps:**
  - Printable ASCII (U+0020–U+007E) is always kept, so digits and Latin text from later edits stay in the font.
  - The text of every tag's variables goes into one shared subset: `overlay.html` is shared by all tags.
- **Canvas and preview** load the full font file from the editor's own build. Only the export subsets.
- **Weight:** the weight field is not clamped to the font's range. The browser picks the nearest weight it has (Playfair Display at 100 shows as 400).

## Not in this plan

- **Custom font upload** (licensing, §9).
- **Italics:** `TextStyle` has none.
- **WOFF2.**
- **Brand-lift destination (§8), groups, SVG trust:** still the owner's.

---

### Task 1: The curated catalogue and its files

**Files:**
- Modify: `package.json`: add `"harfbuzzjs": "1.6.3"` to `dependencies` with `npm i -E harfbuzzjs@1.6.3`.
- Create:
  - `src/fonts/files/<id>.ttf` and `src/fonts/files/<id>.OFL.txt` for the six ids below;
  - `src/fonts/catalogue.ts`.
- Test: `src/fonts/catalogue.test.ts` (node environment).

**Interfaces:**
- Produces (`src/fonts/catalogue.ts`):
  - `type CuratedFont = { id: string; label: string; family: string; stack: string; weights: readonly [number, number]; sha256: string }`
  - `CURATED: readonly CuratedFont[]`, in this order:

    | id | label / family | stack | weights | google/fonts path |
    |---|---|---|---|---|
    | `inter` | Inter | `"Inter", system-ui, sans-serif` | 100–900 | `ofl/inter/Inter[opsz,wght].ttf` |
    | `montserrat` | Montserrat | `"Montserrat", system-ui, sans-serif` | 100–900 | `ofl/montserrat/Montserrat[wght].ttf` |
    | `playfair-display` | Playfair Display | `"Playfair Display", Georgia, serif` | 400–900 | `ofl/playfairdisplay/PlayfairDisplay[wght].ttf` |
    | `oswald` | Oswald | `"Oswald", "Arial Narrow", sans-serif` | 200–700 | `ofl/oswald/Oswald[wght].ttf` |
    | `jetbrains-mono` | JetBrains Mono | `"JetBrains Mono", ui-monospace, monospace` | 100–800 | `ofl/jetbrainsmono/JetBrainsMono[wght].ttf` |
    | `noto-sans-jp` | Noto Sans JP | `"Noto Sans JP", "Hiragino Sans", sans-serif` | 100–900 | `ofl/notosansjp/NotoSansJP[wght].ttf` |

  - `fontFile(f: CuratedFont): URL`, which returns `` new URL(`./files/${f.id}.ttf`, import.meta.url) ``.
  - `licenceFile(f: CuratedFont): URL`, which returns `` new URL(`./files/${f.id}.OFL.txt`, import.meta.url) ``. Vite turns both into hashed assets.
  - `curatedByStack(stack: string): CuratedFont | undefined`.

- [ ] **Step 1: Download the files.** The owner approved this in the brief; if the brief doesn't say so, stop and ask.
  - Pin the commit with `git ls-remote https://github.com/google/fonts refs/heads/main`. Write the SHA as a comment at the top of `catalogue.ts`.
  - For each row, run:

    ```bash
    curl -fL -o "src/fonts/files/<id>.ttf" "https://raw.githubusercontent.com/google/fonts/<sha>/<path, with [ ] as %5B %5D>"
    curl -fL -o "src/fonts/files/<id>.OFL.txt" "https://raw.githubusercontent.com/google/fonts/<sha>/<dir>/OFL.txt"
    ```

  - Read each `<dir>/METADATA.pb` at that commit and confirm the `wght` axis range matches the table. If a path is missing or a range differs, rule on it in the ledger and use what the repo has.
  - Record `shasum -a 256` for each `.ttf` as its `sha256`, and the sizes in the ledger.
- [ ] **Step 2: Write the failing tests** in `src/fonts/catalogue.test.ts`. They read files with `readFileSync(fileURLToPath(fontFile(f)))` and inspect them with harfbuzzjs's main API (`import * as hb from 'harfbuzzjs'`; `new hb.Face(new hb.Blob(bytes.buffer))`).
  - `each file matches its sha256`.
  - `each font's wght axis is its catalogue range`: `face.getAxisInfos().wght` has `min` and `max` equal to `weights`.
  - `each font covers printable ASCII`: `collectUnicodes()` includes 0x20–0x7E. For `noto-sans-jp`, it also includes 渋 (U+6E0B), 谷 (U+8C37) and ¥ (U+00A5).
  - `each font has its licence and no reserved name`:
    - the licence includes `SIL OPEN FONT LICENSE Version 1.1`;
    - every name in a `with Reserved Font Name "…"` or `'…'` clause of the header (the text before `This Font Software is licensed`) is absent from `family`.
  - `every stack ends in a generic family`: the last item is one of `sans-serif`, `serif` or `monospace`. The stack starts with `JSON.stringify(family)`.
  - `ids are unique and file-safe`: `/^[a-z0-9-]+$/`.
- [ ] **Step 3: Run** `npx vitest run src/fonts`. Expected: FAIL (`catalogue.ts` is missing).
- [ ] **Step 4: Implement** `catalogue.ts` per the Interfaces.
- [ ] **Step 5: Run** `npx vitest run src/fonts && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 6: Commit** `feat(fonts): curated OFL fonts and their catalogue`, adding `package.json`, `package-lock.json` and `src/fonts/`.

### Task 2: The subsetter

**Files:**
- Create: `src/fonts/subset.ts`
- Test: `src/fonts/subset.test.ts` (node). The wasm is `readFileSync('node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm')`.

**Interfaces:**
- Consumes: `CURATED` and `fontFile` (Task 1, for test inputs).
- Produces (`src/fonts/subset.ts`):
  - `class FontError extends Error`, with `name = 'FontError'`.
  - `type Subset = (font: Uint8Array, text: string) => Uint8Array`
  - `createSubset(wasm: BufferSource): Promise<Subset>`. It instantiates the module with no imports and calls `exports._initialize()` once. Each call to the returned function then works through harfbuzz's C API:

    ```
    malloc → copy font in → hb_blob_create(ptr, len, 2 /* writable */, 0, 0) → hb_face_create(blob, 0)
    hb_subset_input_create_or_fail → hb_set_add for every code point of text into hb_subset_input_unicode_set(input)
    hb_subset_or_fail(face, input) → hb_face_reference_blob → hb_blob_get_data(b, 0) / hb_blob_get_length(b) → copy out
    destroy every blob, face and input; free(ptr)
    ```

    - Take a new `new Uint8Array(exports.memory.buffer)` after every call that can allocate, because growth detaches the old view.
    - A null result or a zero-length blob throws `FontError('not a font HarfBuzz can subset')`.
    - Free everything in a `finally`, so an error doesn't leak memory.

- [ ] **Step 1: Write the failing tests:**
  - `keeps the characters asked for`: `collectUnicodes(subset(inter, 'Hello'))` includes H, e, l and o, and not Z. The output is under 1/10 of the input's size.
  - `keeps the weight axis`: the output's `getAxisInfos().wght` is still 100–900.
  - `characters the font lacks are skipped`: `subset(inter, 'A😀渋')` succeeds and includes A but not U+1F600.
  - `one instance subsets many fonts`: in a row on one `Subset`, it runs noto-sans-jp `'渋谷'`, inter `'A'`, noto-sans-jp `'今だけ'`. Each result has its own characters.
  - `bytes that are not a font throw`: `subset(new Uint8Array([1, 2, 3]), 'A')` throws `FontError` with that message. The next call on the same instance still works.
- [ ] **Step 2: Run** `npx vitest run src/fonts/subset`. Expected: FAIL.
- [ ] **Step 3: Implement** `createSubset`.
- [ ] **Step 4: Run** `npx vitest run src/fonts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fonts): subset fonts with harfbuzz in the browser`.

### Task 3: Weight ranges in the creative and the Stage

**Files:**
- Modify: `src/creative/creative.ts` (`fonts` type and `parseCreative`), `src/runtime/stage.ts:61`.
- Test: `src/creative/creative.test.ts`, `src/runtime/stage.test.ts`.

**Interfaces:**
- Produces:
  - `Creative.fonts: { family: string; src: string; weights?: [number, number] }[]`.
  - `parseCreative` rejects bad weights with the error `fonts[<i>].weights: must be [min, max] with 1 ≤ min ≤ max ≤ 1000`.
  - The Stage writes `@font-face{font-family:…;src:url(…);font-weight:<min> <max>}`. Without `weights`, it writes exactly what it writes today.

- [ ] **Step 1: Write the failing tests.**
  - In `creative.test.ts`'s `rejects` table:
    - `weights: [900, 100]`, `[0, 400]`, `[100]`, `[100, NaN]` → `/fonts\[0\]\.weights/`;
    - `[100, 900]` parses.
  - In `stage.test.ts`:
    - `a font's weight range reaches @font-face`: `{ family: 'Inter', src: 'assets/font-inter-0a1b2c3d.ttf', weights: [100, 900] }` gives CSS containing `font-weight:100 900`.
    - The existing `fonts become @font-face` keeps passing unchanged.
- [ ] **Step 2: Run** `npx vitest run src/creative src/runtime`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS, including `runtime-size`, still ≤ 12288 B gzip.
- [ ] **Step 5: Commit** `feat(runtime): font weight ranges in @font-face`.

### Task 4: Fonts in the export

**Files:**
- Create: `src/fonts/export-fonts.ts`
- Modify:
  - `src/export/export.ts`: `ExportInput`, file writing and README;
  - `vite.config.ts`: `TYPES` gets `'.ttf': 'font/ttf'`.
- Test: `src/fonts/export-fonts.test.ts` (node), `src/export/export.test.ts`.

**Interfaces:**
- Consumes: `CURATED`, `curatedByStack`, `fontFile` and `licenceFile` (Task 1); `Subset` and `FontError` (Task 2); `Creative`, `Tag`; `crc32` (`src/export/zip.ts`).
- Produces (`src/fonts/export-fonts.ts`):
  - `usedFonts(c: Creative): CuratedFont[]`. These are the curated fonts whose `stack` equals some text, marquee or card `text` style's `family`, in `CURATED` order and each once.
  - `fontText(c: Creative, f: CuratedFont, tags: Tag[]): string`. It is the concatenation of:
    - every string the font styles: text, marquee text, card question, choices and skip;
    - every value of every tag's `variables`;
    - U+0020–U+007E.
  - `type ExportFont = { id: string; family: string; weights: readonly [number, number]; bytes: Uint8Array; licence: string }`
  - `prepareFonts(c: Creative, tags: Tag[], deps: { load: (url: URL) => Promise<Uint8Array>; subset: Subset }): Promise<ExportFont[]>`.
    - It loads `fontFile` and `licenceFile` and subsets with `fontText`.
    - Any failure becomes `FontError(`font ${f.label}: ${message}`)`.
- Produces (`export.ts`): `ExportInput.fonts?: ExportFont[]`. For each font, `exportBundle`:
  - writes `assets/font-<id>-<crc32 of bytes, 8 lower-case hex>.ttf`;
  - writes the licence at `assets/font-<id>.OFL.txt`;
  - appends `{ family, src: <that path>, weights: [...weights] }` to the creative's `fonts` before writing `overlay.html`.
  - The README gains these lines after the CORS line:
    - `Fonts (SIL Open Font License 1.1, each licence is next to its font):`
    - `- <family>: assets/font-<id>-<hash>.ttf`, one line per font;
    - `Serve .ttf as font/ttf.`

- [ ] **Step 1: Write the failing tests.**
  - `usedFonts`:
    - a creative using only system stacks → `[]`;
    - two layers in Inter and one marquee in Oswald → `[inter, oswald]`;
    - an image or box layer never counts.
  - `fontText`, with an Inter text layer `今だけ {price}`, an Inter card (question `Q?`, choices `はい`/`いいえ`, skip `Skip`), a marquee in the system stack with `ü`, and a tag `{ price: '¥980', store: '渋谷' }`. The result includes 今, ¥, 渋, は and every char 0x20–0x7E, and not ü.
  - `prepareFonts`, with a fake `subset` that records `(font.length, text)` and a fake `load`:
    - there is one subset call per used font;
    - `licence` is the loaded text;
    - `load` rejecting `new Error('HTTP 404')` gives `FontError` `font Inter: HTTP 404`.
  - `a tag's variable value is in the real subset`: the real `createSubset` and real files, through `prepareFonts`. A Noto Sans JP text layer `今だけ {store}` with tag `store = 渋谷` gives bytes whose `collectUnicodes()` includes 渋 and 谷.
  - In `export.test.ts`:
    - `exportBundle writes the subset, its licence and its face`:
      - the map has `assets/font-inter-<8 hex>.ttf` with the given bytes, and `assets/font-inter.OFL.txt`;
      - the creative JSON in `overlay.html` has `fonts: [{ family: 'Inter', src: 'assets/font-inter-….ttf', weights: [100, 900] }]`;
      - the README lists it.
    - `the file name follows the subset's bytes`: two exports with different `bytes` give different names, and the same bytes give the same name.
    - Without `fonts`, every existing export test passes unchanged.
- [ ] **Step 2: Run** `npx vitest run src/fonts src/export`. Expected: FAIL.
- [ ] **Step 3: Implement** `export-fonts.ts` and the `exportBundle` change.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(export): subset curated fonts into the bundle with their licences`.

### Task 5: The editor: font menu, canvas and export

**Files:**
- Modify:
  - `src/editor/properties.ts:16`: `FAMILIES` adds `CURATED.map(f => [f.stack, f.label])` after the three system stacks.
  - `src/editor/canvas.ts`: `shownCreative`.
  - `src/editor/app.ts`: `AppDeps`, `exportZip` and the export button.
- Test: `src/editor/canvas.test.ts`, `src/editor/app.test.ts`.

**Interfaces:**
- Consumes: Task 1 (`CURATED`, `fontFile`), Task 2 (`createSubset`, `Subset`), Task 4 (`usedFonts`, `prepareFonts`, `ExportInput.fonts`); `readZip` (`src/export/zip-fixture.ts`).
- Produces:
  - `shownCreative(c, assetUrl, fontUrl: (f: CuratedFont) => string = f => fontFile(f).href)`. It appends `{ family, src: fontUrl(f), weights }` for each of `usedFonts(c)` whose family isn't already in `c.fonts`.
  - `AppDeps` gains two fields:
    - `loadFont?: (url: URL) => Promise<Uint8Array>`. The default is `fetch`; a response that isn't ok throws `HTTP <status>`.
    - `subset?: () => Promise<Subset>`. The default loads `import wasmUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url'` with `fetch`, then calls `createSubset`. The result is memoised, and a failed load is not memoised.
  - `exportZip` becomes async:
    - It sets an `exporting` flag and redraws. While the flag is set, the button is disabled and reads `Exporting…`, and a second click does nothing.
    - It awaits `prepareFonts(p.creative, p.tags, { load, subset })`, then calls `exportBundle({ …, fonts })`, `zip` and `download`.
    - Any error shows `Export failed: <message>` and nothing downloads.
    - The flag is cleared in a `finally`.

- [ ] **Step 1: Write the failing tests.**
  - `canvas.test.ts`, `the canvas shows a curated font from the editor's files`:
    - `shownCreative` on a creative with an Inter text layer has `fonts` containing `{ family: 'Inter', src: fontFile(inter).href, weights: [100, 900] }`;
    - a creative already listing `Inter` in `fonts` gets no second entry.
  - `app.test.ts`:
    - `the font menu offers the curated fonts`: `[data-field="family"]` has options labelled `Inter` and `Noto Sans JP`. Choosing `Noto Sans JP` commits family `"Noto Sans JP", "Hiragino Sans", sans-serif`.
    - `export subsets the fonts the creative uses`:
      - setup: an Inter text layer, a tag and a base URL; `subset` returns `new Uint8Array([7, 7, 7])`; `loadFont` returns the bytes of `'licence'`.
      - result: `readZip` of the download has an `assets/font-inter-*.ttf` whose bytes are `[7, 7, 7]`, plus `assets/font-inter.OFL.txt`.
    - `a font that can't be loaded fails the export`: `loadFont` rejects with `new Error('HTTP 404')`. The alert reads `Export failed: font Inter: HTTP 404 ×`, there is no download, and the button is enabled again.
    - `export runs once at a time`: with `subset` pending, two clicks leave the button disabled with text `Exporting…`. Resolving it gives exactly one download.
    - `no curated font, no subsetter`: a system-stack-only project exports without calling `subset`.
- [ ] **Step 2: Run** `npx vitest run src/editor`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build`. Expected: PASS, clean, and exit 0. `dist/assets/` holds a `harfbuzz-subset-*.wasm` and the six `.ttf` files. Check `ls dist/assets | grep -E 'wasm|ttf'`.
- [ ] **Step 5: Commit** `feat(editor): curated fonts in the font menu, canvas, preview and export`.

### Task 6: Chrome end to end through IMA

**Files:**
- Modify: `docs/editor-e2e.md`, adding a section "5".

- [ ] **Step 1: Set up the run.**
  - Start `HTTP=1 npx vite --host 127.0.0.1` in the background, and open `http://127.0.0.1:5173/editor/` in a new tab.
  - Make a project with a tag from `http://127.0.0.1:5173/probe/agency-wrapper.xml`, used as the reference.
  - Add an Inter text layer `Now {price}` at weight 800, and a Noto Sans JP text layer `今だけ {store_location}` at weight 400.
  - Set the tag's variables `price = ¥980` and `store_location = 渋谷`.
- [ ] **Step 2: Canvas and preview.** Screenshot the canvas: both layers show in their fonts, distinguishable from system-ui by eye. Then preview: the filled text shows in the fonts.
- [ ] **Step 3: Export.**
  - Set the base URL `http://127.0.0.1:5173/export/` and click Export; the button reads `Exporting…` while it runs.
  - Read the download by its exact path. Record `unzip -l` (both subsets and both licences) and the subset sizes beside the full files'.
  - Run `unzip -o` into `dist/export`.
- [ ] **Step 4: IMA.** Open `probe/index.html?tag=http://127.0.0.1:5173/export/vast/tag-1.xml`.
  - The dev server logs `export /assets/font-inter-….ttf` and `export /assets/font-noto-sans-jp-….ttf`.
  - Screenshot the overlay over the ad, showing `Now ¥980` and `今だけ 渋谷` in the fonts.
- [ ] **Step 5: Record** each step as ✅ or ⚠️ in `docs/editor-e2e.md` section "5", with Chrome and IMA versions. Stop the dev server and close the tabs. Commit `docs(editor): curated fonts end to end through IMA`.
