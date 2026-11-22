# Screens and web in one ad: design

Owner request, 2026-11-22. Extends the portrait/landscape design
(`2026-11-18-portrait-landscape-design.md`) with a second axis, the placement.

## Intent

One ad now plays in two kinds of places: Endcapt's store screens, where nobody can tap, and web pages
and VAST players, where people can. A QR code and "Scan for a coupon" suit a screen; an "Order now"
button suits a page. Retailers and brands should be able to give each place its own layers **without
making two ads**, the way an ad already serves landscape and portrait players. (Owner: "same as Cuelay
does for different ratio of screen".)

## Goals

- Each layer and each Player event can be marked **Screens only** or **Web only**. Unmarked (the
  default) shows on both.
- The runtime picks the placement **once, when the ad starts**, from SIMID's `navigationSupport`:
  `notSupported` (the player can't open links) is a screen, anything else is web. It drops what is for
  the other placement, as it drops the other shape.
- `<cuelay-video>` reports `notSupported` when it plays a playlist (a store screen), and keeps
  `adHandles` for `src`, `tag` and `slot` (pages).
- What hangs on something takes its placement, as it takes its shape (a bound layer from its event, a
  band's content from its band, a member scan from its QR code).
- The editor gets a **Shown on** select beside **Shown in**, and a preview switch (Screen / Web), so the
  designer sees what each gets. Layers not shown in the previewed placement are dimmed in the layers
  panel, as for shape.
- Ads that mark nothing behave exactly as today.

## Non-goals

- Different slide pictures per placement. Pictures are baked into the MP4; only layers differ
  (my call, the owner didn't say otherwise).
- Per-placement values of one layer (position, text). Two layers, one marked each way.
- Endcapt changes. Its screens play playlists and its pages use `slot`, so both get the right
  placement from Cuelay alone.
- Placements beyond these two (a touch kiosk that can open links counts as web).

## Anti-goals

- Two ads to keep in sync for one promotion.
- A screen showing a "Tap here" button that nobody can tap, once the designer has marked it Web only.

## Approaches

- **A (chosen, owner): a per-layer "Shown on", picked by the runtime.** One ad, as with shape.
- B: a separate playlist per placement in Endcapt. Two ads per promotion, nothing for brands.
- C: separate versions per placement. Every edit twice; shape deliberately avoided this.

## Left to the builder

- The field name in the format (`placement?: 'screen' | 'web'` expected), and whether it shares code
  with orientation (a second filter beside `forOrientation`, or one filter over both).
- Where the preview switch sits in the toolbar.
- A VAST player that omits `navigationSupport` is read as `notSupported` today (the protocol's
  default), so it gets the screen layers. Keep that: a player that says nothing about links may not
  open them, and a QR code still works there.
