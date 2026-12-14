# Seen through the L

Draft 2026-12-14, for the owner's approval.

## Why

A squeezeback shrinks the video into a corner and leaves an L around it. Today the L's bands are box layers with a
colour fill. The owner wants the L to be a window: a layer placed *behind* it shows only through the L, uncovered as
the video shrinks and covered again as it grows back, as if it sat behind the video. The headline use is a picture,
a full-frame image the L reveals, but nothing about it is specific to pictures.

The overlay is drawn over the player, so nothing can really be behind the video. "Behind" is made by cutting the
layer to the L's shape at every step of the shrink.

## Goals

- A text, image, QR code or box layer can be **seen through the L** of one squeezeback.
- It stays where it was put on the frame: the L uncovers it, it does not move or scale with the L.
- It is seen exactly where and when the L is: from the first step of the shrink, through the held shrink, until the
  video is whole again. With the video whole, none of it is seen.
- The bands' colour stays under it and shows wherever the layer doesn't cover. Unticking the bands' Fill, which is
  already possible, leaves only the layer.
- Everything an image layer has (fit, replace, export, the trust check) works unchanged: the picture *is* an image layer.

## Non-goals

- No picture setting on the squeezeback or its bands (the alternative considered below).
- No per-band placement: the window is the whole L.
- No change to the legacy "in a band" layers (`inBand`), which an older editor made and which the Shown menu still
  shows only for a layer that already has it.
- Marquees are not offered (they have their own band behaviour).

## Anti-goals

- A layer seen through the L must never be seen over the video while it shrinks or is held, or when the player refused
  the shrink. *(My call: on the way back the clip follows the player's reply to each step, as the bands already do, so
  for one step (~1/30 s) a strip as wide as that step may show over the video's growing edge. Making it exact means
  narrowing the clip before asking the player for each bigger size, in `player-track`, for the bands too; left for
  later if it is seen.)*
- It must never be seen at all when the video is whole.

## Approaches

1. **Seen through the L (chosen by the owner).** A layer bound to a squeezeback is marked as seen through its L. The
   runtime draws all such layers of one squeezeback inside one full-frame holder whose clip is the frame minus the
   video's current rectangle, updated with each step of the shrink. Any layer kind, and every image-layer feature,
   comes for free.
2. **A picture on the squeezeback.** One picture stored on the squeezeback and painted into each band as a
   background fixed to the frame. It is only a picture, and needs its own handling in the export, the trust check, the
   canvas's asset URLs and the panel. Rejected: less for more.

## Design

### Data

- A layer seen through the L has `timing: { event: <shrink id> }` and a new `throughL: true`.
- The parser refuses `throughL` with: timing that is not a shrink event; a band; `inBand`; `inBox`; a marquee or
  question card; or an orientation or placement of its own ("follows its event", as for any event-bound layer).
- A box seen through the L may hold contents (`inBox`): they go with it, as with any card.
- Files without `throughL` parse exactly as before.

### Runtime (src/runtime/stage.ts)

- Per squeezeback that has layers seen through its L, one holder element: full frame (`inset: 0`), drawn right above
  that squeezeback's bands and under every other layer. Its layers are drawn inside it, positioned in the frame as any
  free layer is (`boxCss(layer.box, frame)`, their own pins honoured).
- The holder's clip is the frame minus the video's rectangle at the current scale: `clip-path:
  polygon(evenodd, <frame corners>, <video rect corners>)`. The video rect is `{ w: s, h: s }` anchored at the
  shrink's corner, in % of the frame. It is updated in `Stage.video(shrinkId, scale)`, where the bands are restyled.
  At scale 1 the hole is the whole frame and nothing is seen.
- The clip also limits where the layer can be pressed: a QR code or link is pressable only where it is seen.
- Phase: like a band's. On while the shrink's scale is below 1, before before the shrink, after once it is over. With
  no scale granted (the player refused), never on. The rule that makes a shrink-bound layer wait for the shrink to
  finish (branch `squeeze-settle`) does not apply to these layers: the L uncovers them progressively.
- A layer seen through the L has no entrance or exit of its own: the L's reveal is its entrance (rendered with
  `data-enter`/`data-exit` `none`, as a box's contents are).
- The runtime's gzip budget (13 KB) still holds.

### Editor

- **Shown menu:** for a text, image, QR code or box, each squeezeback adds the option "Through the L ({event})", next to
  that squeezeback's own entry. Choosing it binds the layer to the squeezeback and sets `throughL`. Choosing anything
  else clears `throughL`, with the existing rules for that choice.
- **Panel:** with "Through the L" chosen, Timing shows only Shown, plus the hint "Seen only through the L: uncovered as
  the video shrinks". Where it shows and Enter and exit are hidden. Position, size and the kind's own sections stay.
- **Order:** layers seen through the L are kept right above the bands and under every other layer. `withLayers`
  enforces it, as it keeps the bands at the bottom. In the Layers panel they are listed right above their squeezeback's
  bands row.
- **Canvas:** it draws with the same Stage, so the reveal previews as it plays. At a playhead outside the shrink such a
  layer is not seen; selected, it shows dimmed as other unseen selected layers do, so it can still be placed.
- **Pressing on the canvas follows the L's shape** *(my call)*: such a layer is pressable only while the L shows (as
  bands are, via `shrunkNow`), and only at a point outside the shrunk video's rectangle. A press, or a drag-select, on
  the video area goes to what is there instead, or clears the selection, so a full-frame picture doesn't take every
  press. The canvas's selection outline and handles already show the layer's whole box, clipped part included, so it
  can be placed and resized without lifting the clip. It can always be selected from the Layers panel.
- **Deleting the squeezeback:** its "seen through" layers become free timeline layers where the shrink was, as other
  layers bound to a deleted event do. `throughL` is dropped.
- **Groups** *(my call)*: a group is one unbroken run in the layer order, and these layers stay at the bottom, so a
  group may not mix layers seen through the L with other layers. Grouping several layers seen through the same L is
  fine. The refusal works like the one bands already have.
- **Hide, lock, duplicate:** as for any layer. A duplicate is also seen through the same L.

### Export, VAST and trust

Nothing new: they carry the creative's JSON and already handle image layers.

## Left to the builder

- Names: the field (`throughL` is a working name), the CSS class, the helper that computes the clip polygon.
- Whether the clip polygon has a 1px allowance where the bands use one, so that layer and bands line up at the seams.
- Test shape and placement, following the existing band tests.

## Branch

Builds on `squeeze-settle` (unpushed, owner reviewing), since both change how shrink-bound layers are timed in
`Stage.update`.
