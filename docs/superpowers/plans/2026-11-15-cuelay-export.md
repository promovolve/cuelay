# Cuelay VAST Snapshot + Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Snapshot an agency VAST tag (unwrap the Wrapper chain, copy the video files and every tracking URL), then export a static bundle: `overlay.html` (runtime + creative inlined), `assets/…`, and one static Inline `vast/{tag}.xml` per tag. Prove it on real IMA with the agency's pixels firing from the viewer's browser.

**Architecture:** `src/vast/` reads VAST (`readVast`: one document → one level; `snapshot`: follows the chain and merges levels), checks a snapshot against the creative (`checkTag`), and writes our Inline VAST (`writeVast`). `src/export/` builds `overlay.html` from a single-file runtime build (`virtual:cuelay-runtime`, a Vite plugin that bundles `src/runtime/main.ts` as one IIFE) and assembles the bundle as a path → bytes map. Everything runs in the browser: the editor (plan 4) calls it, with no Cuelay server. A probe agency VAST (wrapper + inline, with logging pixels) and a dev-server pixel log prove it on IMA.

**Tech Stack:** TypeScript (strict), Vite, Vitest. New dev dependency **`jsdom` 30.1.3** (exact pin: the newest release older than the owner's 30-day cooldown). It is needed because happy-dom's XML parser fails on CDATA (measured: `StartTag: invalid element name` at `<![CDATA[`), and VAST is CDATA throughout. VAST/export tests use `// @vitest-environment jsdom`. Production code uses the browser's own `DOMParser` / `XMLSerializer`. No runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md` (§3 anti-goals, §4, §5.1, §5.2, §6.2, §6.4, §9 paste-XML). Measured player behaviour: `docs/ima-capabilities.md`. Contract from plan 2: `src/creative/ad-parameters.ts` (`{"skipOffset": N}`).

This is plan 3 of 4. Plan 4 (editor) calls `snapshot` / `checkTag` at tag setup and re-sync, stores `Tag`s in the project file, and turns `exportBundle`'s map into a download.

## Global Constraints

- **Static only.** The export is files; nothing runs per view. `src/vast` and `src/export` use browser APIs only (`DOMParser`, `XMLSerializer`, `TextEncoder`, `fetch`), never `node:*`.
- Our VAST is **VAST 4.2, one `<InLine>` ad, one linear creative**, with our file as `<InteractiveCreativeFile type="text/html" apiFramework="SIMID">` next to the agency's video `<MediaFile>`s.
- **Every** Impression, Error, Linear Tracking, ClickTracking, ViewableImpression and AdVerifications entry **from every level of the chain** is copied **verbatim** (trimmed of surrounding whitespace only). Macros such as `[CACHEBUSTING]` stay in place for the player to fill. The agency video files are referenced where they are, never re-hosted.
- **Reject** a VAST with no usable Inline linear ad. **Warn** on a different duration or aspect than the reference video, and flag layers/events beyond the video's end (§6.4). Warnings never block export.
- **Paste-XML fallback:** `snapshot` takes either a URL or pasted XML for the top level.
- AdParameters is the plan-2 contract: `{"skipOffset": N}` (seconds) when the agency ad is skippable, else `{}`. The agency's `skipoffset` is also kept on our `<Linear>` (IMA then reports `skippableState: "adHandles"` and the runtime draws the button).
- **One bundle:** `overlay.html` carries the runtime as one inline classic `<script>`: no chunks, no `import`. The runtime build is **≤ 12 KB gzip**.
- **Creative JSON inlined** in `<script type="application/json" id="cuelay-creative">` with every `<` written as `<`, so `</script>` and `<!--` in creative strings cannot end or comment out the block. No fetch before `init` (§6.2).
- The **base URL** is baked into every VAST: `https://…/` (ending in `/`, no query or hash). `http:` is allowed only for `localhost` / `127.0.0.1` (local e2e).
- Dev tools stay exactly pinned (owner's 30-day supply-chain cooldown).

## Review Focus

1. **Tracking URLs with `&`, `]]>`, newlines or surrounding whitespace in CDATA.** Written so a VAST parser reads back the same trimmed string. Covered in Task 4 (`round trip keeps every URL`, `]]> inside a URL`).
2. **A Wrapper chain that loops, is deeper than 5, fails to fetch, or returns an HTML error page.** `snapshot` rejects with a `VastError` naming the URL, never hangs (10 s timeout per fetch). Covered in Task 2.
3. **An agency VAST that has no playable linear video:** VPAID-only media files, a non-linear ad, an empty `<VAST/>` (no-fill), or a parse error. Rejected with a reason. Covered in Task 1 (`rejects`).
4. **Creative strings containing `</script>` or `<!--`.** `overlay.html` still parses back to the same creative. Covered in Task 5 (`creative strings cannot break out`).
5. **`skipoffset` given as `HH:MM:SS.mmm`, as a percentage, or absent.** AdParameters and our `skipoffset` agree. Absent means neither is written and the ad stays non-skippable. Covered in Task 1 (`skipoffset forms`) and Task 4 (`not skippable`).

## Not in this plan

- **Font subsetting** (§9): it needs a font-tool dependency and plan 4's curated font set. Fonts are copied as given.
- **Zip / download, project file save/open, re-sync UI:** plan 4. `exportBundle` returns a map; `snapshot` can be re-run for re-sync.
- **Answer destination** (§8, open). The runtime keeps its stub.
- Companion and non-linear ads in the agency VAST are dropped. Wrapper attributes `followAdditionalWrappers` / `allowMultipleAds` / `fallbackOnNoAd` are ignored.
- iPhone e2e: still needs a public host (owner's tunnel or R2), as in plan 2.

## Calls made without the owner (check these)

- **AdVerifications (OMID) and ViewableImpression are copied too**, beyond the spec's list. Dropping them would break the agency's viewability/IVT vendors (anti-goal "breaking the agency's own measurement").
- **The Tag's "extra tracking URLs" (§5.2) are extra `<Impression>` URLs.** Other event types can come later.
- **The Tag's click-through overrides the agency's `ClickThrough`.** The agency's `ClickTracking` always stays.
- **A VAST with several `<Ad>`s (a pod)** uses the first ad with a linear creative and adds a note. It is not rejected.
- **The snapshot fetch sends no cookies** (`credentials: 'omit'`): the designer's own ad-server cookies stay out of it.

---

### Task 1: Read one VAST document

**Files:**
- Modify: `package.json` (+ lockfile): add dev dependency `jsdom` at exactly `30.1.3`.
- Create: `src/vast/vast.ts`, `src/vast/fixtures.ts`
- Test: `src/vast/vast.test.ts`

**Interfaces:**
- Produces (`src/vast/vast.ts`):
  - `type Tracking = { event: string; offset?: string; url: string }`: `offset` only for `progress`.
  - `type MediaFile = { url: string; attrs: Record<string, string> }`: every attribute of the agency's `<MediaFile>`, kept as is.
  - `type Measurement = { impressions: string[]; errors: string[]; tracking: Tracking[]; clickTracking: string[]; viewable: { viewable: string[]; notViewable: string[]; undetermined: string[] }; verifications: string[] }`: `verifications` are serialized `<Verification>` elements, from `<AdVerifications>` and from `<Extension type="AdVerifications">`.
  - `type Linear = { adId?: string; adSystem: string; adTitle: string; adServingId?: string; universalAdId?: { registry: string; value: string }; duration: number; skipOffset?: number; mediaFiles: MediaFile[]; clickThrough?: string }`: `duration` and `skipOffset` are in seconds.
  - `type Level = { kind: 'wrapper'; next: string; m: Measurement; notes: string[] } | { kind: 'inline'; linear: Linear; m: Measurement; notes: string[] }`
  - `class VastError extends Error`
  - `readVast(xml: string): Level`: throws `VastError`.
  - `parseTime(s: string, duration?: number): number | undefined`: parses `HH:MM:SS`, `HH:MM:SS.mmm`, and `N%` (needs `duration`).
- Produces (`src/vast/fixtures.ts`): `INLINE` and `WRAPPER` VAST 4.2 strings that use CDATA with surrounding whitespace. `INLINE` has 2 Impressions, 1 Error, Tracking `start` / `firstQuartile` / `progress offset="00:00:05"` / `complete` / `skip`, ClickThrough plus 1 ClickTracking, one mp4 and one VPAID-JS MediaFile, `skipoffset="00:00:05"`, `<Duration>00:00:30</Duration>`, a UniversalAdId, one Verification, and ViewableImpression `Viewable`. `WRAPPER` has `VASTAdTagURI` `https://agency.example/inline.xml`, 1 Impression, Tracking `start`, 1 ClickTracking, and one Verification inside `<Extension type="AdVerifications">`.

- [ ] **Step 1: Install** `npm install -D -E jsdom@30.1.3`. Expected: `package.json` lists `"jsdom": "30.1.3"`.
- [ ] **Step 2: Write the failing tests** in `src/vast/vast.test.ts` (`// @vitest-environment jsdom`):
  - `reads an inline linear`: `readVast(INLINE)` gives `kind: 'inline'`, `duration: 30`, `skipOffset: 5`, and one media file (the mp4: VPAID is dropped) whose `attrs` include `type`, `width`, `height` and `delivery`. URLs are trimmed. `tracking` holds the 5 events in document order, and the `progress` entry has `offset: '00:00:05'`.
  - `reads a wrapper`: `readVast(WRAPPER)` gives `kind: 'wrapper'`, `next` equal to the tag URI, and one verification taken from the Extension.
  - `skipoffset forms`: `parseTime('00:00:07.250')` is `7.25`, `parseTime('10%', 30)` is `3`, `parseTime('bad')` is `undefined`. No `skipoffset` gives `skipOffset` `undefined`.
  - `rejects`: a table where each case throws `VastError` with a message matching its pattern:
    - not XML → `/parse/`
    - `<html>` root → `/not a VAST/`
    - `<VAST version="4.2"/>` → `/no ad/`
    - an inline with only VPAID media files → `/no playable/`
    - an inline with only `<NonLinearAds>` → `/no linear/`
    - a linear without a valid `<Duration>` → `/Duration/`
  - `a pod uses the first linear ad`: a VAST with two `<Ad>`s reads the first and adds a `notes` entry matching `/2 ads/`.
- [ ] **Step 3: Run** `npx vitest run src/vast`. Expected: FAIL (module not found). If jsdom's environment fails to start under vitest 4.1.12, stop and ledger a ruling before choosing another XML parser.
- [ ] **Step 4: Implement** `readVast` with `new DOMParser().parseFromString(xml, 'text/xml')`. A `parsererror` element means a parse error. Walk elements with direct-child helpers (no `querySelector` across levels: a Wrapper's `<Creatives>` must not pick up nested elements by accident). Playable media: `type` starts with `video/`, or is `application/x-mpegURL` / `application/vnd.apple.mpegurl`, and `apiFramework` is not `VPAID`.
- [ ] **Step 5: Run** `npx vitest run src/vast`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(vast): read one VAST document (inline/wrapper, measurement, media)`.

### Task 2: Snapshot the Wrapper chain

**Files:**
- Create: `src/vast/snapshot.ts`
- Test: `src/vast/snapshot.test.ts`

**Interfaces:**
- Consumes: `readVast`, `Level`, `Linear`, `Measurement`, `VastError` (Task 1).
- Produces (`src/vast/snapshot.ts`):
  - `type Snapshot = { source: { url: string } | { pasted: true }; takenAt: string; linear: Linear; m: Measurement; notes: string[] }`: `m` merges all levels, outermost first. `takenAt` is an ISO time.
  - `type SnapshotDeps = { fetchText?: (url: string) => Promise<string>; now?: () => Date }`. The default `fetchText` is `fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(10_000) })`; a non-2xx status throws.
  - `snapshot(source: { url: string } | { xml: string }, deps?: SnapshotDeps): Promise<Snapshot>`: rejects with `VastError`.
  - `MAX_WRAPPERS = 5`

- [ ] **Step 1: Write the failing tests** in `src/vast/snapshot.test.ts` (jsdom). The fake `fetchText` maps URLs to the Task 1 fixtures:
  - `merges every level`: `snapshot({ url: 'https://dsp.example/w.xml' })` → WRAPPER → INLINE gives 3 impressions (wrapper first), 2 clickTracking, both verifications, and `source.url` equal to the tag URL.
  - `pasted xml`: `snapshot({ xml: WRAPPER })` gives `source: { pasted: true }` and still fetches the inline.
  - `cache-busting in fetch URLs only`: a `VASTAdTagURI` with `[CACHEBUSTING]` is fetched with that macro replaced by 8 digits. The stored tracking URLs still contain `[CACHEBUSTING]`.
  - `rejects`: each case throws `VastError`. A fetch failure names the URL (`/inline\.xml/`). A loop (A → B → A) matches `/loop/`. Six wrappers match `/more than 5/`. An HTML page matches `/not a VAST/`.
  - `notes from every level are kept`.
- [ ] **Step 2: Run** `npx vitest run src/vast/snapshot.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** a loop (not recursion), keeping a `Set` of seen URLs. `[CACHEBUSTING]` becomes a random 8-digit number and `[TIMESTAMP]` the ISO time, in the URL being fetched only. Wrap fetch errors as `VastError('fetch <url>: <reason>')`.
- [ ] **Step 4: Run** `npx vitest run src/vast`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(vast): snapshot the wrapper chain`.

### Task 3: Tag and checks against the creative

**Files:**
- Create: `src/vast/tag.ts`
- Test: `src/vast/tag.test.ts`

**Interfaces:**
- Consumes: `Snapshot` (Task 2), `Creative` (`src/creative/creative.ts`).
- Produces (`src/vast/tag.ts`):
  - `type Tag = { id: string; name: string; snapshot: Snapshot; clickThrough?: string; extraImpressions: string[] }`: `id` matches `/^[a-z0-9][a-z0-9-]*$/` and is the VAST file name.
  - `type Check = { code: 'duration' | 'aspect' | 'beyond-end' | 'note'; message: string }`
  - `checkTag(s: Snapshot, c: Creative): Check[]`

- [ ] **Step 1: Write the failing tests** (`fixture()` is 640×360, 30 s):
  - `matching video: no checks`.
  - `duration`: a snapshot duration of 31.5 gives one `duration` check, and 30.8 gives none (tolerance 1 s: VAST durations are often whole seconds).
  - `aspect`: an mp4 of 640×480 gives one `aspect` check (tolerance 2 %). No width/height gives none.
  - `beyond-end`: a snapshot duration of 20 with a layer `out` of 25 and a shrink `at 18, duration 4` gives two `beyond-end` checks naming `layers.t1` and `events.s`. `extend` is never flagged.
  - `notes pass through as note checks`.
- [ ] **Step 2: Run** `npx vitest run src/vast/tag.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `checkTag`. Aspect uses the first media file with numeric `width` and `height`.
- [ ] **Step 4: Run** `npx vitest run src/vast`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(vast): tag model and snapshot checks`.

### Task 4: Write our Inline VAST

**Files:**
- Create: `src/vast/write.ts`
- Test: `src/vast/write.test.ts`

**Interfaces:**
- Consumes: `Tag`, `Snapshot`, `readVast`, `parseTime`, `Creative`; `parseAdParameters` (`src/creative/ad-parameters.ts`) in tests.
- Produces (`src/vast/write.ts`):
  - `writeVast(tag: Tag, o: { overlayUrl: string; creative: Creative }): string`
  - `cdata(s: string): string`: splits `]]>` as `]]]]><![CDATA[>`.

Output shape (element order inside each parent as listed):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<VAST version="4.2"><Ad id="{agency adId or tag.id}"><InLine>
  AdSystem, AdTitle, AdServingId (agency's or "cuelay-{tag.id}"), Impression* (snapshot, then tag.extraImpressions), Error*,
  ViewableImpression? (Viewable*, NotViewable*, ViewUndetermined*), AdVerifications? (Verification*, verbatim),
  <Creatives><Creative sequence="1"> UniversalAdId (agency's, else idRegistry="unknown" value "unknown")
    <Linear skipoffset="HH:MM:SS.mmm"?> Duration (HH:MM:SS.mmm), <AdParameters xmlEncoded="false">{json}</AdParameters>,
      <MediaFiles> MediaFile* (agency attrs) + <InteractiveCreativeFile type="text/html" apiFramework="SIMID" variableDuration="{true iff the creative has an extend event}">{overlayUrl}</InteractiveCreativeFile>,
      TrackingEvents (Tracking*, with offset for progress), VideoClicks (ClickThrough = tag.clickThrough ?? agency's; ClickTracking*)
```
All text goes through `cdata()`. Attribute values are XML-escaped (`& < > "`).

- [ ] **Step 1: Write the failing tests** (jsdom), with `tag` built from a snapshot of WRAPPER → INLINE:
  - `round trip keeps every URL`: `readVast(writeVast(tag, o))` is `inline`. Its `m` deep-equals the snapshot's `m`, with `tag.extraImpressions` appended to `impressions`. Its media files equal the snapshot's. `duration` and `skipOffset` match.
  - `SIMID file and AdParameters`: exactly one `InteractiveCreativeFile[apiFramework=SIMID]` whose text is `overlayUrl`. `parseAdParameters(<AdParameters text>)` equals `{ skipOffset: 5 }`. `variableDuration` is `"false"` for `fixture()` and `"true"` with an `extend` event.
  - `not skippable`: a snapshot without `skipOffset` gives no `skipoffset` attribute and AdParameters `{}`.
  - `]]> inside a URL`: an impression `https://x.example/?a=]]>&b=1` reads back identically.
  - `tag click-through wins`: `ClickThrough` is the tag's when set, and the agency's `ClickTracking` are all still present.
- [ ] **Step 2: Run** `npx vitest run src/vast/write.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `writeVast` with template strings and `cdata()` / an attribute escaper. No DOM is needed to write.
- [ ] **Step 4: Run** `npx vitest run src/vast`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(vast): write the static Inline VAST`.

### Task 5: Single-file runtime and `overlay.html`

**Files:**
- Modify: `vite.config.ts`: add the `runtimeBundle()` plugin. While here, resolve `probe/` from `import.meta.url`, not the working directory (plan 2 deferred minor).
- Create: `src/export/overlay-html.ts`, `src/virtual.d.ts`
- Test: `src/export/overlay-html.test.ts`

**Interfaces:**
- Produces:
  - Module `virtual:cuelay-runtime`, whose default export is a `string`: `src/runtime/main.ts` built as one minified IIFE. The plugin's `load` calls Vite's `build({ configFile: false, logLevel: 'silent', build: { write: false, minify: true, lib: { entry, formats: ['iife'], name: 'cuelay' } } })` and returns `export default <JSON string of the code>`. `src/virtual.d.ts` declares it.
  - `overlayHtml(creative: Creative, runtimeJs: string): string` (`src/export/overlay-html.ts`): a full HTML document with the plan-2 probe's head (charset, viewport, transparent full-size `html, body` style). Its body holds the JSON block and then `<script>{runtimeJs with every "</script" written as "<\/script"}</script>`.

- [ ] **Step 1: Write the failing tests** (jsdom):
  - `runtime is one small file`: `runtimeJs` (from the virtual module) is non-empty, `gzipSync(runtimeJs).length ≤ 12 * 1024` (`node:zlib` is allowed in tests), and it matches neither `/\bimport\s*\(/` nor `/^\s*import\s/m`.
  - `creative strings cannot break out`: a fixture whose text is `</script><script>alert(1)</script><!--` is put through `overlayHtml`, and the result is parsed with `DOMParser` (`text/html`). There is exactly one `#cuelay-creative` and exactly 2 `<script>` elements, and `parseCreative(JSON.parse(#cuelay-creative.textContent))` deep-equals the input.
  - `no external loads before init`: the document has no `<link>`, no `src=` on any script, and no `<img>`.
- [ ] **Step 2: Run** `npx vitest run src/export`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the plugin and `overlayHtml` (`JSON.stringify(c).replaceAll('<', '\\u003c')`).
- [ ] **Step 4: Run** `npx vitest run src/export && npm run typecheck && npm run build`. Expected: PASS, clean, and the probe build is unchanged. If the nested `build()` misbehaves under vitest, ledger a ruling (fallback: a prebuild script writing `src/export/runtime.gen.ts`, git-ignored).
- [ ] **Step 5: Commit** `feat(export): single-file runtime build and overlay.html`.

### Task 6: Assemble the bundle

**Files:**
- Create: `src/export/export.ts`
- Test: `src/export/export.test.ts`

**Interfaces:**
- Consumes: `Tag` (Task 3), `writeVast` (Task 4), `overlayHtml` + `virtual:cuelay-runtime` (Task 5), `parseCreative`.
- Produces (`src/export/export.ts`):
  - `type ExportInput = { baseUrl: string; creative: Creative; tags: Tag[]; assets: Map<string, Uint8Array> }`: asset keys are bundle paths under `assets/`.
  - `class ExportError extends Error`
  - `exportBundle(i: ExportInput, runtimeJs?: string): Map<string, string | Uint8Array>`: the default `runtimeJs` is the virtual module. Paths are `overlay.html`, `vast/{tag.id}.xml`, the referenced `assets/…`, and `README.txt`.
- Rules:
  - The creative is re-validated with `parseCreative`. An image or font `src` is either an http(s) URL (left alone) or `assets/<name>`, which must exist in `assets`. Unreferenced assets are left out.
  - At least one tag. Tag ids are valid and unique. `clickThrough` and `extraImpressions` are http(s).
  - `baseUrl` follows the Global Constraints rule. `overlayUrl` is `baseUrl + 'overlay.html'`.
  - `README.txt` lists the base URL, then one line per tag (`<name>: <baseUrl>vast/<id>.xml`), then this hosting copy, verbatim: `Upload every file at the base URL, keeping paths. Serve .xml as application/xml and .html as text/html. The player fetches vast/*.xml from another origin: allow CORS from {ORIGIN_RULE}.` Task 7 measures `{ORIGIN_RULE}`; until then it reads `any origin, with credentials (echo the Origin header and send Access-Control-Allow-Credentials: true)`.

- [ ] **Step 1: Write the failing tests** (jsdom):
  - `writes the bundle`: two tags give exactly `overlay.html`, `vast/a.xml`, `vast/b.xml`, `README.txt`, and the one referenced asset. Each VAST's SIMID file is `https://cdn.example/c/overlay.html`. `README.txt` contains both tag URLs.
  - `rejects`: each case throws `ExportError` matching its pattern:
    - no tags → `/tag/`
    - duplicate id → `/tags\[1\]\.id/`
    - id `A b` → `/id/`
    - `baseUrl` `https://cdn.example/c` (no trailing slash) → `/baseUrl/`
    - `http://cdn.example/` → `/baseUrl/`
    - a missing asset → `/assets\/logo\.png/`
    - `javascript:` click-through → `/clickThrough/`
  - `http localhost is allowed`: base `http://127.0.0.1:5173/export/` passes.
- [ ] **Step 2: Run** `npx vitest run src/export/export.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `exportBundle`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(export): assemble the static bundle`.

### Task 7: Export end-to-end on real IMA

**Files:**
- Create:
  - `probe/agency-wrapper.xml`: impression `{{BASE}}px/w-imp?cb=[CACHEBUSTING]`, Tracking `start`, ClickTracking `{{BASE}}px/w-click`, ViewableImpression Viewable `{{BASE}}px/w-viewable`, a Verification with JavaScriptResource `{{BASE}}px/omid.js`, and `VASTAdTagURI` `{{BASE}}agency-inline.xml`.
  - `probe/agency-inline.xml`: android.mp4 (as in `sample.xml`), `skipoffset="00:00:07"`, a Duration matching the video, Impression, Error, Tracking `start` / `firstQuartile` / `midpoint` / `progress 00:00:03` / `complete` / `skip`, ClickThrough `https://example.com/`, and ClickTracking. Every pixel is `{{BASE}}px/i-<event>`.
  - `src/export/sample-export.test.ts`: skipped unless `CUELAY_EXPORT=<base URL>` is set. It snapshots `{{BASE}}agency-wrapper.xml` with a `fetchText` that reads `probe/*.xml` from disk, filling `{{BASE}}` with `http://127.0.0.1:5173/probe/`. It then exports the plan-2 sample creative (taken from `probe/overlay.html`, as in `sample.test.ts`) as tag `sample`, and writes the bundle to `dist/export/`.
- Modify:
  - `vite.config.ts`: dev middleware `/export/` serves `dist/export/` raw, with the same credentialed CORS headers as `probeVast`, and logs `export <path> origin=<Origin>`. `/probe/px/` logs `px <name> <query>` and answers 204.
  - `probe/host.ts`: `?tag=<same-origin URL>` sets `request.adTagUrl` (IMA fetches it, as in production).
  - `docs/ima-capabilities.md`: new section "Export end-to-end" with the results.
  - `src/export/export.ts`: `{ORIGIN_RULE}` set from what was measured.

- [ ] **Step 1: Export** `CUELAY_EXPORT=http://127.0.0.1:5173/export/ npx vitest run src/export/sample-export.test.ts`. Expected: PASS, and `dist/export/` holds `overlay.html`, `vast/sample.xml` and `README.txt`.
- [ ] **Step 2: Serve** `HTTP=1 npx vite --host 127.0.0.1 --port 5173` in the background with its log in the workspace (owner's LNA flag is off), and open `http://127.0.0.1:5173/probe/index.html?tag=http://127.0.0.1:5173/export/vast/sample.xml` in Chrome. Run twice: once tapping Skip, once watching to the end. Record each item, with times, as ✅, ⚠️ or ❌:
  1. IMA fetches `vast/sample.xml` itself, and the log shows its `Origin`.
  2. `overlay.html` is the only request IMA makes to `/export/` for the creative, apart from assets.
  3. The skip button counts down from 7 s, which proves AdParameters flowed from the agency's `skipoffset`.
  4. The wrapper and inline impressions each fire once, with `[CACHEBUSTING]` filled.
  5. `start`, `progress 3 s`, `firstQuartile` and `midpoint` fire. `complete` fires on the unskipped run, and `skip` on the skipped run.
  6. Clicking the CTA fires the wrapper and inline ClickTracking (record if IMA does not, given `adHandles` navigation).
  7. Viewable and `omid.js`: record whether IMA requests them.
  8. The overlay behaves as in plan 2 (shrink, pause card, end card).
- [ ] **Step 3: Write** the results into `docs/ima-capabilities.md`. Set `{ORIGIN_RULE}` from item 1, update the `export.test.ts` README assertion to match, and run `npm test`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(probe): export end-to-end on IMA; hosting CORS rule from the measured Origin`.
