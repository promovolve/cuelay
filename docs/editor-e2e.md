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
