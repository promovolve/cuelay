# Demo site: check an export locally, in IMA and in Cuelay's player

## Why

The owner wants to test the real workflow on their own machine: design, **Export**, put the files where a host would serve them, then see the ad on a believable page in a VAST player (Google IMA) and in Cuelay's own player (`<cuelay-video>`). It checks the export, not the editor's preview.

## What

- **`/demo/`** (`demo/index.html`) is the front door. It shows:
  1. **The steps.**
     - Export with Base URL `<this origin>/export/`. The page shows this URL with a Copy button.
     - Unzip into `dist/export/`, emptying it first.
     - If the README.txt says so, copy a local video next to `ad.json`.
     - Reload this page.
  2. **What it finds in `dist/export/`.** Each `vast/*.xml` gets a **Play in IMA** button, and `ad.json` gets a **Play in Cuelay player** button. Each VAST tag also gets **Play in Cuelay player (tag)**, since `<cuelay-video tag=…>` plays a tag without IMA.
  3. **Problems it can see.** It says so plainly when:
     - `dist/export/` is empty;
     - there's no `ad.json` because a QR code has no URL: the page shows the export README.txt's own line. An ad with no video of its own has no `ad.json` either, but its tags play in both players, so that isn't a problem;
     - `ad.json` names a local video that isn't in `dist/export/`;
     - a tag points at an overlay on another Base URL.
- **`/demo/article.html?tag=/export/vast/<id>.xml`** is a news-article page with an in-article video player. It plays the tag through IMA, reusing `probe/host.ts` and keeping that page's element ids. The player shows a ▶ Play button, because IMA needs a tap. The IMA log sits folded under the article.
- **`/probe/shop.html`** (Fake Mart) takes `?src=` (an `ad.json`) and `?tag=`, as it already takes `?slot=`. Its player gets `sticky`, so the corner box shows when you scroll past it.
- **The listing comes from the dev server.** `GET /demo/exports.json` returns `{ files: string[] }`, the paths under `dist/export/`, so the page knows what's there.

## Non-goals

- Not in `npm run build`: it's a local, dev-server-only demo.
- No zip handling, no CLI, no Endcapt.
- No new editor button. The editor's Export is used as it is.

## Approaches

- **Unzip into `dist/export/`, then open `/demo/` (picked):** the README's own procedure, with a front door.
- **Drag the zip onto the page:** rejected. IMA fetches the tag over the network, so it would need a service worker, and it skips the hosting step.
- **`npm run demo -- ad.zip`:** rejected. It's the picked approach plus a CLI.

## Left to the builder

- The look of the article and index pages: plain and believable, matching `shop.html`'s style.
- Link the demo from the README's Quick start, replacing its steps 4–5.
- Test the `exports.json` middleware's path handling, so it never lists or serves outside `dist/export/`. Test the index page's checks: no `ad.json`, missing local video, empty folder.
