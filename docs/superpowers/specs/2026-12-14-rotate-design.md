# Rotate — design

Approved by the owner 2026-12-14 ("full rotate").

## Intent

Any layer can be turned: an image (pill or rounded too), a box with what it holds, text, a QR code, a marquee. The owner
chose full rotate over a rotation field alone: a knob on the canvas to turn by dragging, and resize along a turned
layer's own sides.

## Goals

- **Format.** A layer may carry `rotate`: degrees, −180 to 180, about its centre. Absent = 0. The box stays the unturned
  rectangle; resize changes it along its own sides.
- **Player.** Drawn with the CSS `rotate` property on the layer. Entrances and exits move from `transform` to the
  `translate` and `scale` properties, so a slide still travels in the frame's direction and a pop still scales about the
  centre. (`translate`/`rotate`/`scale` need Chrome 104 / Safari 14.1; the player already needs Chrome 105.)
- **In a box.** Contents turn with their box; each may carry its own turn on top.
- **Bands.** A band is never turned (it fills its L); a layer in a band may be.
- **Canvas.**
  - The selection outline and its 8 handles turn with the layer.
  - A rotate knob above the top edge turns it about its centre by dragging; Shift snaps to 15°.
  - Resize works along the layer's own sides; the opposite side or corner stays where it is on screen. A contained
    image still keeps its picture's shape.
  - A press hits the turned shape: a corner of the unturned rectangle misses.
  - Drag-select and snapping use the turned layer's outer bounds.
  - Moving works as now.
  - Words typed on the canvas sit turned, where the text is.
- **Panel.** A Rotation ° field in the Position section.

## Non-goals

- Turning several selected layers together about a shared centre. Each turns alone; with several selected there is no
  rotate knob.
- Snapping to a turned layer's own edges: snapping uses its outer bounds.

## Approaches considered

1. **Rotation field only.** Turned in the player and the canvas; set by typing. Cheap, but resize of a turned layer
   would be locked or approximate. Not chosen.
2. **Full rotate (chosen).** The field, plus a knob, turned outlines and handles, and resize along the turned sides.

Inside (2): the turn is the CSS `rotate` property on the layer element, with the presets on `translate`/`scale`.
Putting the turn on the inner element instead would make it the containing block of a box's contents and shift them
by the border width.

## Left to the builder

The geometry (how a point, a resize and bounds are computed through a holder's turn and the layer's own); the knob's
look; how a typed angle outside −180..180 is brought into range (it is wrapped, not refused).
