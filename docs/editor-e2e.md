# Editor 4a end-to-end in Chrome

Plan 4a, Task 6. Run on 2026-11-15 against the dev server
(`HTTP=1 npx vite --host 127.0.0.1 --port 5173 --strictPort`, page `http://127.0.0.1:5173/editor/`),
Chrome desktop on macOS (version not recorded), viewport 1512×801 at device pixel ratio 2. Driven
through the Claude-in-Chrome extension: real clicks, drags and key presses; values read back from
the page.

## How the browser's dialogs were handled

The automation cannot operate a native file dialog and was not allowed to download a file, so two
things were stood in for **inside the page** (test instrumentation typed into the console, not app code):

- A click on the app's hidden `<input type=file>` appended that input to the page instead of opening
  the dialog. The file was then put into it with the extension's file-upload tool, which fires the
  input's real `change` event. Everything after the dialog (reading the file, validation, the store)
  is the app's own path.
- A click on the app's `<a download>` was caught and the Blob behind it was read back instead of
  being written to Downloads. The text read back (1469 characters) was written to a file by hand,
  checked against the page (same length, same character-code sum, and the embedded asset equal to
  the uploaded PNG byte for byte), and that file was opened with the Open button.

So the **native file picker and the native download were not exercised**. They are three lines each
in `src/editor/files.ts`; a person should click Save and Open once by hand.

The unsaved-changes prompt was never triggered on purpose (it is a browser dialog; `app.test.ts`
covers it). Every reload below was made after a save, and none of them raised the prompt.

## Results

| # | Step | Result | What was seen |
|---|---|---|---|
| 1 | Reference video by URL (`…/interactive-media-ads/media/android.mp4`) | ✅ | Frame 640×360 (the video's size), fitted to the column at scale 1.53. Duration 115.32 s: the playhead's max and the "0.0 / 115.3 s" readout. The backdrop `<video>` loaded (640×360, readyState 4). One undo step. No error bar. |
| 2 | Add text, box, image | ✅ | `text-1` 240×60 at 200,150; `box-2` 200×120 at 220,120; `image-3` at its natural 120×60 at 260,150 (a solid orange PNG uploaded through the file input). Each one's centre measured at exactly 50 % / 50 % of the frame. Each new layer was selected, with an outline and 8 handles. The image shows from a `blob:` URL. |
| 3 | Drag, snapping, guides, undo | ✅ | Image dragged to 40,30. Box dragged away to 370,190, then dragged back to 2 px off the centre: it landed on 220,120 (centred), and guides `x@320` and `y@180` showed during the drag (1 px wide on screen at scale 1.53) and were gone after it. **One Cmd+Z** put the box back at 370,190: the whole drag. Box then dragged to 2 px under the text's bottom edge: it landed on y = 210 with a guide `y@210`. Guides also showed against the text's left edge and centre line on the way. |
| 4 | Resize, numeric fields, pins | ✅ | Bottom-right handle dragged by −46, −31 screen px: 200×120 → 170×100, the top-left corner unmoved. Cmd+Z restored 200×120, Shift+Cmd+Z redid it. Typed X 470, Y 260, W 160, H 90 (Tab between fields, Enter on the last): the layer followed each one. Horizontal → Right, Vertical → Bottom: the layer's CSS became `right: 10px; bottom: 10px` with no `left`/`top`. |
| 5 | Frame sizes | ✅ | Large 1280×720, Vertical 360×640, Small 320×180, Fullscreen 1920×1080: in every one the box stayed 160×90 and 10 px from the right and bottom edges; the start-pinned image and text stayed at the top left. No outline or handles in the preview sizes; a drag on the box and a click on the text there changed neither the project nor the selection. Back in Design the outline and handles returned. |
| 6 | Playhead past a layer's Out | ✅ | Box Out set to 10 in the properties. Playhead clicked to 17.4 s: the box's phase went to `after` (hidden, opacity 0) while text and image stayed on; its outline stayed, since it was still selected. The video's `currentTime` was 17.4 and the frame showed that moment of the video. |
| 7 | Save, reload, open | ⚠️ | Saved as `Untitled.cuelay`; Save lost its highlight (no unsaved changes). Reload raised no prompt and gave an empty project. Opening the saved file gave back the same project: project name, reference URL, frame, layer names and order, and every layer's box CSS, style, presets and content compared equal to the values recorded before saving; the video loaded again; Undo was disabled and Save not highlighted. ⚠️ only because the native dialogs were stood in for (above). |
| 8 | Rename a layer to `<b>x</b>` | ✅ | The row, the properties heading and the row buttons' labels show the literal text `<b>x</b>`; the page has no `<b>` element. It survived save and open. |

No console errors in the session.

## Also checked, because the unit tests could not

- **A select showing a value that is not its first option on first render** (happy-dom gets this
  wrong, see `panels.test.ts`): after opening the file and selecting the box, the constraint selects
  showed Right and Bottom. ✅
- **A canvas press takes focus out of a field:** with the cursor in the X field, a click on the image
  in the canvas left `document.activeElement` on `<body>`, Delete removed the image layer, and Cmd+Z
  brought it back. ✅

## Found and fixed during the run

- The "Opacity %" field shared a half-width row and showed "10" for 100. It now has its own row.

## Not checked

- The native file picker and download (see above).
- Whether dragging stutters or flickers with many or large images: the Stage is rebuilt on each move
  (`ponytail:` note in `src/editor/canvas.ts`). With one small image nothing was visible.
- A local reference video file (only the URL route was run here; `app.test.ts` covers the local one
  with a stand-in for the video element).
- Browsers other than Chrome; touch input.

---

# Editor 4b end-to-end in Chrome

Plan `docs/superpowers/plans/2026-11-15-cuelay-editor-timeline.md`, Task 6. Run on 2026-11-15 against
`HTTP=1 npx vite --host 127.0.0.1 --port 5173`, page `http://127.0.0.1:5173/editor/`, Chrome desktop on
macOS, viewport 1512×801. Driven through the Claude-in-Chrome extension.

## How it was driven

- **Real pointer and keys:** the toolbar buttons (Add marquee, Add text, Preview / Stop preview, the
  Refusing player checkbox, Save, Open), typing the reference URL, every timeline drag, the click on the
  timeline's pause event, the answer on the previewed card, and Cmd+Z.
- **Set from the console, through the control's own `input` / `change` event** (the app's handler ran; the
  native widget was not operated): the toolbar playhead slider, the "Add event…" select, the layer's
  Timing select, the pause's Duration field, and the `<b>x</b>` texts in step 7.
- **Stood in for, inside the page** (as in 4a): Save's `<a download>` click was caught and its Blob read
  back instead of being written to Downloads, and Open's hidden file input was handed that text as a
  `File`. So the **native download and the native file picker were not exercised**.
- The preview's `<video>` was muted from the console right after each start, so the run made no sound.
  Sound was therefore not listened to; "no sound continues" in step 6 is inferred from the video element.
- Values below were read back from the page (element rects, inline styles, `video.currentTime`), sampled
  every 0.5 s during the previews.

The unsaved-changes prompt was never raised: the tab was only reloaded or closed with a saved project.

## Results

| # | Step | Result | What was seen |
|---|---|---|---|
| 1 | Reference video by URL | ✅ | Frame 640×360, duration 115.3 s. The timeline's ruler runs 0–115 with a label every 5 s; 12.07 px per second. |
| 2 | Add a marquee; scrub | ✅ | `marquee-1`: a band 640×48 at the bottom, pinned left-and-right / bottom, In 0, Out 10, bar from 0 to 10 s. Dragging on the ruler moved the playhead to 5.0 s. Text position, band at 244…1224 px: at 0 s `left: 100%`, text starts at 1224 (just outside the right edge); at 2.5 s 75 %; at 5 s `50%` / `translateX(-50%)`, text centred (575…893); at 9.9 s 1 %; at 10 s `0%` / `-100%`, text ends at 244 (fully out on the left) and the layer's phase is `after`. |
| 3 | Pause at 4 s with a bound card; shrink at 8 s; a second shrink dragged onto it; bar and edge drags; undo | ✅ | `pause-1` 4–7 s, `card-2` bound to it: its bar sits under the pause, hatched, without handles. `shrink-2` at 8–11 s, `shrink-3` at 14–17 s. Dragging `shrink-3` 67 px left (to where it would start at 8.4 s) left it at **11.8 s**: the last place the pointer passed that did not overlap 8–11. No error, nothing invalid. Marquee bar dragged +60 px: 0–10 → 5–15 s, one Cmd+Z put it back. Out edge dragged +121 px: Out 10 → 20; In edge dragged +48 px: In 0 → 4; one Cmd+Z undid each, in turn. |
| 4 | Preview, granting player | ✅ | Marquee: `left` fell by 5 % every 0.5 s sample, evenly (86.85 → 81.86 → 76.85 …), and stood still at 59.7 % while the video was paused. Video paused at 4.03 s with the card shown (`on`); log `granted requestPause`. With the pause left alone it resumed after its 3 s (`granted requestPlay`). At 8 s the video box became 384×216 at the top-left, back to 640×360 at 11 s, 384×216 again from 11.8 s, full again at 14.8 s; four `granted requestResize` lines. In a second run (pause lengthened to 20 s) a real click on "Yes" logged `answer card-2 0`, then `granted requestPlay`, and the video played on. |
| 5 | Preview, `Refusing player` on | ✅ | The video never paused and never changed size (640×360 in every sample up to 16 s). The card showed anyway from 4 s (the events' fallback is "Show layers anyway"). Log: `refused pause pause-1: 1200 refused`, `refused shrink shrink-2: 1200 refused`, `refused shrink shrink-3: 1200 refused`. The **"Skip this part" fallback was not run in Chrome** (`preview.test.ts` covers it). |
| 6 | Leave the preview mid-pause | ✅ | Left while paused at 4.01 s with the card up. After 5 s: the preview frame gone, its `<video>` detached, paused, without `src`, and it fired no `play` / `playing` (one `timeupdate` at 0 from being unloaded); the runtime's stylesheet gone (3 → 2 `<style>`); nothing `inert`; the editing frame shown again. "Add text" then added and selected `text-3`. |
| 7 | `<b>x</b>` in a card question and a marquee text | ✅ | Canvas and preview both show the literal `<b>x</b>` (screenshot); the page has no `<b>` element in either. |
| 8 | Save, open again | ⚠️ | Save lost its highlight. Opening the saved text gave the same timeline (every bar and event at the same pixels), the same layers, Undo disabled; saving again gave byte-identical text (1780 characters). In it: the three events, `card-2` with `timing: {"event":"pause-1"}`, `marquee-1` with In 0 / Out 10, both `<b>x</b>` texts. ⚠️ only because the native download and file picker were stood in for (above). |

No console errors in the session.

## Found and fixed during the run

- **The timeline row scrolled sideways:** the ruler's last label ran past the right edge and gave the row a
  horizontal scrollbar. The row now clips horizontally (`editor.css`).
- **A layer bound to a Player event showed on the canvas at every playhead position** (4a drew bound
  layers as always on, having no timeline). With the card bound to the pause it covered the frame at 14 s
  while its bar sat at 4–7 s. The canvas now shows, and lets you press, a bound layer only inside its
  event's window, the same window the timeline draws (`canvas.ts`, `canvas.test.ts`). Checked after the
  fix: phase `before` at 0 s, `on` at 4 and 6.9 s, `after` at 7 and 20 s.

## Looked at, not changed

- An event dragged into an overlap stops at the **last valid place the pointer reported**, not flush
  against the other event (11.8 s here, not 11.0 s). That is what the plan specifies.
- A long event of one type covers shorter events of other types in the single Player row (the 20 s pause
  lay under both shrinks; all three stayed clickable because the later ones are drawn on top).
- A selected layer keeps its outline on the canvas while the playhead is outside its window (as in 4a).
- The ruler's last label ("115") is cut at the window's right edge.

## Not checked

- The native download and file picker (see above); sound.
- The mute, fullscreen and extend events, and the "Skip this part" fallback, in Chrome (unit tests only).
- Snapping an edge to the playhead, and Shift-click selection in the timeline, in Chrome (unit tests only).
- A local reference video file in the preview; an image layer in the preview (object URLs).
- Browsers other than Chrome; touch input.

---

# Editor 4c end-to-end in Chrome, through IMA

Plan `docs/superpowers/plans/2026-11-15-cuelay-editor-tags-export.md`, Task 7. Run on 2026-11-15 against
`HTTP=1 npx vite --host 127.0.0.1 --port 5173 --strictPort`, page `http://127.0.0.1:5173/editor/`, Chrome 157
desktop on macOS, IMA HTML5 3.799. Driven through the Claude-in-Chrome extension.

## How it was driven

- **Real pointer:** Add text, Add tag, Take snapshot (both URLs), Continue with this XML, the Tag 1 row,
  Use this video as the reference, Preview / Stop preview, **Export**, **Save**, and Play on the IMA host page.
- **Set from the console, through the field's own `change` event** (the app's handler ran): the layer's text,
  the tag's variables, extra impression URL and name, the project name and the base URL. The VAST URL and the
  pasted XML were put into their fields from the console (the buttons read the fields).
- **Two projects.** Steps 1–6 ran in one editor tab. Closing the IMA tab then dissolved the extension's tab
  group and the editor tab could no longer be reached (see "Looked wrong"). Step 7 was run in a new tab on a
  project built again from the console (same text layer, Tag 1 from the wrapper URL with the two variables and
  an extra impression, Tag 2 from pasted XML through "Snapshot from XML", base URL); there the buttons were
  clicked from the console, except Save.
- **Real downloads.** Export and Save wrote `cuelay-4c-e2e.zip` and `cuelay-4c-e2e.cuelay` to the Downloads
  folder; Chrome did not ask where to save. Both were read back from disk.
- **Stood in for, inside the page:** Open's native file picker. A click on the app's hidden file input was
  handed the Blob Save had just made, as a `File`, with the input's real `change` event. `window.confirm`
  was replaced by a counter that answers "no"; it was never called.
- The previewed and the IMA videos were muted from the console. Sound was not listened to.

## Results

| # | Step | Result | What was seen |
|---|---|---|---|
| 1 | Text `Now {price} at {store_location}`; tag from `…/probe/agency-wrapper.xml` | ✅ | "Taking the snapshot…", then `Tag 1` (`vast/tag-1.xml`), selected, with its panel. Snapshot line with the local time and the wrapper URL; `Probe agency ad · 115.3 s`; `1 video file`; `2 impressions · 8 tracking events · 2 click trackers · 1 viewability` (the wrapper's 1 + 1 + 1 + 1 and the inline's 1 + 7 + 1 + 0). Measurement scripts: `cuelay-probe — http://127.0.0.1:5173/probe/px/omid.js`. Checks: the 115.3 s / 30 s duration and the two missing variables; the list row shows `⚠ 3`. |
| 2 | Use this video as the reference | ✅ | The reference URL field took `…/android.mp4`, the playhead reads `0.0 / 115.3 s`, the backdrop `<video>` loaded (640 wide, readyState 4). The duration check went away (`⚠ 2`); the tag panel stayed open. |
| 3 | Tag from `https://agency.invalid/vast.xml`, then paste | ✅ | Banner `fetch https://agency.invalid/vast.xml: Failed to fetch (paste its XML to continue)`, and in the form `The browser could not fetch https://agency.invalid/vast.xml (blocked or offline). Paste its XML:` with its own field. No tag was made. With the text served at `/probe/agency-inline.xml` pasted and "Continue with this XML": `Tag 2`, selected, banner gone; its snapshot says `from https://agency.invalid/vast.xml`, `1 impression · 7 tracking events · 1 click tracker · 0 viewability`, scripts `None`. |
| 4 | Tag 1: `price = ¥980`, `store_location = <b>Shibuya</b>`; Preview | ✅ | Tag 1's row lost its ⚠ and its Checks section; Tag 2's row still `⚠ 2`. Preview with Tag 1 selected: the layer reads `Now ¥980 at <b>Shibuya</b>` as text (no `<b>` element), over the playing video. The 240×60 text box clips the second line, in the preview as on the canvas. |
| 5 | Base URL, Export, unzip | ✅ | Export was disabled with "Set the base URL to export". `http://cdn.example/x/` was refused (`Base URL: must be https (http only for localhost)`, field empty again). With `http://127.0.0.1:5173/export/`, Export wrote `cuelay-4c-e2e.zip` to Downloads. `unzip -t`: `overlay.html`, `vast/tag-1.xml`, `vast/tag-2.xml`, `README.txt` OK, "No errors detected". Unzipped over `dist/export/`. Tag 1's AdParameters: `{"skipOffset":7,"vars":{"price":"¥980","store_location":"<b>Shibuya</b>"}}`; Tag 2's: `{"skipOffset":7}`. Tag 1's VAST has the `w-imp` and `i-imp` Impressions with `[CACHEBUSTING]` left in. |
| 6 | Through IMA: `probe/index.html?tag=…/export/vast/tag-1.xml`, then `tag-2.xml` | ✅ | Dev-server log: `export /vast/tag-1.xml origin=http://imasdk.googleapis.com GET`, then `overlay.html`, then `px /omid.js`, `px /w-imp?cb=15289079`, `px /i-imp?cb=78569870`, `px /i-start`, `px /w-start`, `px /i-progress3`. Over the ad: `Now ¥980 at <b>Shibuya</b>` as text, and "Skip in 1" at about 6 s (the agency's 7 s skip offset). With `tag-2.xml`: IMA fetched it the same way, `px /i-imp`, `/i-start`, `/i-progress3` only (no wrapper level in that tag), and the overlay shows `Now {price} at {store_location}` literally. Each run was watched for about 6 s, not to the end. |
| 7 | Save, New, Open | ⚠️ | Save wrote `cuelay-4c-e2e.cuelay` (3943 characters; its SHA-256 on disk equals that of the Blob in the page) and lost its highlight. In the file: the base URL, `tag-1` with both variables, the extra impression with `[CACHEBUSTING]` and `source.url`, `tag-2` named `Pasted <b>tag</b>` with `source.pasted`. New gave an empty project without asking. Open brought back the name, the base URL, the layer, both tags with their ⚠ counts, Tag 1's variables, extra impression and measurement script; Save not highlighted; no `<b>` element anywhere. A pasted tag's panel: Re-sync disabled with "Pasted XML: paste it again to re-sync", and the XML field shown. ⚠️ only because Open's native picker was stood in for (above). |

No console errors in the step-7 tab (console tracking started at the end of the run; the first tab was not read).

## Looked wrong

- **The first editor tab was lost with an unsaved project.** Closing the IMA tab (the extension's first tab)
  removed the extension's tab group, and the editor tab went with it or was left outside it. If it is still
  open, closing it by hand will raise Chrome's "Leave site?" prompt; nothing in it is needed.
- Nothing in the app. One thing to know: an **extra impression URL** only has to be non-empty to be taken by
  the tag panel (as `parseTag` has it, so agency macros survive), while `exportBundle` wants an http(s) URL.
  A line such as `foo` is accepted, saved and reopened, and then stops the export with
  `Export failed: tags[0].extraImpressions[0]: must be an http(s) URL`.

## Not checked

- Open's native file picker; sound.
- A wrapper whose **inner** level is blocked, in Chrome (the outer URL was the blocked one here);
  `snapshot.test.ts` and `app.test.ts` cover the inner level and two blocked levels in a row.
- Re-sync from a URL, a failed re-sync, renaming a tag's file, the click-through field and Delete tag in
  Chrome (unit tests only).
- Tag 1 with its extra impression through IMA (the export in step 5 was made before that URL was added).
- An export with image assets (`assets/…` in the zip) in Chrome; `zip.test.ts` and `scripts/zip-check.test.ts`
  cover binary entries.
- The ads to their end (quartiles, `complete`), clicks and skip through IMA: unchanged since plan 3
  (`docs/ima-capabilities.md`, "Export end-to-end").
- A real CDN over https; browsers other than Chrome.

---

# 5. Curated fonts end-to-end in Chrome, through IMA

Plan `docs/superpowers/plans/2026-11-16-cuelay-curated-fonts.md`, Task 6. Run on 2026-11-16 against
`HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1` (port 5173), page `http://127.0.0.1:5173/editor/`, Chrome 157
desktop on macOS, viewport 1512×801, IMA HTML5 3.799.0. Driven through the Claude-in-Chrome extension.

## How it was driven

- **Real pointer:** Preview (the second time) and Stop preview, **Export**, and Play on the IMA host page.
- **From the console, through each field's own `change` event or the button's `click`** (the app's handlers
  ran): the project name, Add text twice, each layer's text, font, weight, size, colour and box, Add tag, the
  VAST URL, Take snapshot, Use this video as the reference, the tag's variables, the base URL, the first
  Preview, and Save at the end.
- **Real download.** Export wrote `cuelay-5-e2e.zip` (156,558 bytes) to the Downloads folder; Chrome did not
  ask where to save. It was read back from disk and unzipped over `dist/export/`.
- `window.confirm` was replaced by a counter that answers "no"; it was never called. No native picker was used.
- The previewed and the IMA videos were muted from the console. Sound was not listened to.

## Results

| # | Step | Result | What was seen |
|---|---|---|---|
| 1 | Set up: tag from `…/probe/agency-wrapper.xml`, used as the reference; `Now {price}` in Inter 800 and `今だけ {store_location}` in Noto Sans JP 400 (both 40 px, yellow); `price = ¥980`, `store_location = 渋谷` | ✅ | `Tag 1` with `⚠ 3`, then no ⚠ once the reference and both variables were set; playhead `0.0 / 115.3 s`. The Font menu shows `Inter` and `Noto Sans JP` as the layers' fonts. |
| 2a | Canvas | ✅ | Both layers in their fonts, by eye: `Now {price}` heavy and geometric (Inter 800), `今だけ {store_location}` in Noto Sans JP's light, even strokes; neither looks like the system sans. In the page: two `@font-face` rules, `src:url("http://127.0.0.1:5173/src/fonts/files/inter.ttf");font-weight:100 900` and the same for `noto-sans-jp.ttf`; `document.fonts` lists `Inter 100 900 loaded` and `Noto Sans JP 100 900 loaded`. |
| 2b | Preview, Tag 1 selected | ✅ | `Now ¥980` and `今だけ 渋谷` in the same two fonts over the playing video (3.6 s in when read). The first Preview, clicked from the console, showed the filled text over a still frame and logged `the video could not play: play() failed because the user didn't interact with the document first`: Chrome's autoplay rule for a scripted click, not the app. With a real click the video played and the log stayed empty. |
| 3 | Base URL `http://127.0.0.1:5173/export/`, Export | ✅ | The button went `Export` (enabled) → `Exporting…` (disabled) → `Export` (enabled), recorded by a MutationObserver; no banner. The page fetched `harfbuzz-subset.wasm`, `inter.ttf`, `inter.OFL.txt`, `noto-sans-jp.ttf` and `noto-sans-jp.OFL.txt`. `unzip -l`: `assets/font-inter-f38dd39e.ttf` 84,536; `assets/font-inter.OFL.txt` 4,377; `assets/font-noto-sans-jp-43c08997.ttf` 33,444; `assets/font-noto-sans-jp.OFL.txt` 4,388; `overlay.html` 25,545; `vast/tag-1.xml` 2,695; `README.txt` 699. `unzip -t`: no errors. The subsets beside the full files: Inter 84,536 of 876,576 bytes (9.6 %), Noto Sans JP 33,444 of 9,589,900 (0.35 %). `overlay.html` carries `"fonts":[{"family":"Inter","src":"assets/font-inter-f38dd39e.ttf","weights":[100,900]},{"family":"Noto Sans JP","src":"assets/font-noto-sans-jp-43c08997.ttf","weights":[100,900]}]`; the README lists both fonts and `Serve .ttf as font/ttf.` |
| 4 | Through IMA: `probe/index.html?tag=http://127.0.0.1:5173/export/vast/tag-1.xml`, Play | ✅ | Dev-server log: `export /vast/tag-1.xml origin=http://imasdk.googleapis.com GET`, `export /overlay.html origin=- GET`, `px /omid.js`, `px /w-imp?cb=05608686`, `px /i-imp?cb=20071045`, `px /w-start`, `px /i-start`, `export /assets/font-inter-f38dd39e.ttf origin=http://127.0.0.1:5173 GET`, `export /assets/font-noto-sans-jp-43c08997.ttf origin=http://127.0.0.1:5173 GET`, `px /i-progress3`. Over the ad at about 5 s: `Now ¥980` in Inter 800 and `今だけ 渋谷` in Noto Sans JP, with "Skip in 1" below. IMA's log: `loaded`, `contentPauseRequested`, `adCanPlay`, `impression`, `start`. |
| 5 | Leaving | ⚠️ | Save was clicked from the console so the tab could be closed without Chrome's "Leave site?" prompt: Save lost its highlight and a `beforeunload` sent to the page was not prevented. Both tabs were then closed. ⚠️ because `cuelay-5-e2e.cuelay` was not found at its expected path in Downloads straight after, so the saved file itself is not confirmed. |

No console errors in the editor tab (console tracking started at the end of the run).

## Looked at, not changed

- **The fonts are requested with an `Origin` header** (`origin=http://127.0.0.1:5173`): browsers always fetch
  fonts in CORS mode. Here `overlay.html` and `assets/` are on one origin, as in any export (the font srcs are
  relative), so no CORS header is needed for them.
- **In the dev server, the editor page loads a small `?import&url` module for every file in `src/fonts/files/`**
  (Vite's glob for `fontFile`), not the fonts themselves; the font bytes are fetched only for fonts in use
  (canvas) and on Export.
- `src/fonts/files/playfair-display.ttf` is on disk but not in the catalogue (its licence reserves the name);
  it did not appear in the Font menu.

## Not checked

- Which font the IMA overlay's text resolved to, from the page (`document.fonts` inside the overlay's iframe):
  judged by eye and by the two font requests.
- The other three fonts (Montserrat, Oswald, JetBrains Mono) in Chrome; a card or a marquee in a curated font;
  a character the font lacks (fallback along the stack) in Chrome. Unit tests cover the subsetter for these.
- A failed font load in Chrome (offline, 404): `app.test.ts` only.
- A second export after a copy change (a new file name): `export.test.ts` only.
- The production build's hashed font and wasm URLs in a browser (`npm run build` emits them; the run used the
  dev server).
- The ad to its end, clicks and skip; a real CDN over https and its `font/ttf` content type; other browsers; sound.

---

# 6. Untrusted project files end-to-end in Chrome

Plan `docs/superpowers/plans/2026-11-16-cuelay-untrusted-files.md`, Task 6. Run on 2026-11-16 against
`HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort`, page `http://127.0.0.1:5173/editor/`,
Chrome desktop on macOS (version not recorded), in a fresh tab. Driven through the Claude-in-Chrome extension.

## How it was driven

- **The native file picker was stood in for, as in 4a.** Test instrumentation typed into the console (not app
  code) made a `click()` on the app's detached `<input type=file>` put that input in the page instead of opening
  the dialog. The file was then given to it with the extension's file-upload tool, which fires the input's real
  `change`. Everything after the dialog (reading, `parseProject`, the cleaner, the hash, the review) is the app's
  own path.
- **Real pointer and keyboard:** Cancel and Open in the review, the project name (typed, Enter), **Export** and
  **Save**. **From the console, through the button's own `click`:** Open (three times) and New (once, with
  nothing unsaved).
- **Real downloads.** Export and Save wrote `cuelay-6-e2e-1016.zip` (27,559 bytes) and
  `cuelay-6-e2e-1016.cuelay` (1,806 bytes) to the Downloads folder; Chrome did not ask.
- No browser dialog appeared. Every Open and the New were made with nothing unsaved, so the discard `confirm`
  never ran.

## Results

| # | Step | | What was seen |
|---|---|---|---|
| 1 | A foreign file | ✅ | Written by a script outside the repo: 1,924 bytes, one tag whose snapshot has two `<Verification>`s (`vendor-a` → `https://verify-a.example/a.js`, `vendor-b` → `https://verify-b.example/b.js`), one image layer of `assets/logo.svg` with a click to `https://shop.example/`. The SVG holds `<script>window.__pwned = 1</script>`, a `<rect … onload="window.__pwned = 2">` and `<image href="https://t.example/p.png">`. |
| 2 | Open it | ⚠️ | ⚠️ only because the picker was stood in for (above). The review came up as `.review[role=dialog][aria-modal=true]` over a dimmed page, with Cancel focused and the toolbar, columns and timeline `inert`. Its text: **Open foreign.cuelay?** · Scripts that run on publishers' pages: `vendor-a — https://verify-a.example/a.js`, `vendor-b — https://verify-b.example/b.js` · Hosts viewers' browsers contact: `cdn.agency.example — video`, `track.agency.example — impression, tracking`, `verify-a.example — measurement script`, `verify-b.example — measurement script` · Clicks open: `brand.example`, `shop.example` · Removed from SVG images: `assets/logo.svg: <script>, onload, href="https://t.example/p.png"`. `t.example` is in no other section. The project behind was still `Untitled`. |
| 3a | Cancel | ✅ | The review went; the project was still `Untitled` with no layers and no tags, Undo disabled, Save not highlighted, nothing inert. The project cancelled back to was the empty one: opening over unsaved work would have raised the discard `confirm`, which this run must not trigger (`app.test.ts`, "cancel keeps the current project and its undo", covers a changed project). |
| 3b | Open again, then Open | ⚠️ | ⚠️ for the stood-in picker only. The same review; Open loaded `Foreign` with the layer `image-1` and `tag-1`, base URL `http://127.0.0.1:5173/export/`, Save not highlighted, no banner. The logo is drawn on the canvas, by eye: a red rounded rectangle with a white disc, top left. The canvas `<img>` is a `blob:` URL, loaded, natural size 120×60; its text is `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><rect width="120" height="60" rx="8" fill="#e33"/><circle cx="30" cy="30" r="18" fill="#fff"/><image width="10" height="10"/></svg>`. `window.__pwned` stayed undefined. |
| 4a | Export | ✅ | After renaming the project `cuelay-6-e2e-1016`. `unzip -l`: `assets/logo.svg` 216, `overlay.html` 24,926, `vast/tag-1.xml` 1,478, `README.txt` 511. `unzip -p <zip> assets/logo.svg \| grep -c -E 'script\|onload\|t\.example'` printed `0`. The agency's measurement is untouched: `vast/tag-1.xml` still has both verification scripts and both `track.agency.example` pixels. |
| 4b | Save, then open the saved file | ⚠️ | Save wrote the file and lost its highlight. `localStorage["cuelay.saved"]` then held one hash, equal to `shasum -a 256` of the file on disk (`b61a5e2e…1f2a82`), so the app knows this exact text. **Opening it was not done:** the extension's file-upload tool refused the path in Downloads ("only files this session is allowed to read can be uploaded"), and the refusal was not worked around. That a known file opens without a review is covered by `app.test.ts` ("a file this browser saved opens without a review") only. |

No console errors in the editor tab (console tracking started at the end of the run).

## Not checked

- **Opening the saved file in Chrome with no review** (4b), and a saved file changed by hand: `app.test.ts` only.
- The native file picker and its Cancel; a person should click Open once by hand.
- Cancel over a project with unsaved changes, and Open over one (the discard `confirm`): `app.test.ts` only.
- Escape in the review, and Tab staying inside it, with a real keyboard.
- Importing an SVG with Add image (the banner `logo.svg: removed …`), and an image refused on import, in Chrome.
- A private window or blocked site data (`localStorage` throwing): `known.test.ts` only.
- The exported overlay through a player; other browsers.

---

# 7. Groups end-to-end in Chrome

Plan `docs/superpowers/plans/2026-11-16-cuelay-groups.md`, Task 5. The first attempt, during the plan run,
found the Claude-in-Chrome extension not connected, so nothing was run then. After the owner reconnected it,
the steps were run on 2026-11-16, on branch `feat/groups` at `a7d8096` (the whole-group duplicate fix), with
the dev server `HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort` and page
`http://127.0.0.1:5173/editor/`.

**How it was driven.** Real pointer clicks, drags, double-clicks and key presses throughout: Shift-click,
Cmd+G, Cmd+Z, Cmd+D, Shift+Cmd+G, typing the name and the base URL. Two exceptions, as in §6:
- **Open:** the native picker was stood in for. `HTMLInputElement.prototype.click` was patched to append the
  app's file input to the page, and a `File` holding the exact text Save had written fired its real `change`.
  That text was captured by wrapping `URL.createObjectURL` and kept in `sessionStorage` across the reload.
- **The tag's VAST XML** was put into the paste field from the console. Snapshot from XML was a real click.

No browser dialog was raised, and the console showed no errors.

## Results

| # | Step | | What was seen |
|---|---|---|---|
| 1 | Group from the canvas | ✅ | Text and a box added; the box dragged aside; Shift-click on the text on the canvas, Cmd+G. The panel shows `Group 1` with `Box 2` and `Text 1` indented under it, and the properties read `Group 1 · 2 layers`. Chrome's find bar did not open. |
| 2 | Drag the group, undo | ✅ | After clicking empty canvas, one press on the box selected both. Dragging it moved the text and the box by the same amount (about −50, −30 on screen). One Cmd+Z put both back. |
| 3 | Work on one member | ✅ | The `Text 1` row clicked in the panel; a drag of the text on the canvas moved only it (to X 146, Y 102); the box stayed. |
| 4 | Rename, duplicate, reorder | ✅ | A double-click on the group row, then typing `Logo lockup` and Enter, renamed it. Cmd+D on the top member `Box 2` put `Box 2 copy` inside the group, directly above `Box 2`; no bookmark dialog. A new box `Box 4` (on top, ungrouped): its ↓ moved it below the whole group in one press. |
| 5 | Save, reload, open | ⚠️ | Save wrote a file whose `groups` is `[{ id: group-1, name: Logo lockup, layers: [text-1, box-2, box-3] }]`. After a reload, Open with that text gave back the group, its name and its three layers above `Box 4`. There was no untrusted-file review (this browser saved it), Undo was disabled and Save was not highlighted. ⚠️ only because the picker was stood in for. |
| 6 | Ungroup; export | ✅ | The group row clicked, Shift+Cmd+G: the layers stayed where they were and all three stayed selected; no find bar. Cmd+Z regrouped them so the export had a group to leave out. With a tag from pasted XML and base URL `http://127.0.0.1:5173/e2e7/`, Export gave a 27,603-byte zip. Its raw bytes hold the layer name `Box 2 copy`, so names in it are readable, and hold neither `Logo lockup`, `"groups"` nor `group-1`. |

**Found and fixed in this run.** Inside a group, layer names were cut short even at rest (`Box 2 copy` showed
as `Box 2…`). The row's action buttons were only `visibility: hidden`, so they kept about 94 px, and the
16 px indent left the name 6–9 characters. They are now `display: none` until the row is hovered, selected or
focused (`editor.css`). After a reload, a resting indented row showed `Box 2 copy` in full. A row showing its
buttons still shortens a long name to make room.

## Unit tests that cover the same ground

| # | Step | | What covers it |
|---|---|---|---|
| 1 | Group from the canvas: text, a box and an image; Shift-click two on the canvas, Cmd+G; `Group 1` with two layers indented under it | | `canvas.test.ts` ("shift-pressing a grouped layer adds or removes its whole group", and the older "click selects, shift-click toggles"), `app.test.ts` ("Cmd+G groups the selection"), `panels.test.ts` ("a group shows as a row with its layers under it"). The 16 px indent is CSS (`.layers-list li.in-group`) and has not been seen. |
| 2 | Drag the group: a press selects both, the properties read `Group 1 · 2 layers`, both move, one Cmd+Z puts both back | | `canvas.test.ts` ("pressing a grouped layer drags its group, one undo step"), `panels.test.ts` ("a selected group is named in the properties"). |
| 3 | Work on one member: click the text's row, drag the text, only it moves | | `canvas.test.ts` ("a member picked in the panel drags alone"), `panels.test.ts` ("clicking a member row selects that layer alone"). |
| 4 | Rename to `Logo lockup` by double-click; Cmd+D on the top member; the image's ↑ jumps the group | | `panels.test.ts` ("the group row's buttons", "a member's up and down stop at the block's edges"), `actions.test.ts` ("a copy joins its source's group, even above the top member", "a layer moving past a group jumps the whole block"). Cmd+D itself with a grouped layer selected is not pinned through the keyboard, only through `duplicateLayers`. |
| 5 | Save, reload, open: the group, its name and its members are back, with no review | | `project.test.ts` ("groups survive save and open", "a file without groups opens", the `rejects` rows for groups), `app.test.ts` ("a file this browser saved opens without a review", which has no group in it). |
| 6 | Shift+Cmd+G ungroups and the layers stay; the exported `overlay.html` has no `Logo lockup` | | `app.test.ts` ("Shift+Cmd+G ungroups every group the selection touches", "groups never reach the export": the overlay of a grouped project is byte-identical to the ungrouped one's and holds neither the name nor `"groups"`). |

## Not checked

- A saved file with groups opened through the real picker (stood in for; see step 5).
- Duplicating a whole group with Cmd+D in the browser (covered by `app.test.ts`, "Cmd+D with a group selected
  makes a second group of the copies").
- Shift+Cmd+G with layers selected but no group among them: the reviewer found it blocks the browser's "find
  previous" silently (a deferred minor).
- A group row's ↑/↓ keeping keyboard focus (a deferred minor: it does not).

---

# 8. File drop and row drag end-to-end in Chrome

Plan `docs/superpowers/plans/2026-11-16-cuelay-drop-and-row-drag.md`, Task 5. Run on 2026-11-16 on branch
`feat/drop` at `4d30439`, with the dev server `HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1 --port 5173
--strictPort` and page `http://127.0.0.1:5173/editor/`, in a fresh tab.

**How it was driven.**
- **Row drag** used the extension's real `left_click_drag`. Chrome started a native HTML5 drag from it: a
  capture listener saw `dragstart`, `dragover`, `drop` and `dragend`.
- **Files from the computer can't be dropped by the extension,** so those drops were stood in for. A 200×100
  red PNG was made with a canvas `toBlob`, put in a page-built `DataTransfer`, and real `DragEvent`s
  (`dragenter`, `dragover`, `drop`) were dispatched at points on the page. The project file was the exact
  text a real click on Save wrote, captured by wrapping `URL.createObjectURL`.
- Add text, Add box, Shift-click, Cmd+G, Cmd+Z, Save and the review's Cancel were real clicks and keys.

No browser dialog was raised, and the console showed no errors.

## Results

| # | Step | | What was seen |
|---|---|---|---|
| 1 | The outline | ⚠️ | A file `dragenter` on the canvas set `data-dropping`. The screenshot shows the dashed accent outline and the label "Drop an image, a video or a .cuelay file". A `dragleave` removed it. ⚠️ because the drag was page-built. |
| 2 | Drop an image | ⚠️ | Dropped at frame point 400, 200 (the frame was shown at 1.53×, so the client point was scaled). `Image 1` appeared, selected, at X 300, Y 150, W 200, H 100: centred on the drop point. One real Cmd+Z removed it and disabled Undo. |
| 3 | Drop beside the canvas | ⚠️ | A file dropped on the layers panel, the timeline, the toolbar and the properties panel: each `dragover` and `drop` had its default prevented. No layer was added, no banner shown, the outline stayed off, and the URL stayed `/editor/`. A page-built event can't make Chrome open a file, so the evidence is the prevented default, which is what stops a real drop opening the file. |
| 4 | Drop a project file | ⚠️ | Save (a real click) wrote the project, with `group-1` = `text-1, box-2`. Dropping that exact text as `dropped.cuelay` opened it with no review: same rows, and Undo disabled (a fresh history). Dropping a copy with the name changed showed the review "Open changed.cuelay? This file was not saved in this browser…". Cancel (a real click) left the project as it was. |
| 5 | Drag rows | ✅ | A group `{Box 2, Text 1}`, then a dropped image `Image 3` (loose, on top). Results of the real drags: <ul><li>`Image 3` onto the lower half of the group row: it joined the group at its top (`Group 1 › Image 3, Box 2, Text 1`).</li><li>`Image 3` onto the upper half of the group row: it left (`Image 3`, then `Group 1 › Box 2, Text 1`).</li><li>The group row onto the lower half of `Image 3`: no change, since it was already there.</li><li>The group row onto the upper half of `Image 3`: the whole group moved above it.</li></ul> The indicator was checked with page-built events, because a real drag can't be paused halfway. Held over the lower half of `Image 3`, only that row had `drop-below`, with box-shadow `rgb(91,157,255) 0 -2px 0 0 inset`, and `dragend` cleared it. |

## Not checked

- A real file dragged from Finder could not be driven by any tool here. The owner checked it by hand on
  2026-11-16: an image dragged from Finder onto the canvas, then one onto the layers panel. Both worked: the
  first became a layer, and the second left the tab on the editor.
- A dropped video in the browser (covered by `app.test.ts`, "a dropped video becomes the reference").
- Drops refused during preview or outside the Design frame (covered by `app.test.ts`).
