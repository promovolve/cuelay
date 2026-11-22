# Blank slides: design

Owner request, 2026-11-22. A small change to the slide show (`2026-11-21` own-content design, Cuelay part).

## Intent

A slide show today needs a picture for every slide, so a shop must make each page elsewhere first. The
owner wants it "like PowerPoint": a slide is a blank page, and what goes on it is Cuelay's existing layers
(text, pictures, QR codes) over the slide's seconds. One blank slide of N seconds is a blank canvas for a
free timeline; several are pages.

## Goals

- **Add slide** adds a blank slide at once (white, 8 seconds), with no file dialog.
- Each slide has a **background colour**, and an **optional background picture** (owner: keep it, for "here's
  my flyer JPG", and because a picture inside the video can't fail to load on a screen).
- Pictures on a slide are image layers, as in any ad; they already move and go with their slide.
- Slide shows made before this open and render unchanged (no new video is made for them).

## Non-goals

- PowerPoint's feature list: shapes, templates, transitions, master slides, guides.
- Gradients or patterns as backgrounds.
- Slide shows in Cuelay without a host that stores the video (unchanged: offered only with `uploadVideo`
  and `chooseFile`).
- Any change to the creative format, the player or Endcapt.

## Approaches

- **A (chosen): a slide's picture becomes optional and the slide gets a colour.** The video is the
  colours (and any pictures); everything else is layers. Smallest change; nothing outside the editor's
  project and encoder.
- B: drop slides, make "a blank video of N seconds". Loses pages that move with their layers.
- C: render image layers into the video too. Two ways to show one picture; layers stay live today.

## The design

- Project: `Slide = { src?: string; color?: string; seconds: number }`. `color` is `#rrggbb`; absent means
  black (what the encoder draws behind a picture today), so old projects mean what they meant. New slides
  are saved with `color: '#ffffff'`. `src`, when present, stays an http(s) URL.
- `slidesKey` covers `color` as well; for a slide without `color` the key is the same text as before, so a
  saved slide show's video stays current.
- Encoder: each slide is filled with its colour, then its picture drawn `cover` if it has one.
- Editor: the canvas shows the slide's colour, with its picture on top if any. Each slide row gets a colour
  input and a background-picture button (pick, or remove when set); the thumbnail shows the colour and
  the picture. PNG, JPEG or WebP only, as today.

## Left to the builder

- The row's exact controls and copy, within the slides panel's style.
