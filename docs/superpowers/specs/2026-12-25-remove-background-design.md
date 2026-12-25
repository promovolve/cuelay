# Remove an image's background

**Why:** shops' product photos are often on a plain background; cut out, the product sits on the ad's video or slide.

**Done when:** someone making an ad cuts a product out of its photo inside the editor, without another app.

## What it does
- An image layer's settings get **Remove background (背景を削除)**, beside Replace image. Not for an SVG.
- It opens a dialog: the cut-out on a checkerboard, made at once.
  - **Restore** and **Erase** brushes with a size, Undo and Reset. The edge is found again after each stroke.
  - Hold to compare with the original. Cancel, Apply.
- Apply stores the cut-out as a new image (WebP, same shape, long edge at most 2000 px) and points the layer at it.
  Place, size, timing and effects stay. The original stays in the library. It is one undo step.
- Nothing found, or nearly everything kept: it says so, and Apply still works.
- A failure (download, unreadable image, upload) is said in the dialog; the layer is unchanged.

## How
- Ported from Promovolve's creative-designer (Apache-2.0, like Cuelay): the matte, its edge refinement and brush hints
  (`remove-bg.ts`, `matte-refine.ts`, `matte-hints.ts`) with their tests. The dialog is new, in Cuelay's look and words.
- The model (u2netp, 4.6 MB) and its engine (onnxruntime-web, MIT, CPU build, one thread) ship with the editor and load on
  the first press only. Nothing comes from a CDN or from Promovolve's storage.
- The image is fetched as the slide show's pictures are. A host stores the result through `takeFile`; without a host it is an asset.
- Promoreel: Japanese words and a rebuild. No server change, no migration. Players and screens see an ordinary image.

## Checked 2026-12-25 on the live site
Two library images, already loaded once without CORS, could be read; the cut-outs were good; 1.2–1.3 s each on a Mac.
First use downloads about 20 MB (engine 15, model 4.6; the engine is 3.8 compressed, and Promoreel does not compress today).

## Approaches
1. **In the browser, Promovolve's model (chosen):** proven, no cost per image, photos stay in the browser. Large first download; soft on hair, fur and glass.
2. **A cloud service:** better edges, but a fee per image, a key per installation, and customers' photos sent to a third party.
3. **On Promoreel's server:** no download, but a heavy job on a small node, and Cuelay alone would not have it.

## Left out
Promovolve's magnifier, refine switch and GPU engine; cutting out slide backgrounds or video; crop suggestions; shadows.
Add the magnifier if brushing proves fiddly.

## To confirm while building
- u2netp's licence allows shipping the file in this repo (believed Apache-2.0); its notice goes with it.
- Speed and memory on an iPad.
