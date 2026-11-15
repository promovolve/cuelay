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
