# A box holds layers (a card that comes and goes as one piece)

## Intent

The owner wants a card — a box with text and an image on it — that comes and goes as one piece: one timing, one
entrance, one exit, moving together, one tap target. Today every layer is timed and animated on its own, so three
layers only look like one piece while their settings happen to match, and they drift apart on the first edit.
Selecting three layers and using Arrange does not help: it lines layers up, it does not bind them.

The owner chose a real container in the exported ad (not an editor-only group).

## Goals

- A box layer can hold text, image and QR code layers.
- What is in a box shows, enters, exits and moves with the box, and is clipped at the box's edges, in the editor
  and in the exported ad alike.
- The box's click is the card's: a tap anywhere on it opens the box's destination (its own URL, the tag's
  `AdParameters.click`, or the ClickThrough, as for any clickable layer).
- A QR code in a box keeps its own destination and stays the thing people scan.

## Non-goals

- A box in a box (one level only).
- A question, a marquee, a squeezeback band or a layer in a band in a box; a box in a band.
- Children with their own timing, entrance or exit inside the card (e.g. text fading in after the card arrives).
- Editor groups (Shift-click, group) change nothing: they stay editor-only.

## Anti-goals

- Old projects and exports must open and play exactly as before.
- The layer list stays flat: no tree in the creative JSON.

## Approaches

- **A. A layer can be placed in a box, as it can in a band (chosen).** A layer gets `inBox: "<box id>"`, next to
  the existing `inBand`. The runtime draws it inside the box's element. The layer list stays flat, so everything
  that walks it (timeline, variables, export checks, the screen/web filter) keeps working; `inBand` already proves
  the pattern in the stage.
- **B. A box holds its layers in its own JSON.** A tree: every walker of layers must recurse. Large and risky for
  the same result on screen.
- **C. Editor groups become real in the ad.** A group has no shape, so nothing clips; the box stays a separate
  member. Groups are an editor idea.

The owner picked A.

## The design

### Data (`src/creative/creative.ts`)

- `Layer.inBox?: string` — the id of the box this layer is in. Absent = a free layer.
- The layer's `box` stays in frame coordinates (as for `inBand`): where it is on the design frame. The runtime
  turns it into a position inside the box.
- `parseCreative` refuses, naming the path (`layers[i].inBox: …`):
  - a name that is not a layer whose content is `box`, or the layer itself;
  - a layer in a box whose kind is not `text`, `image` or `qr`;
  - a layer in a box that is also in a band or is a band (`inBand`, `band`);
  - a box that holds layers and is itself in a box or in a band, or is a band;
  - a layer in a box with its own `orientation` or `placement` ("follows its box"), like `inBand`.
- A layer in a box keeps `timing`, `enter`, `exit` and `transition` in the file (the format needs them), but they
  mean nothing while it is in the box: the runtime ignores them. The editor writes the box's timing into them when a
  layer goes in, and again whenever the box's timing changes, so a layer taken out keeps the card's timing.
- A text or image layer in a box has no `click` (the parser refuses one). A QR code in a box keeps its `click`: its
  `click.url` is the code's own destination, read as for any QR code (`AdParameters.qr`, then `click.url`, then the
  ClickThrough). *(Builder check; my call, from the owner's "a QR code inside it still draws its own destination".)*

### Runtime (`src/runtime/stage.ts`)

- Contents are drawn inside the box's element (its `.cuelay-inner`), after the boxes exist, as `inBand` layers are
  drawn inside their band. One whose box is not in this creative (dropped for the player's shape or placement) is
  not drawn.
- A content layer's position: its frame box minus the box's frame corner, in design units (`--u`), so it moves with
  the box at every player size. Its own pins are ignored. On an axis where the box stretches (pinned `scale` or
  `both`), the content is pinned the same way inside the box, so the card stretches as one. *(Amended 2026-12-11.)*
- The box clips what is in it (`overflow: hidden`, keeping the box's corner radius).
- A content layer's phase is always `on`: the box's phase (and its entrance and exit) shows and hides it, since it
  is inside the box's element.
- Clicks: a text or image in a box is never a click target of its own. A QR code keeps its own (the stage's
  existing "a click inside a clickable layer belongs to the innermost one" rule already does this). A box is
  clickable only when its own `click` is set, as today: a card need not open anything.
- `follows()` (`src/creative/orientation.ts`): a layer in a box follows its box, so `forPlayer` drops a card's
  contents with the card.

### Editor

- **Putting a layer in a box:** the layer's **Shown** select (Timing section) lists `In <box name>` for every box a
  layer may go in, as it lists `In <band>` today. Choosing it sets `inBox`, copies the box's timing, entrance, exit
  and transition into the layer, and removes its own orientation and placement. A text or image loses its click: if
  it had a URL and the box has no click yet, the box takes that click, so the link is not lost; otherwise the
  layer's link is dropped and the panel says so once. *(My call.)*
- **Stacking:** a box and its contents are one run in the layer list, the contents right after (above) the box. The
  editor keeps it so: putting a layer in moves it to the top of the run; moving the box in the Layers panel moves the
  run; a content row reorders only within its run (text above or below the image); a content row cannot be dragged
  out of the run — the Shown select takes it out, and it then sits just above the run. *(My call.)*
- **Groups:** grouping a box groups its contents with it; a content layer cannot be grouped apart from its box. A
  press on a grouped box on the canvas selects the group as today; its contents are picked from the Layers panel.
  *(My call.)*
- **Taking it out:** choosing any other Shown option clears `inBox`; the layer keeps the card's timing it was given.
- **While in a box,** the layer's panel hides Timing (except the Shown select), Enter and exit, Click and Where it
  shows, and says "Shown with <box>: moves and is clipped with it".
- **Canvas:** dragging, nudging or resizing a box moves its contents by the same amount (resizing keeps their offset
  from the box's top-left corner; what falls outside is clipped). A press inside a box picks a content layer under
  the pointer first, as a band does. Contents can be dragged within the box.
- **Hiding or locking a box** hides or locks what is in it (as for a band's contents).
- **Deleting a box** takes its contents out first (they become free layers with the card's timing), then deletes the
  box. Duplicating a box duplicates it alone.
- A member scan's QR code in a box takes its placement and orientation from the box, as everything in a box does.
- **Layers panel:** contents are listed directly under their box, indented one step.
- **Timeline:** a content layer's bar shows the box's span and cannot be dragged or resized on its own.

### Export

Nothing new: the creative JSON carries `inBox` and the bundled runtime honours it. `README.txt` and the VAST are
unchanged.

## Left to the builder

- The exact wording of hints and refusals (English, through `w()` like the rest of the editor).
- How the Layers panel indents (CSS).
- Whether `inBox` and `inBand` share helpers in the stage, the parser and the editor.
- Test placement and names, following the existing tests for `inBand`.
