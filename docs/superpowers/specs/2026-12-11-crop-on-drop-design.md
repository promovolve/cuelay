# Crop on drop

Approved by the owner 2026-12-11.

## Why

The part of a picture cut away must never be stored anywhere: not in Endcapt's library, not in the
.cuelay file. Hiding it (CSS `object-fit`, `clip-path`) is not enough; the full file would still be
uploaded and saved. So the pixels are cut in the browser, before the file is stored.

## Goals

- A dropped PNG, JPEG or WebP shows on the canvas where it landed, with a crop box, before anything is
  stored. The file is only in the browser tab (an object URL) until the designer chooses.
- **Done** cuts the pixels and stores only the cut image: through `takeFile` (Endcapt's library) or
  `imageFrom` (the project's assets). The layer gets the crop's size, placed as `placeImage` does today.
- **Use whole** stores the full image, as today.
- **Esc / Cancel** stores nothing and no layer is made.
- The box starts as the whole image; drag edges or corners to resize, drag inside to move.

## Non-goals

- No re-cropping. A placed image works as it does now; to change the crop, drop it again.
- No crop for images picked from Endcapt's library (`chooseFile`): they are stored already.
- No crop on Endcapt's own library upload page; that page is Endcapt's.

## Anti-goals

- Anything uploaded or saved before Done / Use whole. Cancel must leave no trace in the library or project.

## Approaches

1. **Crop on the canvas right after the drop (picked).** The crop is seen inside the ad, at its place.
2. A crop dialog before the layer exists, like the review dialog. Simpler, but cropped out of context.
3. Edit in place, upload deferred until Save. Dropped: layers in Endcapt would point at files only that
   tab has, and Save would gain an upload step.

Re-cropping on double-click was considered and dropped by the owner: once cropped, done.

## Calls made (owner may correct)

- SVGs skip the crop (cutting would make them PNGs) and are placed as today.
- In standalone Cuelay the add-image button and Replace get the same crop: they hand over a file too.
  (They have no drop point: the image shows centred, as Add places it today. Replace crops before the
  layer's `src` changes; the layer keeps its box.)
- A file that can't be stored (not an image, a GIF named .png) is refused before any crop box shows.
- One crop at a time: a drop while a crop is open is refused. Leaving Design (another frame size or the
  preview) cancels the crop.
- The cut keeps the file's type where the browser can write it (JPEG, PNG, WebP); otherwise PNG.
  `createImageBitmap` applies EXIF rotation, and the re-encode drops EXIF (location included).
- Animated GIF/WebP keep only the first frame when cut; Use whole keeps the animation.

## Left to the builder

- How the pending crop lives beside the store (it is not a layer until Done: no undo entry, no commit).
- Handle sizes, minimum crop size, keyboard (Enter = Done, Esc = Cancel), and the words for the buttons.
- Crop maths from screen to image pixels, which deserves its own small test.
