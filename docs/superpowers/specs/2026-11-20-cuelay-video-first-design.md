# Cuelay: the ad plays in `<cuelay-video>` first; VAST tags are optional

Status: draft for the owner's approval, 2026-11-20.

## Why

A Cuelay ad is an overlay on a video. Today the only way out of the editor is the VAST export: the
video, the click-through and the text variables live on a **tag**, and the reference video the
designer works on is a separate thing that may be a file on their computer, kept by name only.

In a host that plays ads with Cuelay's own player, `<cuelay-video>`, the VAST does nothing: the
player needs the video's address, the overlay, the click-through and the AdParameters, and the tag is
only a roundabout way to type them in. Worse, the video designed on and the video that plays come
from two places and drift apart (seen 2026-11-20: a 30 s film on the canvas, a 1:55 video in the
tag, booked anyway). And a reference kept by name shows a black canvas when the project is reopened,
or opened by anyone else.

So: the ad itself has a video, a click-through and text variables, and plays in `<cuelay-video>`;
tags, and their VAST, become an option for delivering through someone else's player.

## Goals

- The ad's video is the video that plays in `<cuelay-video>`; what the designer sees is what plays.
- The default export plays in `<cuelay-video>` with no VAST.
- VAST export stays, optional, exactly as today, for every project that has tags (owner).
- A host can supply its own file chooser for videos and images, and can hide tags.
- Every project saved today opens unchanged.

## Non-goals

- No change to how a tag's VAST is built, checked or exported.
- No upload or storage in Cuelay: standalone Cuelay has no server (unchanged).
- No transcoding of videos.

## Anti-goals

- Nothing in Cuelay names or assumes a particular host (owner: Cuelay keeps no dependency on Endcapt).
- Standalone Cuelay must not get worse: the computer's file dialog, local reference videos and images
  kept in the project all work as now.

## Approaches considered

1. **A tag switcher in the host** (the owner's first idea): the host lets the designer switch the
   player between the tags' VAST videos. Fixes the blank canvas, but keeps the tag as the carrier of
   the video in a host that never uses the VAST.
2. **The host hides tags and builds one behind the scenes.** No change to Cuelay's model, but the
   roundabout stays, and click-through and variables still have no home without a tag.
3. **The ad has its own video, click-through and variables; tags are optional (chosen).** One place
   for what plays; VAST is an add-on. Costs a small project-format addition and a new export file.

## Design

### The ad's video, click-through and variables

- The ad's video is the project's existing `reference` (no rename in the file format). The editor's
  **Video** menu already sets it. With a `url` it plays anywhere; without one (a local file, standalone
  only) the export names the file and the designer copies it next to `ad.json`.
- The project gains three optional fields (format version stays 1; old files load as they are):
  `clickThrough?: string` (an http(s) URL), `variables?: Record<string, string>` (name → default
  value, names as `NAME` in `variables.ts`) and `answers?: string` (the survey answer link, the same
  rule as a tag's, `answerLinkProblem`), so a question card works in `ad.json` without tags.
- **My call:** they are edited in the right-hand panel when nothing is selected (today it says
  "Select a layer to edit it."): an **Ad** panel with the click-through, "Text variables, one
  name = value per line" and the answer link, the same controls the tag panel uses.
- A tag keeps its own click-through, variables and answer link. For a tag: its click-through
  override, else the agency's (unchanged); its variables over the ad's (the ad's become the tag's
  defaults); its answer link, else the ad's.
- The duration and size checks a tag runs today compare the tag's video with the ad's design
  (unchanged).

### The default export: `ad.json`

- Every export writes `ad.json` and the files it names:
  `{ "video", "creative", "clickThrough"?, "adParameters" }`, the same shape `<cuelay-video>` already
  reads from a host (`checkAd` in `probe/slot.ts`). `video` is the reference's URL, or its file name;
  `adParameters` is the AdParameters JSON with the ad's variables as `vars` and its answer link as
  `answers`; image and font `src`s
  are relative (`assets/…`) or http(s), as in the creative today.
- `overlay.html` and `vast/<tag>.xml` are written only when the project has tags. `README.txt` says
  how to play `ad.json`, and, when there are tags, how to serve the VAST as now.
- **My call:** a project without a video and without tags can't be exported (it has nothing to
  play). A project without a video but with tags exports as today, VAST only, with no `ad.json`
  (each tag's VAST carries its own video), so every project that exports today still does.

### `<cuelay-video src="…/ad.json">`

- `<cuelay-video>` moves out of `probe/` into `src/` and is built as one script,
  `dist/cuelay-video.js`, so a page can load it. It gains `src="…/ad.json"`; `tag=` and `slot=` keep
  working. Relative `src`s in `ad.json` are resolved against its URL, as `tag=` does for
  `overlay.html`.

### Host hooks (`AppDeps`, generic)

- `chooseFile?: (kind: 'video' | 'image') => Promise<Chosen | null>`, where
  `Chosen = { url: string; name: string; width: number; height: number; duration?: number }`
  (`duration` for a video). When given, **Pick a video file…** and the image button call it instead
  of the computer's file dialog: a video becomes the reference `{ name, url, width, height, duration }`;
  an image becomes an image layer whose `src` is the `url` (no bytes in the project). `null` means
  the designer cancelled. A failure is shown like any other. The host's chooser is then the only way
  in: the Video menu's and the start card's "or paste an MP4 URL" field is hidden too (a host that
  supplies files decides where files come from).
- With `chooseFile` set, a video or image dropped on the editor is not taken in: the editor says
  "Use the Video menu or the image button to add files." (a `.cuelay` drop is the host's business,
  as now).
- `tags?: boolean` (default `true`). `false` hides the Tags list, **Add tag** and the tag panel, and
  the export writes no `overlay.html` or VAST. A project that has tags keeps them in the file.
- The existing hooks (`project`, `save`, `fileMenu`, `exportTo`) are unchanged; `exportTo.run`
  receives the file map with `ad.json` in it.

## Left to the builder

- The Ad panel's exact layout, and whether it also shows the video's name and size.
- How the editor shows an http image while it loads or when it fails (a broken image, as for a
  missing asset today, is acceptable).
- Whether `README.txt` includes a ready-to-paste `<script>` + `<cuelay-video>` snippet.
- The tests: each hook's on and off, an old project opening unchanged, `ad.json` round-trips
  through `checkAd`, export with and without tags.
