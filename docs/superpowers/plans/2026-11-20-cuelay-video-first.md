# Cuelay video-first Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Cuelay ad has its own video, click-through, text variables and answer link, exports an `ad.json` that `<cuelay-video src>` plays, keeps VAST tags as an option, and lets a host supply its file chooser and hide tags.

**Architecture:** Three optional project fields carry the ad's settings; `exportBundle` writes `ad.json` from them and the reference video, and writes `overlay.html` and VAST only when there are tags. The editor gets an Ad panel and two generic `AppDeps` hooks. `<cuelay-video>` and its loader move from `probe/` to `src/player/` and build to `dist/cuelay-video.js`.

**Tech Stack:** TypeScript 7, lit-html 3, Vite 8 (lib build for the player), vitest 4 (node and happy-dom).

**Spec:** `docs/superpowers/specs/2026-11-20-cuelay-video-first-design.md`

## Global Constraints

- Nothing in Cuelay's code or docs names or assumes Endcapt; hooks are named for what they do.
- Standalone Cuelay stays as today: the computer's file dialog, local reference videos, images kept in the project, VAST export for projects with tags.
- Every project saved today opens unchanged; project format `version` stays 1; the new fields are optional and absent when empty.
- `npm run typecheck` and `npm test` pass after every task; `npm run build` passes after Task 5.
- Branch `video-first` (already created, spec committed at 8dbef8b).

## Review Focus

1. A project saved before this change (no `clickThrough`, `variables`, `answers`) opens, and saving it writes none of the new keys. → Task 1 test `old project round-trips without new keys`.
2. A project with tags and no reference video exports exactly the files it exports today (no `ad.json`). → Task 2 test `tags without a video export as today`.
3. A local-file reference: `ad.json` names the file, and the player resolves it next to `ad.json`. → Task 2 test `a local video is named by file`, Task 5 test `relative video and srcs resolve against ad.json`.
4. The host's chooser is cancelled (`null`) or fails: nothing changes; a failure is shown. → Task 4 tests `cancelled choice changes nothing`, `failed choice shows the error`.
5. `tags: false` on a project that already has tags: the tags stay in the saved project; the export has no `overlay.html` or `vast/`. → Task 4 test `tags off keeps them in the file, out of the export`.

---

### Task 1: The ad's settings in the project

**Files:**
- Modify: `src/project/project.ts` (type, `parseProject`)
- Create: `src/project/ad.ts`
- Modify: `src/editor/actions.ts` (add `setAd`)
- Modify: `src/vast/write.ts` (`tagAdParameters`)
- Modify: `src/editor/tags.ts` (export the variables parser; `checkTag` callers pass merged variables)
- Test: `src/project/project.test.ts`, `src/project/ad.test.ts`, `src/editor/actions.test.ts`

**Interfaces:**
- Produces:
  - `Project` gains `clickThrough?: string; variables?: Record<string, string>; answers?: string`.
  - `export type AdSettings = Pick<Project, 'clickThrough' | 'variables' | 'answers'>` in `project.ts`.
  - `adParameters(a: AdSettings): AdParameters` in `src/project/ad.ts`: `{ vars?, answers? }`, each only when set.
  - `tagAdParameters(tag: Tag, ad: AdSettings = {}): AdParameters`: `vars` = `{ ...ad.variables, ...tag.variables }` (omitted when empty), `answers` = `tag.answers ?? ad.answers`, `skipOffset` as now.
  - `tagVariables(tag: Tag, ad: AdSettings): Record<string, string>` in `src/project/ad.ts` (the same merge), used by every `checkTag(…, variables)` caller.
  - `setAd(p: Project, change: Partial<Record<'clickThrough' | 'answers', string>> & { variables?: Record<string, string> }): Project | { error: string }` in `actions.ts`: `''` or `{}` removes the field; errors `'Click-through: must be an http(s) URL'`, `` `Answer link: ${answerLinkProblem(s)}` ``, `` `Text variables: "${name}" is not a variable name` `` (names must match `NAME`, the tag's rule and wording).
  - `parseVariableLines(text: string): Record<string, string> | { error: string }` exported from `tags.ts`, the existing `name = value` parser lifted out of the tag panel (same `Line N: write name = value` error); the tag panel uses it.

- [ ] **Step 1: Write the failing tests**

```ts
// project.test.ts
test('old project round-trips without new keys', () => {
  const text = serializeProject(emptyProject());
  const back = JSON.parse(serializeProject(parseProject(text)));
  for (const k of ['clickThrough', 'variables', 'answers']) expect(k in back).toBe(false);
});
test('the ad settings parse and round-trip', () => {
  const p = { ...emptyProject(), clickThrough: 'https://brand.example/', variables: { price: '¥980' }, answers: 'https://a.example/?c={card}&x={choice}' };
  expect(parseProject(serializeProject(p))).toEqual(p);
});
test('bad ad settings are refused by name', () => {
  const bad = (extra: object) => () => parseProject(JSON.stringify({ ...JSON.parse(serializeProject(emptyProject())), ...extra }));
  expect(bad({ clickThrough: 'javascript:x' })).toThrow(/^clickThrough: /);
  expect(bad({ answers: 'https://a.example/' })).toThrow(/^answers: .*\{choice\}/);
  expect(bad({ variables: { 'no-dash': 'x' } })).toThrow(/^variables/);
});
// ad.test.ts
test('a tag overrides the ad', () => {
  const ad = { variables: { price: '¥980', shop: 'A' }, answers: 'https://a.example/{choice}' };
  const tag = { ...someTag, variables: { price: '¥1,080' } };
  expect(tagAdParameters(tag, ad)).toMatchObject({ vars: { price: '¥1,080', shop: 'A' }, answers: ad.answers });
  expect(adParameters({})).toEqual({});
});
// actions.test.ts
test('setAd sets, clears and refuses', () => {
  const p = setAd(emptyProject(), { clickThrough: 'https://b.example/' }) as Project;
  expect(p.clickThrough).toBe('https://b.example/');
  expect('clickThrough' in (setAd(p, { clickThrough: '' }) as Project)).toBe(false);
  expect(setAd(p, { clickThrough: 'ftp://x' })).toEqual({ error: 'Click-through: must be an http(s) URL' });
});
```
(`someTag`: build one the way `tags.test.ts` does.)

- [ ] **Step 2: Run them, see them fail**

Run: `npx vitest run src/project src/editor/actions.test.ts`
Expected: FAIL (`adParameters`, `setAd` not defined; fields not parsed).

- [ ] **Step 3: Implement** the fields in `parseProject` (validated like a tag's: `isHttpUrl`, `answerLinkProblem`, `NAME`; absent stays absent), `src/project/ad.ts`, `setAd`, the `tagAdParameters` merge, `parseVariableLines`, and pass `tagVariables(tag, p)` wherever `checkTag` is called (tag list count and tag panel).

- [ ] **Step 4: Run the tests, then all**

Run: `npx vitest run src/project src/editor/actions.test.ts src/editor/tags.test.ts && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/project src/editor/actions.ts src/editor/actions.test.ts src/vast/write.ts src/editor/tags.ts
git commit -m "feat(project): the ad's own click-through, text variables and answer link; a tag's override them"
```

---

### Task 2: `ad.json` in the export

**Files:**
- Modify: `src/export/export.ts`
- Modify: `src/editor/app.ts` (`exportZip` passes the ad; the Export button's rule)
- Test: `src/export/export.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `AdSettings`, `adParameters` (Task 1).
- Produces:
  - `ExportInput` gains `ad?: AdSettings & { video?: string }` — `video` is the reference's `url`, else its `name`; absent with no reference.
  - The file `ad.json`: `{ "video": string, "creative": Creative, "clickThrough"?: string, "adParameters": string }` (`adParameters` is `JSON.stringify(adParameters(ad))`), written whenever `ad.video` is set. Its `creative` is the same one `overlay.html` gets (fonts appended, srcs as `assets/…` or http(s)).
  - `overlay.html` and `vast/<id>.xml` only when `tags.length`; `checkBase` only then.
  - Errors: no video and no tags → `ExportError('video: pick the ad\'s video, or add a tag')`; an ad QR layer with no URL and no tags → `` `QR "${layer.name}" has no URL: give the layer a click URL or the ad a click-through` ``; a bad `ad.clickThrough` / `ad.answers` → `clickThrough: …` / `answers: …`.
  - `README.txt` starts, when `ad.json` is written: `Play the ad with Cuelay's player (dist/cuelay-video.js from Cuelay's build):` / `<script src="cuelay-video.js"></script>` / `<cuelay-video src="<where ad.json is served>"></cuelay-video>`, then, for a local video, `` `Copy ${name} next to ad.json.` ``. The VAST section follows only with tags, as today.
  - Editor: Export is disabled when the project has no reference and no tags (title `Pick a video or add a tag to export`), and, standalone, when it has tags and no base URL (as today). The menu note "Add a tag first…" is removed.

- [ ] **Step 1: Write the failing tests** (`export.test.ts`):
  - `ad.json without tags`: input with `ad: { video: 'https://cdn.example/a.mp4', clickThrough: 'https://b.example/', variables: { price: '¥980' } }`, `tags: []`, `baseUrl: ''` → files are exactly `ad.json`, `README.txt` and the assets; `JSON.parse(ad.json)` has that video and click-through and `JSON.parse(adParameters).vars.price === '¥980'`; no `overlay.html`.
  - `tags without a video export as today`: an existing tags fixture with `ad` absent → the same file names as before this change, no `ad.json`.
  - `both`: a video and a tag → `ad.json`, `overlay.html`, `vast/<id>.xml`.
  - `a local video is named by file`: `ad: { video: 'cafe.mp4' }` → `ad.json.video === 'cafe.mp4'` and README has `Copy cafe.mp4 next to ad.json.`
  - `nothing to play`: no video, no tags → throws `video: pick the ad's video, or add a tag`.
  - `app.test.ts`, `export is off with neither video nor tags`: the export button is disabled with that title on an empty project.

- [ ] **Step 2: Run, see them fail** — `npx vitest run src/export/export.test.ts src/editor/app.test.ts` → FAIL.

- [ ] **Step 3: Implement** in `exportBundle` and `exportZip` (`ad: { clickThrough, variables, answers } of the project, video: reference?.url ?? reference?.name }`).

- [ ] **Step 4: Run** `npx vitest run src/export src/editor/app.test.ts && npm run typecheck && npm test` → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(export): ad.json for <cuelay-video>; overlay.html and VAST only with tags"`

---

### Task 3: The Ad panel, and the preview without a tag

**Files:**
- Create: `src/editor/ad-panel.ts`
- Modify: `src/editor/properties.ts` (nothing selected → the Ad panel), `src/editor/app.ts` (preview params)
- Test: `src/editor/panels.test.ts`, `src/editor/preview.test.ts` or `app.test.ts`

**Interfaces:**
- Consumes: `setAd`, `parseVariableLines`, `adParameters` (Task 1).
- Produces: `adPanel(p: Project, on: PanelEvents): TemplateResult` — heading `Ad`, fields with `data-field` `ad-click` (url input, placeholder `https://…`), `ad-variables` (textarea, label `Text variables, one name = value per line`), `ad-answers` (url input, the tag panel's placeholder and hint); each commits through `setAd` and shows its error the way the tag panel does. Shown by `properties` when no layer and no event is selected (replacing `Select a layer to edit it.`; update the two `panels.test.ts` expectations).
- The preview with no tag in view runs with `adParameters: JSON.stringify(adParameters(p))` and `clickThrough: p.clickThrough`.

- [ ] **Step 1: Failing tests**: `the Ad panel edits the ad` (type a click-through, a variables line, an answer link; the store has them; a bad line shows `Line 1: write name = value` and changes nothing); `the preview without a tag uses the ad's settings` (the mounted preview receives the ad's `vars` and click-through).
- [ ] **Step 2: Run** `npx vitest run src/editor/panels.test.ts src/editor/app.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(editor): an Ad panel for the ad's click-through, variables and answer link; the preview uses them"`

---

### Task 4: Host hooks `chooseFile` and `tags`

**Files:**
- Modify: `src/editor/app.ts`
- Modify: `README.md` ("Embedding the editor": two hooks)
- Test: `src/editor/app.test.ts`

**Interfaces:**
- Produces (exported from `app.ts`):
  - `export type Chosen = { url: string; name: string; width: number; height: number; duration?: number }`
  - `AppDeps.chooseFile?: (kind: 'video' | 'image') => Promise<Chosen | null>` — when set: **Pick a video file…** (menu and start card) calls `chooseFile('video')` and commits the reference `{ name, url, width, height, duration }` (no `duration` → error `` `${name}: the video's length is unknown` ``); the add-image button and an image layer's Replace call `chooseFile('image')` and use `url` as the layer's `src` (sized as `placeImage` sizes, no asset added); the `reference-url` and `start-reference-url` fields are not rendered; dropping an image or video shows `Use the Video menu or the image button to add files.` and changes nothing (`.cuelay` drops unchanged). `null` changes nothing and shows nothing; a rejection shows its message.
  - `AppDeps.tags?: boolean` — `false`: the Tags list, **Add tag** and the tag panel are not rendered, no tag is ever in view, and `exportBundle` gets `tags: []`; `p.tags` is untouched.

- [ ] **Step 1: Failing tests** (`app.test.ts`): `chosen video becomes the reference` (store reference equals the `Chosen` with its url; no `reference-url` field in the DOM); `chosen image is a layer by url` (layer `src` is the url, `assets` unchanged); `cancelled choice changes nothing` (`store.version` unchanged, no error); `failed choice shows the error`; `dropping a video with a chooser is refused` (message above); `tags off keeps them in the file, out of the export` (mount with `tags: false`, a project with one tag and a reference, `exportTo` capturing files: no `.tags` list, saved text still has the tag, files have `ad.json` and no `overlay.html`/`vast/`).
- [ ] **Step 2: Run** `npx vitest run src/editor/app.test.ts` → FAIL.
- [ ] **Step 3: Implement**; add both hooks to README's "Embedding the editor", one line each, in its style.
- [ ] **Step 4: Run** `npx vitest run src/editor && npm run typecheck && npm test` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(editor): chooseFile and tags hooks for a host page"`

---

### Task 5: `<cuelay-video src="…/ad.json">`, built as `dist/cuelay-video.js`

**Files:**
- Move: `probe/cuelay-video.ts` → `src/player/cuelay-video.ts`, `probe/slot.ts` → `src/player/slot.ts`, and their tests (`git mv`); update every import (`probe/*.ts`, `probe/*.html`, tests) and the comments in `src/editor/preview.ts` and `docs/how-it-works.md` that name the old paths.
- Create: `vite.player.config.ts`
- Modify: `package.json` (`build`), `README.md` (one paragraph: playing `ad.json`)
- Test: `src/player/slot.test.ts`, `src/player/cuelay-video.test.ts`

**Interfaces:**
- Consumes: the `ad.json` shape (Task 2).
- Produces:
  - `loadAdJson(url: string, fetchFn: typeof fetch = fetch): Promise<Ad>` in `src/player/slot.ts`: fetches the JSON, resolves `video`, every image layer `src` and every font `src` against `url` (absolute ones unchanged), then `checkAd`.
  - `<cuelay-video src="…">` plays `loadAdJson(src)`; precedence `slot`, then `tag`, then `src`; none → `ad not shown: no src, tag or slot attribute`.
  - `vite.player.config.ts`: lib build, entry `src/player/cuelay-video.ts`, format `iife`, output `dist/cuelay-video.js`, `emptyOutDir: false`, plugins `cuelayPlugins()`; `"build": "vite build && vite build -c vite.player.config.ts"`.

- [ ] **Step 1: Failing tests**: `relative video and srcs resolve against ad.json` (`loadAdJson('https://cdn.example/ads/x/ad.json', stub)` with `video: 'cafe.mp4'`, an image `assets/a.png`, a font `assets/f.ttf` → `https://cdn.example/ads/x/cafe.mp4`, `…/x/assets/a.png`, `…/x/assets/f.ttf`; an absolute image src unchanged); `a bad ad.json is refused` (no video → rejects like `checkAd`); `cuelay-video plays src` (happy-dom, stubbed fetch: the element's `<video>` gets the resolved URL).
- [ ] **Step 2: Run** `npx vitest run src/player` → FAIL (after the move, before `loadAdJson`).
- [ ] **Step 3: Implement**; then `npm run build` and confirm `dist/cuelay-video.js` exists and the probe pages still build.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build` → PASS; `ls dist/cuelay-video.js`.
- [ ] **Step 5: Commit** — `git commit -m "feat(player): <cuelay-video src> plays an exported ad.json; the player moves to src/player and builds to dist/cuelay-video.js"`
