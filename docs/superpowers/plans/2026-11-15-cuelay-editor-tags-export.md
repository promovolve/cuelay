# Cuelay Editor: Tags, Text Variables and Export (plan 4c) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the editor, the designer sets up tags from agency VAST URLs (or pasted XML), sees their checks and measurement, gives each tag its own text variables, and exports the static bundle as one zip.

**Architecture:** Most of the export path already exists (plan 3):
- `snapshot()` follows wrappers into a `Snapshot`.
- `writeVast()` writes one Inline VAST per tag.
- `exportBundle()` returns the bundle as a path → content map.

This plan adds:
- **Text variables.** They are created in the editor, carried in each tag's AdParameters, and filled by the runtime as text.
- **A zip writer.** Store-only, with no dependency.
- **Tag actions.** Each one keeps the project valid.
- **A tags list and tag panel.**
- **An Export button.**

**Tech Stack:** TypeScript, Vite, `lit-html`, vitest with happy-dom or jsdom. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md`:
- §5.2: Tag, Text variables, base URL
- §6.4: snapshot, export, checks, paste fallback
- §9: a reference video from a VAST

## Global Constraints

- **Static only.** Everything Cuelay produces must be servable as static files from any CDN the user chooses. No server code.
- **No new dependencies.** A PreToolUse hook enforces a 30-day npm cooldown.
- **Runtime limits.** The runtime and the protocol stay plain TS with zero dependencies. The runtime stays ≤ 12 KB gzip (`src/runtime/runtime-size.test.ts`).
- **Editor.** Uses `lit-html` templates, no Shadow DOM, and one store. One gesture is one undo step (`store.commit`).
- **Creative strings and variable values are never parsed as HTML.** They are shown through `textContent` and lit text or `.value` bindings.
- **Text variables** fill `{name}` in text, marquee and card strings, "always as text, never as markup. Plain names only." The editor "warns when a tag lacks a variable the creative uses".
- **Checks.** They **warn** on a different duration or aspect, flag items beyond the video's end, and **reject** a VAST with no usable Inline linear ad. Checks never block export.
- **Agency URLs.** They are kept verbatim with their macros: "macros such as `[CACHEBUSTING]` left in place for the player to fill".
- **Fetch failure.** "If the browser fetch is blocked (CORS), the user can paste the VAST XML instead."
- **Base URL.** It "is baked into every exported VAST, so it is chosen once".
- **Test files and `node:fs`.** A test that needs `node:fs` or a child process lives in `scripts/`, which is not type-checked; `src` carries no Node types.
- **No new browser dialogs.** No `alert`, `confirm` or `prompt`; refusals go to the error banner or to the field.

## Review Focus

1. **Variable names that are `Object.prototype` keys** (`{toString}`, `{__proto__}`, `{constructor}`), in creative text or as a tag's names. When the tag has no such variable they stay as written, and nothing crashes or reaches a prototype. Pinned in Task 1 (`prototype names are ordinary names`).
2. **A wrapper chain whose inner level is blocked by CORS.** Pasting that level's XML resumes the chain and keeps the outer levels' measurement, so the wrapper's impressions are still in the export. Pinned in Task 4 (`a blocked fetch names its URL…`) and Task 5 (`a blocked fetch asks for the XML…`).
3. **Markup or `]]>` in a variable value or in names.** It stays text in the overlay and survives intact in the VAST's AdParameters. Pinned in Task 1 (`fills {name}…`) and Task 2 (`a tag's variables go into AdParameters…`).
4. **A tag edit that would make the project unopenable.** This covers a bad or duplicate file name, a `javascript:` click-through and a bad variable name. The edit is refused with the reason, and the saved file always reopens. Pinned in Task 4 (`updateTag refuses…`, `every tag action leaves a project that reopens`).
5. **A re-sync that fails** (the agency URL now 404s or is no-fill). The tag and its old snapshot stay as they were, and the reason is shown. Pinned in Task 5 (`a failed re-sync keeps the old snapshot`).

---

### Task 1: Text variables in the runtime

**Files:**
- Create: `src/creative/variables.ts`, `src/creative/variables.test.ts`
- Modify: `src/creative/ad-parameters.ts` (+ its test), `src/runtime/overlay.ts:101-112` (init)
- Test: `src/runtime/overlay.test.ts`

**Interfaces:**
- Produces:
  - `NAME: RegExp`: `/^[A-Za-z_][A-Za-z0-9_]*$/`.
  - `usedVariables(c: Creative): string[]`: unique and sorted.
  - `fillVariables(c: Creative, vars: Record<string, string>): Creative`: returns a new creative and does not change `c`. Layers without text are shared, not copied.
  - `AdParameters.vars?: Record<string, string>`.
- **Where `{name}` is filled:**
  - `text.text`
  - `marquee.text`
  - `card.question`
  - each of `card.choices`
  - `card.skip`
- **How it is filled:**
  - One pass, so a value containing `{other}` is not filled again.
  - A name with no own value (`Object.hasOwn`) stays as written.
  - A brace that doesn't enclose a plain name is literal.

- [ ] **Step 1: Write the failing tests** (build layers with `fixture()` from `src/creative/fixture.ts`)

```ts
test('fills {name} in text, marquee and card strings, once, as text', () => {
  // text 'Visit {store_location}', marquee 'Now {price}!', card question '{q}?', choices ['{a}', 'No'], skip '{skip}'
  const f = fillVariables(c, { store_location: 'Shibuya', price: '<b>¥980</b> ]]>', q: 'Hungry', a: 'Yes {price}', skip: 'Later' });
  expect(strings(f)).toEqual(['Visit Shibuya', 'Now <b>¥980</b> ]]>!', 'Hungry?', 'Yes {price}', 'No', 'Later']);
  expect(strings(c)[0]).toBe('Visit {store_location}'); // the input is unchanged
});
test('a missing variable and a brace that is not a name stay as written', () => {
  expect(strings(fillVariables(textOnly('{price} {not a name} {} {9x} {a-b}'), {}))).toEqual(['{price} {not a name} {} {9x} {a-b}']);
});
test('prototype names are ordinary names', () => {
  expect(strings(fillVariables(textOnly('{toString} {__proto__} {constructor}'), {}))).toEqual(['{toString} {__proto__} {constructor}']);
  expect(strings(fillVariables(textOnly('{__proto__}'), JSON.parse('{"__proto__":"x"}')))).toEqual(['x']);
});
test('usedVariables lists each name once, sorted', () => {
  expect(usedVariables(c)).toEqual(['a', 'price', 'q', 'skip', 'store_location']);
});
// ad-parameters.test.ts
test('vars: plain names with string values; anything else is dropped', () => {
  expect(parseAdParameters('{"skipOffset":5,"vars":{"price":"¥980","bad name":"x","n":3}}')).toEqual({ skipOffset: 5, vars: { price: '¥980' } });
  expect(parseAdParameters('{"vars":[1]}')).toEqual({});
  expect(parseAdParameters('{"vars":"x"}')).toEqual({});
  expect(Object.hasOwn(parseAdParameters('{"vars":{"__proto__":"x"}}').vars!, '__proto__')).toBe(true);
});
// overlay.test.ts, with its existing FakePlayer set-up
test("the tag's variables fill the overlay's text", async () => {
  // a text layer 'Now {price}'; init with adParameters '{"vars":{"price":"<i>¥980</i>"}}'
  expect(root.textContent).toContain('Now <i>¥980</i>');
  expect(root.querySelector('i')).toBeNull();
  // and with adParameters '{}': 'Now {price}'
});
```

- [ ] **Step 2: Run** `npx vitest run src/creative src/runtime/overlay.test.ts`. Expected: FAIL (`fillVariables` is not exported; `vars` is missing).
- [ ] **Step 3: Implement** `variables.ts`. In `parseAdParameters`, build `vars` with `Object.fromEntries`, which creates own properties. That way `__proto__` is an own data property and never a prototype. Keep `vars` only when the result has at least one entry.
- [ ] **Step 4: Update `overlay.ts` init.** Parse the AdParameters once, before the skip check. Then build the Stage from `fillVariables(parseCreative(opts.read()), params.vars ?? {})`. The skip offset still comes from `params.skipOffset`.
- [ ] **Step 5: Run** `npx vitest run src/creative src/runtime`. Expected: PASS, including `runtime-size.test.ts` (≤ 12 KB gzip).
- [ ] **Step 6: Commit** with `feat(runtime): text variables from AdParameters, filled as text`.

### Task 2: Variables on the tag and in the VAST

**Files:**
- Modify: `src/vast/tag.ts` (Tag type, `parseTag`, `checkTag`), `src/vast/write.ts`
- Test: `src/vast/tag.test.ts`, `src/vast/write.test.ts`, `src/project/project.test.ts`

**Interfaces:**
- Consumes: `NAME` and `usedVariables` (Task 1).
- Produces:
  - `Tag.variables?: Record<string, string>`.
  - `tagAdParameters(tag: Tag): AdParameters` in `write.ts`. It includes `skipOffset` when the snapshot has one, and `vars` when the tag has at least one variable. `writeVast` writes `JSON.stringify(tagAdParameters(tag))`.
  - `checkTag(s: Snapshot, c: Creative, variables: Record<string, string> = {}): Check[]`. `Check['code']` gains `'variable'`. There is one check for each name in `usedVariables(c)` that has no own value in `variables`, with the message `` `the creative uses {${name}}; this tag has no value for it` ``.

- [ ] **Step 1: Write the failing tests**

```ts
test("a tag's variables go into AdParameters with the skip offset", () => {
  const xml = writeVast({ ...tag, variables: { price: '¥980 ]]> <x>' } }, o);
  const ad = new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('AdParameters')[0];
  expect(JSON.parse(ad.textContent!)).toEqual({ skipOffset: 5, vars: { price: '¥980 ]]> <x>' } });
});
test('no variables, no vars', () => {
  expect(tagAdParameters({ ...tag, variables: {} })).toEqual({ skipOffset: 5 });
});
test('parseTag: variables', () => {
  expect(parseTag({ ...raw, variables: { price: 'x' } }, 'tags[0]').variables).toEqual({ price: 'x' });
  expect(() => parseTag({ ...raw, variables: { 'bad name': 'x' } }, 'tags[0]')).toThrow('tags[0].variables: "bad name" is not a variable name');
  expect(() => parseTag({ ...raw, variables: { price: 3 } }, 'tags[0]')).toThrow('tags[0].variables.price: must be a string');
  expect(() => parseTag({ ...raw, variables: [] }, 'tags[0]')).toThrow('tags[0].variables: must be an object');
});
test('checkTag warns for each variable the creative uses and the tag lacks', () => {
  // creative text 'Now {price} at {store}'
  expect(checkTag(snap, c, { store: 'Shibuya' }).filter(x => x.code === 'variable'))
    .toEqual([{ code: 'variable', message: 'the creative uses {price}; this tag has no value for it' }]);
});
// project.test.ts
test("a tag's variables survive save and open", () => { /* parseProject(serializeProject(p)) deep-equals p */ });
```

- [ ] **Step 2: Run** `npx vitest run src/vast src/project`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `parseTag`, the variables are optional. When present they must be an object; each key must match `NAME` and each value must be a string.
- [ ] **Step 4: Run** `npx vitest run src/vast src/project`, then `npm test`. Expected: PASS. Existing `checkTag` callers, including `scripts/export-sample.test.ts`, still type-check and run.
- [ ] **Step 5: Commit** with `feat(vast): per-tag text variables in AdParameters; warn on missing ones`.

### Task 3: Zip writer and byte downloads

**Files:**
- Create: `src/export/zip.ts`, `src/export/zip.test.ts`, `src/export/zip-fixture.ts` (test helper: `readZip`), `scripts/zip-check.test.ts`
- Modify: `src/editor/files.ts` (`download`)

**Interfaces:**
- Produces:
  - `crc32(b: Uint8Array): number`.
  - `zip(files: Map<string, string | Uint8Array>, date = new Date()): Uint8Array`, with entries in the map's order:
    - store only (method 0)
    - UTF-8 names (flag bit 11)
    - DOS time from `date`'s local time
    - no data descriptors and no zip64
    - throws `Error('the export is too large for one zip')` past 65,535 entries or 4 GiB
  - `readZip(bytes: Uint8Array): Map<string, Uint8Array>` (test helper). It reads the end-of-central-directory record, walks the central directory, then reads each local header and its data. It throws if a CRC does not match.
  - `download(name: string, data: string | Uint8Array, type = 'application/json'): void`. Existing callers are unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
test('crc32', () => {
  expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
  expect(crc32(new Uint8Array())).toBe(0);
});
test('a zip holds every file, in order, byte for byte', () => {
  const files = new Map<string, string | Uint8Array>([['overlay.html', '<p>é</p>'], ['vast/a.xml', '<VAST/>'], ['assets/x.png', new Uint8Array([0, 255, 7])], ['README.txt', '']]);
  const back = readZip(zip(files, new Date(2026, 10, 15, 12, 30, 10)));
  expect([...back.keys()]).toEqual(['overlay.html', 'vast/a.xml', 'assets/x.png', 'README.txt']);
  expect(new TextDecoder().decode(back.get('overlay.html'))).toBe('<p>é</p>');
  expect([...back.get('assets/x.png')!]).toEqual([0, 255, 7]);
});
// scripts/zip-check.test.ts: skipped when `unzip` is not on PATH
test.skipIf(!hasUnzip)('unzip -t accepts it', () => { /* write to os.tmpdir(); execFileSync('unzip', ['-t', file]) has "No errors detected" */ });
```

- [ ] **Step 2: Run** `npx vitest run src/export/zip.test.ts scripts/zip-check.test.ts`. Expected: FAIL (no `zip.ts`).
- [ ] **Step 3: Implement `zip.ts`.** Use a table-driven CRC-32 (polynomial 0xEDB88320) and a `DataView` over one preallocated buffer. Add a `ponytail:` comment: store only, because images are already compressed and the text is small. Use `CompressionStream('deflate-raw')` if sizes ever matter.
- [ ] **Step 4: Update `files.download`.** Make a Blob from `data` with `type`.
- [ ] **Step 5: Run** the same tests, then `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** with `feat(export): store-only zip writer`.

### Task 4: Tag actions, and the URL a blocked fetch needs

**Files:**
- Modify: `src/vast/snapshot.ts`, `src/export/export.ts` (`checkBase`), `src/editor/actions.ts`
- Test: `src/vast/snapshot.test.ts`, `src/export/export.test.ts`, `src/editor/actions.test.ts`

**Interfaces:**
- Produces:
  - `class FetchError extends VastError { readonly url: string }`. `load()` throws it on a fetch failure, with the message unchanged.
  - `baseUrlProblem(s: string): string | undefined`. It returns `checkBase`'s messages without the `baseUrl: ` prefix, and `checkBase` uses it.
  - `addTag(p: Project, s: Snapshot): { project: Project; id: string }`. The name is `Tag n` and the id is `tag-n` (`nextNumber` over the tags). It has `extraImpressions: []` and no variables.
  - `updateTag(p: Project, id: string, f: (t: Tag) => Tag): Project | { error: string }`. It validates the result with `parseTag`; the error is the problem text after the path's `": "`. Another tag with the same id gives `Another tag already uses the file name vast/<id>.xml`.
  - `deleteTag(p: Project, id: string): Project`.
  - `setBaseUrl(p: Project, url: string): Project | { error: string }`. It accepts `''`, or a URL for which `baseUrlProblem` returns undefined.

- [ ] **Step 1: Write the failing tests**

```ts
test('a blocked fetch names its URL, and pasting it resumes the chain', async () => {
  const fetchText = (url: string) => (url === WRAPPER_URL ? Promise.resolve(WRAPPER) : Promise.reject(new Error('Failed to fetch')));
  const e = await snapshot({ url: WRAPPER_URL }, { fetchText }).catch(x => x);
  expect(e).toBeInstanceOf(FetchError);
  expect(e.url).toBe(INLINE_URL);
  const s = await snapshot({ url: WRAPPER_URL }, { fetchText, pasted: { [INLINE_URL]: INLINE } });
  expect(s.m.impressions).toContain('https://dsp.example/imp'); // the wrapper's, kept
});
test('addTag numbers tags; ids are never reused', () => { /* tag-1, tag-2; delete tag-1; next is tag-3 */ });
test('updateTag refuses what the file could not hold', () => {
  expect(updateTag(p, 'tag-1', t => ({ ...t, id: 'Bad Id' }))).toEqual({ error: 'must be lower-case letters, digits and dashes' });
  expect(updateTag(p, 'tag-1', t => ({ ...t, id: 'tag-2' }))).toEqual({ error: 'Another tag already uses the file name vast/tag-2.xml' });
  expect(updateTag(p, 'tag-1', t => ({ ...t, clickThrough: 'javascript:alert(1)' }))).toEqual({ error: 'must be an http(s) URL' });
  expect(updateTag(p, 'tag-1', t => ({ ...t, variables: { 'a b': 'x' } }))).toEqual({ error: '"a b" is not a variable name' });
});
test('every tag action leaves a project that reopens', () => {
  // addTag, updateTag (name, id, clickThrough, extraImpressions, variables), deleteTag, setBaseUrl:
  // each result → parseProject(serializeProject(r)) deep-equals r
});
test('setBaseUrl', () => {
  expect(setBaseUrl(p, 'http://cdn.example/c/')).toEqual({ error: 'must be https (http only for localhost)' });
  expect(setBaseUrl(p, 'https://cdn.example/c')).toEqual({ error: 'must end with "/" and have no query or hash' });
  expect((setBaseUrl(p, 'https://cdn.example/c/') as Project).baseUrl).toBe('https://cdn.example/c/');
  expect((setBaseUrl(p, '') as Project).baseUrl).toBe('');
});
```

`WRAPPER_URL` is any URL other than `INLINE_URL`, because the WRAPPER fixture points at `INLINE_URL`. These tests run under jsdom, as the other `src/vast` tests do; `actions.test.ts` builds the snapshot with `snapshotFixture`, so it needs jsdom too, or a hand-built `Snapshot` literal.

- [ ] **Step 2: Run** `npx vitest run src/vast src/export src/editor/actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in the Interfaces block.
- [ ] **Step 4: Run** the same tests, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** with `feat(editor): tag actions; snapshot names the URL to paste`.

### Task 5: Tags list and tag panel

**Files:**
- Create: `src/editor/tags.ts` (`tagsList`, `tagPanel`), `src/editor/tags.test.ts`
- Modify: `src/editor/app.ts` (Ui, AppDeps, the columns, setup state, preview), `src/editor/preview.ts` (`adParameters`), `src/vast/vast.ts` (`verificationSummary`), `src/editor/editor.css`
- Test: `src/editor/app.test.ts`, `src/editor/preview.test.ts`, `src/vast/vast.test.ts`

**Interfaces:**
- Consumes: everything from Task 4, `checkTag` and `tagAdParameters` (Task 2), and `snapshot`, `FetchError` and `VastError`.
- Produces:
  - **`Ui.tag?: string`.** `''` is the new-tag form. `setUi` keeps the selected layers, the selected event and the selected tag mutually exclusive: setting one clears the other two. The store subscription clears a `tag` that no longer exists.
  - **`AppDeps.snapshot?: typeof snapshot`**, defaulting to the real one. The app passes `{ pasted }` and nothing else.
  - **`PreviewOptions.adParameters?: string`**, defaulting to `'{}'` and passed to `player.init`. The app passes `JSON.stringify(tagAdParameters(tag))` when `ui.tag` names a tag.
  - **`verificationSummary(v: string): { vendor: string; scripts: string[] }`.** The vendor is the `vendor` attribute, or `'unknown vendor'`. The scripts are the trimmed `JavaScriptResource` texts.
  - **The tags list.** It sits under the layers in the left column:
    - a "Tags" heading
    - `data-action="add-tag"`, which selects `''`
    - one row per tag, `[data-tag=<id>]`, showing its name, with `data-warnings=<n>` and `⚠ n` when `checkTag` returns n > 0
  - **The tag panel.** It replaces the properties panel while `ui.tag !== undefined`.
    - **New-tag form.** It has `data-field="tag-url"` with `data-action="snapshot"`, and "or paste the VAST XML": `data-field="tag-xml"` with `data-action="snapshot-xml"`. A successful snapshot runs `addTag` and selects the new tag, as one undo step.
    - **Fields for an existing tag.** Each one commits on change through `updateTag`. A refusal is shown in the banner and the field shows the old value again, except the two lists (extra impressions, variables), which keep what was typed so the line the banner names can be fixed (final review).

      | Field | What it holds |
      |---|---|
      | `tag-name` | the tag's name |
      | `tag-id` | labelled "File name"; shows `vast/<id>.xml`; title "Ad ops paste this URL; renaming it after trafficking breaks it" |
      | `tag-click` | the click-through; the placeholder is the agency's ClickThrough |
      | `tag-impressions` | one URL per line; blank lines are dropped |
      | `tag-vars` | one `name = value` per line, split at the first `=`, both sides trimmed, blank lines dropped |

      A line in `tag-vars` without `=` is refused with `Line <n>: write name = value`. The variables are built with `Object.fromEntries`.
    - **Snapshot summary.** It shows:
      - `Snapshot <takenAt, local time> from <url | pasted XML>`
      - the ad title and the duration in seconds
      - `<n> video files`
      - the measurement counts: `<n> impressions · <n> tracking events · <n> click trackers · <n> viewability`
      - under "Measurement scripts this VAST loads on the publisher's page", one `<vendor> — <url>` per script from `verificationSummary`, or "None"
    - **Actions.**
      - `data-action="resync"`. It is disabled with the title "Pasted XML: paste it again to re-sync" when the source was pasted. Such a tag's panel also shows `tag-xml` with `snapshot-xml`, which re-syncs from the pasted XML. It keeps the name, id, click-through, extra impressions and variables, and replaces only the snapshot, as one undo step.
      - `data-action="use-reference"` ("Use this video as the reference"). It runs the app's existing `referenceUrl` on the first `video/mp4` MediaFile, or on the first MediaFile when there is no MP4.
      - `data-action="delete-tag"`.
    - **Checks.** `<ul class="checks">` with one `<li>` per `checkTag(s, creative, tag.variables ?? {})`.
    - **Setup state.** It is local to the app, never undoable, and reset when `ui.tag` changes.
      - While a snapshot runs, the snapshot buttons are disabled and "Taking the snapshot…" is shown.
      - A `FetchError` shows `The browser could not fetch <url> (blocked or offline). Paste its XML:`, with `data-field="paste-xml"` and `data-action="paste"`. A paste adds `{ [url]: xml }` to the accumulated `pasted` map and retries the same source.
      - Any other error goes to the banner, and nothing is committed.

- [ ] **Step 1: Write the failing tests.** `app.test.ts` and `tags.test.ts` run under happy-dom with `deps.snapshot` stubbed. Their Snapshot is a hand-built literal, because `snapshotFixture` needs jsdom.

```ts
test('add a tag from a URL', async () => {
  // click add-tag; tag-url = 'https://agency.example/vast.xml'; click snapshot
  expect(calls[0][0]).toEqual({ url: 'https://agency.example/vast.xml' });
  expect(store.state.tags.map(t => [t.id, t.name])).toEqual([['tag-1', 'Tag 1']]);
  expect(app.ui().tag).toBe('tag-1');
  store.undo(); expect(store.state.tags).toEqual([]);
});
test('a blocked fetch asks for the XML and resumes the chain', async () => {
  // 1st call rejects new FetchError('https://agency.example/inline.xml', 'fetch …'); 2nd resolves
  expect(text('.properties')).toContain('The browser could not fetch https://agency.example/inline.xml');
  // paste-xml = '<VAST …/>'; click paste
  expect(calls[1]).toEqual([{ url: 'https://agency.example/vast.xml' }, { pasted: { 'https://agency.example/inline.xml': '<VAST …/>' } }]);
});
test('a VAST with no usable ad is refused with the reason', async () => {
  // rejects new VastError('pasted XML: no ad in the VAST (no-fill)')
  expect(text('[role=alert]')).toContain('no ad in the VAST (no-fill)');
  expect(store.state.tags).toEqual([]);
});
test('a failed re-sync keeps the old snapshot', async () => { /* rejects VastError('… HTTP 404 …'): tag deep-equals before; banner shows it */ });
test('re-sync replaces only the snapshot', async () => { /* name, id, clickThrough, extraImpressions, variables kept */ });
test('tag fields commit, and refuse with the reason', () => {
  // tag-vars 'price = ¥980 = cheap\n\nstore=Shibuya' → { price: '¥980 = cheap', store: 'Shibuya' }
  // tag-vars 'oops' → banner 'Line 1: write name = value', variables unchanged, field shows the old text
  // tag-id 'tag-2' while tag-2 exists → banner 'Another tag already uses the file name vast/tag-2.xml'
});
test('checks show on the tag and as a count in the list', () => {
  // creative 30 s with text '{price}', tag snapshot duration 20 → checks include the duration and the variable
  expect($('[data-tag="tag-1"]').dataset.warnings).toBe('2');
});
test('measurement scripts are listed with their vendor', () => {
  // verifications: ['<Verification vendor="v.example"><JavaScriptResource apiFramework="omid"><![CDATA[ https://v.example/omid.js ]]></JavaScriptResource></Verification>']
  expect(text('.properties')).toContain('v.example — https://v.example/omid.js');
});
test('selecting a tag clears the layer and event selection, and the other way round', () => { /* … */ });
// preview.test.ts
test("the preview fills the selected tag's variables", async () => { /* adParameters '{"vars":{"price":"¥980"}}', text 'Now {price}' → 'Now ¥980' */ });
// vast.test.ts (jsdom)
test('verificationSummary', () => { /* the INLINE fixture's verification → { vendor: 'inline-vendor', scripts: ['https://verify.example/inline.js'] } */ });
```

If happy-dom's XML parser can't read the Verification in `measurement scripts are listed…`, record a `Ruling:` and move that one assertion to a jsdom test.

- [ ] **Step 2: Run** `npx vitest run src/editor src/vast/vast.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `verificationSummary`, `tags.ts` and the app wiring.** Keep the async snapshot flow in `app.ts`, next to `referenceUrl`, using `run()`. `tags.ts` only renders and calls back.
- [ ] **Step 4: Run** `npx vitest run src/editor src/vast`, then `npm test`. Expected: PASS. 4a and 4b's app tests still pass.
- [ ] **Step 5: Commit** with `feat(editor): tags list and tag panel with snapshot, paste, checks and variables`.

### Task 6: Export

**Files:**
- Modify: `src/editor/app.ts` (toolbar group, `exportZip`)
- Test: `src/editor/app.test.ts`

**Interfaces:**
- Consumes:
  - `exportBundle`, `ExportError`
  - `setBaseUrl`, `baseUrlProblem` (Task 4)
  - `zip`, `readZip` (Task 3)
  - `download(name, data, type)` (Task 3)
- Produces:
  - **The toolbar group.**
    - `data-field="base-url"`, with the label "Base URL" and the placeholder `https://cdn.example/campaign/`. It commits `setBaseUrl` on change; a refusal is shown in the banner and the field shows the old value again.
    - `data-action="export"` ("Export"). It is disabled with the title `Add a tag to export` when there are no tags, otherwise `Set the base URL to export` when the base URL is `''`.
  - **What Export does.** It calls `exportBundle({ baseUrl, creative, tags, assets: new Map(Object.entries(p.assets)) })`, then `zip`, then `download(`${name || 'Untitled'}.zip`, bytes, 'application/zip')`.
    - An `ExportError` shows `Export failed: <message>`.
    - Export does not mark the project saved.
    - Checks never stop an export.

- [ ] **Step 1: Write the failing tests**

```ts
test('export downloads a zip of the bundle', () => {
  // project 'Spring', baseUrl 'https://cdn.example/c/', one tag (tag-1); click export
  const [name, data, type] = downloads[0];
  expect([name, type]).toEqual(['Spring.zip', 'application/zip']);
  const files = readZip(data as Uint8Array);
  expect([...files.keys()].sort()).toEqual(['README.txt', 'overlay.html', 'vast/tag-1.xml']);
  expect(new TextDecoder().decode(files.get('vast/tag-1.xml'))).toContain('https://cdn.example/c/overlay.html');
});
test('export waits for a tag and a base URL', () => { /* titles as above; disabled */ });
test('a base URL is refused where it is typed', () => {
  // base-url 'http://cdn.example/' → banner 'must be https (http only for localhost)'; store.state.baseUrl stays ''
});
test('a failed export says why', () => { /* an image layer whose asset is missing → banner matches /^Export failed: .*is not in the project's assets/ */ });
test('checks never stop an export', () => { /* a tag whose duration differs from the creative's → one download */ });
```

- [ ] **Step 2: Run** `npx vitest run src/editor/app.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in the Interfaces block.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck` and `npm run build`. Expected: all pass, with the runtime still ≤ 12 KB gzip.
- [ ] **Step 5: Commit** with `feat(editor): export the bundle as a zip`.

### Task 7: End to end in Chrome, through IMA

**Files:**
- Modify: `docs/editor-e2e.md`, appending a "4c" section with the same table shape as 4a and 4b. A fix found here gets its own test and goes in this task's commit.

**Setup:** start `HTTP=1 npx vite --host 127.0.0.1` in the background, then open `http://127.0.0.1:5173/editor/` in a new tab. The probe files are served with `{{BASE}}` filled in. No browser dialogs: do not reload or close a dirty editor tab.

- [ ] **Step 1: Tag from a URL.** Add a text layer `Now {price} at {store_location}`. Add a tag from `http://127.0.0.1:5173/probe/agency-wrapper.xml`. Expected: Tag 1 is created, its counts include both the wrapper's and the inline's impressions, and the checks list the two missing variables.
- [ ] **Step 2: Reference from the tag.** Click "Use this video as the reference". Expected: the canvas shows that video.
- [ ] **Step 3: Paste path.** Add a tag from `https://agency.invalid/vast.xml`. Expected: the paste prompt names that URL. Paste the XML served at `/probe/agency-inline.xml`. Expected: Tag 2 is created.
- [ ] **Step 4: Variables and preview.** Give Tag 1 `price = ¥980` and `store_location = <b>Shibuya</b>`. Select Tag 1 and click Preview. Expected: `Now ¥980 at <b>Shibuya</b>`, shown as text. Tag 2's list row still shows ⚠.
- [ ] **Step 5: Export.** Set the base URL to `http://127.0.0.1:5173/export/` and click Export. Expected: `<name>.zip` lands in the Downloads folder. If Chrome asks where to save, mark the step ⚠️, stand in for the download inside the page, and say so. Run `unzip -o <zip> -d dist/export`; this overwrites plan 3's generated sample there. Expected: `unzip -t` reports no errors.
- [ ] **Step 6: Through IMA.** Open `http://127.0.0.1:5173/probe/index.html?tag=http://127.0.0.1:5173/export/vast/tag-1.xml`. Expected:
  - IMA fetches the tag itself.
  - The overlay shows the filled text.
  - The dev server logs `px` lines for the wrapper's and the inline's impressions.
  - With `vast/tag-2.xml`, the text shows `{price}` literally.
- [ ] **Step 7: Save and Open.** Save, then Open the same file. Expected: both tags, their variables and the base URL come back. Native dialogs follow 4a's rule: mark ⚠️ if you stood in for them.
- [ ] **Step 8: Wrap up.** Stop the dev server and close the tab. Then commit with `docs(editor): 4c end-to-end in Chrome through IMA`.

## Not in this plan

- **Brand-lift answer destination and consent** (§8): still the owner's decision, so the Tag gets no destination field yet.
- **Groups** (§6.1): still waiting on the owner.
- **Curated fonts and subsetting them into the export** (§9).
- **SVG trust.** `<img>` doesn't run an SVG's script, but an SVG opened directly from the CDN would. This is still the owner's question; nothing changes here.

## Calls made without the owner (check these)

- **A missing variable at view time is left as written** (`{price}`). The editor warns, per tag and in the list. The alternative, an empty string, fails silently.
- **Variable syntax.** Names are plain ASCII: letters, digits and `_`, not starting with a digit. There is no escape: a brace that doesn't enclose a plain name is literal. Filling is one pass, so values are never filled again.
- **Variables are edited as `name = value` lines** in one field, not as a table.
- **A tag exists only after its first snapshot works**, so the project never holds a tag with nothing to export.
- **File names default to `tag-n`.** They are editable, with a warning title that renaming after trafficking breaks the URL.
- **The zip is store-only, not compressed.** Images are already compressed, and the writer needs no dependency.
- **The preview fills the selected tag's variables and skip offset.** With no tag selected, the text shows as written.
- **OMID trust.** The tag panel lists every measurement script the export will load on the publisher's page, vendor and URL. This applies to a fresh agency tag and to a tag from an opened `.cuelay` file. Nothing is blocked or stripped.
- **Exporting does not mark the project saved.** Checks never stop an export.
- **Re-syncing a pasted tag means pasting again.** A tag from a URL re-syncs with one click.
