# Sticky player: `<cuelay-video sticky>`

## Why

Longer attention. On a web page, the ad keeps playing in a small box in the bottom-right corner after the viewer scrolls past it, so more of each ad is seen. It works if more web plays reach q75 and complete.

## What

- `sticky` is a boolean attribute on `<cuelay-video>`. It has an effect only on a single play (`src`, `tag` or `slot`). A playlist (a store screen) ignores it, because a store screen never scrolls.
- **Float:** the box moves to the bottom-right corner when the element drops below half in view (the existing `VIEW_RATIO`). It floats only after the ad has started playing in the page, so an ad the viewer never scrolled to never jumps into the corner.
- **Dock:** the box goes back to its place in the page when that place is half in view again.
- **✕** on the floating box docks it and stops it floating for the rest of this play. After that, the old rule applies: out of view, it pauses.
- **End:** when the ad finishes while floating, it docks. Replay shows in its place in the page.
- **One at a time** (owner, 2026-12-09): when a second sticky player floats, the first docks, and out of view it pauses. Two in one corner would hide one while it still counted.
- **A video error** while floating docks it too.
- **Its place in the page keeps its height** while the box floats, so the page doesn't jump.
- **Corner box:** `position: fixed`, 16 px from the right and bottom edges, `min(320px, 45vw)` wide, the creative frame's aspect ratio, rounded, with a shadow and a very high z-index. The overlay, the sound button and click-through all work there unchanged, because they're inside the box.

## Counting (decided: A)

A floating view counts like any other. While floating, the player counts as in view: it plays, and it reaches `start`, `view`, quartiles and `complete` as usual. Endcapt is not changed. A `floating` flag on `cuelay-play` events (so Endcapt could report floating plays separately) can be added later without touching anything else.

## Non-goals

- No change for IMA / VAST tags: there, the site's player owns placement.
- No changes in Endcapt.
- Layers are not hidden or resized for the small box. The overlay scales down as it does at any size.
- No choice of corner or size. Add one if a site asks.

## Approaches

- **The element moves its own box (picked).** The `IntersectionObserver` already on the element drives it. The box switches to `position: fixed` inside the shadow DOM, so the page's CSS can't interfere, and the element keeps its height.
- **The browser's picture-in-picture:** rejected. It shows the video without the overlay and needs a tap.
- **The site does it (its own CSS or a wrapper):** rejected. Every retailer would have to build it, and the player's own in-view check would pause the video as soon as the page moved the box.

## Left to the builder

- How the element keeps its height while floating.
- The ✕ button's look.
- Tests go in `src/player/cuelay-video.test.ts`, which already stubs `IntersectionObserver`. Cover these cases:
  - floats after start once out of view;
  - doesn't float before start;
  - docks when back in view;
  - ✕ docks and stays docked;
  - docks at the end;
  - a playlist ignores `sticky`;
  - stays in view, so keeps playing, while floating.
- Add one line about `sticky` under "Playing an exported ad" in the README.
