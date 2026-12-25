# How Cuelay works: from editor to played ad

## Overview

Cuelay turns a design into static files: an `ad.json` (played by `<cuelay-video src>`, built as `dist/cuelay-video.js`) and, only for a project with tags, one `overlay.html` per ad and one VAST XML file per place the ad runs. Any host that serves static files can serve them, and any SIMID-capable player (Google IMA, for one) plays them. There is no Cuelay server at play time.

```mermaid
flowchart TD
  subgraph build["1 · Build, on a developer machine: npm run build"]
    rt["src/runtime/ · overlay runtime"] -- "a string" --> dist
    qr["src/qr/ · QR encoder"] -- "a string" --> dist
    ed["src/editor/ · editor UI"] -- "bundled" --> dist["dist/: editor-[hash].js with the runtime and QR script inside as strings; fonts, harfbuzz wasm; editor/, probe/"]
  end
  subgraph design["2 · Design and export, in the browser"]
    proj["Project (.cuelay file): creative, tags with VAST snapshots, images"] -- "Export" --> zip["[name].zip: ad.json when there is a video; overlay.html = creative JSON + QR script + runtime; vast/[tag].xml per tag; assets/, subset fonts, README.txt"]
  end
  subgraph play["3 · Play, on any static host and SIMID player"]
    host["Host (a bucket or a CDN)"] --> player["Player (Google IMA): plays the agency's video"] --> overlay["overlay.html: draws over the video"]
    host --> cv["cuelay-video element: plays ad.json (dist/cuelay-video.js)"]
  end
  dist -- "strings pasted in" --> zip
  zip -- "upload the zip's files" --> host
```

The pieces:

| Piece | What it is | Where it runs |
| --- | --- | --- |
| Editor | The design tool: layers, timeline, tags, export | In the browser, from `dist/editor/index.html`. No backend; a project is saved as a `.cuelay` JSON file you download. |
| Creative | The design as data: frame size, layers, player events (shrink, extend, scanned), fonts | JSON, inside the project and inside every `overlay.html` |
| Overlay runtime | The script that draws the creative over the video and talks SIMID to the player | Inside `overlay.html`, in the player's iframe |
| QR script | The QR encoder and drawing | Inside `overlay.html`, only when the creative has a QR layer |
| Tag | One place the ad runs: a snapshot of the agency's VAST (video files, tracking URLs, click-through) plus that tag's text variables | Inside the project; exported as `vast/<tag>.xml` |
| Probe | A test page that plays a tag in Google IMA and logs every event | `dist/probe/index.html` |

The same renderer (the Stage, `src/runtime/stage.ts`) draws the editor's canvas and the played ad, so what the editor shows is what the player shows.

## The build

`npm run build` (Vite) compiles the editor, the probe and the player (`dist/cuelay-video.js`, the script behind `<cuelay-video>`) into `dist/`. The overlay runtime and the QR script are not separate files there: each is compiled into a string inside the editor's own JavaScript, which the editor pastes into every `overlay.html` it exports.

| In `dist/` | From | What it is |
| --- | --- | --- |
| `editor/index.html` | `editor/index.html`, `src/editor/` | The editor page |
| `probe/index.html`, `probe/overlay.html`, `probe/creative.html`, sample `*.xml` | `probe/` | The IMA test page and its sample tags |
| `assets/editor-<hash>.js`, `.css` | `src/editor/` and everything it imports | The editor's code, with the runtime and QR strings inside it |
| `assets/*.ttf`, `*.OFL.txt` | `src/fonts/files/` | The curated fonts and their licences |
| `assets/harfbuzz-subset-<hash>.wasm` | `harfbuzzjs` | Cuts each font down to the characters an ad uses, at export |

How the two inner bundles are made (`vite.config.ts`, `bundle()`): while Vite builds the editor, a plugin runs a second, separate Vite build for each and hands the result to the editor's code as `virtual:cuelay-runtime` and `virtual:cuelay-qr`. Each starts with Cuelay's one-line Apache-2.0 notice, so every exported ad carries it.

- **Runtime**: `src/runtime/main.ts` and what it imports (SIMID session, Stage, timing, layout), one minified script.
- **QR script**: `src/qr/main.ts` (encoder and SVG drawing), one script that keeps the encoder's MIT notice. It sets a global the runtime looks for, so an ad without a QR layer doesn't carry it.

One consequence: an editor exports the runtime it was built with. An old editor on the host exports old overlays, however new the source is. That is why the toolbar shows the build label, `__BUILD__`: the short commit hash, plus `-dirty` when the working tree had uncommitted changes.

`base: './'` makes every path relative, so `dist/` works under any folder of any host.

## The export

Export downloads one zip, `<project name>.zip`, built in the browser (`src/export/export.ts`). Its files go to the Base URL set in the Export menu, paths kept.

| File | Holds | Made from |
| --- | --- | --- |
| `overlay.html` | The creative as JSON, the QR script (only with a QR layer), the runtime. All inline: nothing is fetched before the player's start-up message is answered. | The creative + the runtime and QR strings in the editor |
| `vast/<tag>.xml` | One VAST 4.2 InLine ad per tag (below) | The tag's snapshot + the Base URL |
| `assets/<name>` | Images the creative uses (png, jpg, webp, svg) | The project's own files |
| `assets/font-<id>-<checksum>.ttf` + `.OFL.txt` | Each curated font the ad uses, cut down to the characters it shows, and its licence | The curated fonts, subset with harfbuzz |
| `README.txt` | The tag URLs for ad ops, how to host (content types, CORS), what a QR code shows, the fonts | The project |

A font file is named by a checksum of its bytes, so a CDN that cached an older subset can never serve it to an overlay that needs new characters.

**Inside `vast/<tag>.xml`.** When a tag is added, the editor fetches the agency's VAST once, follows any Wrappers to the InLine ad and keeps that snapshot in the project; export never fetches it again. The written file holds:

- Every measurement URL of the snapshot, verbatim: Impression (plus the tag's extra ones), Error, ViewableImpression, AdVerifications, TrackingEvents, ClickTracking.
- The agency's `<MediaFile>`s, unchanged: the video still comes from the agency.
- One `<InteractiveCreativeFile apiFramework="SIMID">` pointing at `<Base URL>overlay.html`; `variableDuration="true"` when the creative can extend the ad.
- `<AdParameters>`: JSON with the skip offset, the tag's text variables, its answer link and its QR URL, e.g. `{"skipOffset":5,"vars":{"price":"¥980"},"qr":"https://shop.example/scan"}`. A QR code shows `qr` first, then its layer's own URL, then the `ClickThrough`; any other clickable layer opens `click` first, the same way. Ad ops can change either in the tag without Cuelay.
- The click-through (the tag's own, else the snapshot's), and the skip offset as `skipoffset`.

Before writing anything, export checks the Base URL (https, ending in `/`), the tag ids, every URL, and that each QR layer has a URL short enough to encode.

## At play time

The player runs the show: it fetches the tag, plays the agency's video and opens `overlay.html` in an iframe over it. From then on the overlay only answers the player's messages and asks for things (a shrink, a click-through) through SIMID.

```mermaid
sequenceDiagram
  participant H as Host (a bucket or a CDN)
  participant P as Player (Google IMA)
  participant O as overlay.html (iframe)
  P->>H: GET the tag's XML (CORS)
  H-->>P: VAST: video, tracking, overlay URL
  P->>O: opens overlay.html, plays the video
  O->>P: createSession
  P-->>O: resolve
  P->>O: Player:init (AdParameters, click-through)
  Note over O: builds the Stage from the creative JSON and AdParameters
  O-->>P: resolve (a reject = IMA AdError 900)
  P->>O: Player:startCreative
  O-->>P: resolve
  loop many times a second
    P->>O: Media:timeupdate
  end
  Note over O: draws layers on time, scaled to the player's size
  O->>P: Creative:requestResize (the shrink, in steps)
  O->>P: Creative:clickThru (a layer clicked)
```

What happens inside the overlay (`src/runtime/overlay.ts`):

- **At `Player:init`** it reads the creative JSON from its own page, reads `AdParameters` (skip offset, text variables), fills each `{name}` with the tag's value and builds the Stage. If anything there fails, it rejects init, and IMA reports AdError 900. An editor older than the creative's layer kinds causes exactly that.
- **On every `Media:timeupdate`** it moves its clock to the video's time and shows or hides each layer by its timing.
- **At a shrink's start** it sends `Creative:requestResize` with the video's new size, in steps over the shrink's Takes time. The panels follow the size the video is at each step. A player that refuses gets the shrink's fallback: skip that part, or show its layers over the full video.
- **Sizes**: the Stage sets `--u`, one design pixel in this player (the design frame fitted into the player). Every length in the design is a multiple of it, so a 640×360 design draws at 0.56 on a 361×203 iPhone player and at 3× on a 1920×1080 one.
- **Clicks** on a layer with a click URL (or a QR code) send `Creative:clickThru`. Depending on the player, the player or the overlay opens the page.

## Screens: a playlist and member scans

A screen (a TV in a shop, a school's hall display) plays ads in turn with `<cuelay-video>` (`dist/cuelay-video.js`), not with a SIMID player. That player can also show a **member scan**: the reply layers an ad shows when someone scans its QR code on that screen. Nothing in SIMID or IMA reports a scan, so this works only here, and only with a host that does four things:

1. **Turns it on in the editor**: `mountApp(root, { scans: true })`. The QR panel then offers **Message after a scan** (one press adds text or an image) and **Simulate a scan**.
2. **Gives the player a playlist**: `el.playlist = [ad, …]`, each an `Ad` (`src/player/slot.ts`: `videoUrl`, `creative`, `adParameters`, and `booking`, the host's own id for that ad on that screen).
3. **Knows who scanned which code where.** Before the playlist gets an ad, the host points its QR layer (its `click.url`) at its own server, one link per ad and screen, so a scan names both. Whether the scanner is a member (signed in on the host's site, say) is the host's to decide.
4. **Tells that screen**: over its own channel (server-sent events, a WebSocket), then `el.scanned(booking, age)`, `age` being the seconds since the scan.

The reply shows only if `booking` is the ad playing now, from a scan made during this play: a scan from an earlier round of the same ad shows nothing. Endcapt is a host that does all four (its `/q/` links, the owner's site claiming the scan, `/screen/events`).

## SIMID wiring

Every SIMID message goes through one of three files: `src/protocol/session.ts` carries them, `src/runtime/overlay.ts` turns the player's into drawing, `src/runtime/player-track.ts` turns the creative's events into requests.

**The session.** `connectToParent` sends `createSession` on load, takes messages from the parent window only, checks each against the spec's shapes (`src/protocol/messages.ts`) and answers every player request exactly once. A creative request times out after 5 s; an init or start handler after 1 s.

**Player → overlay, answered**

| Message | Wired to | What happens |
| --- | --- | --- |
| `Player:init` | `init` handler, `overlay.ts` | Reads `AdParameters` and the creative JSON, fills the variables, builds the Stage and the event track, adds the skip button when `skippableState` is `adHandles`. Any throw → `reject` 1100, which IMA reports as AdError 900. |
| `Player:startCreative` | `startCreative` handler | Starts the 50 ms draw loop. |
| `Player:resize` | the session | Stores the new sizes and resolves. Nothing redraws: CSS already follows the player's size. |
| `Player:adSkipped`, `Player:adStopped`, `Player:fatalError` | `destroy` | Resolves, removes everything, closes the session. |

**Player → overlay, notifications**

| Message | Wired to |
| --- | --- |
| `Media:timeupdate` | Sets the overlay's clock to the video's time and redraws: layers show and events start on this time. |
| `Media:pause`, `Media:play` | Pause or restart the clock. |
| `Media:durationchange` | Records the real video length; re-sends an extend so the ad isn't cut short. |
| `Media:ended` | Ends an extend window. |
| `Player:log`, app background and foreground, `Media:playing`, seeking, seeked, stalled, volumechange, error | Checked, then ignored. |

**Overlay → player, requests**

| Request | Sent when |
| --- | --- |
| `createSession` | On load. |
| `Creative:requestResize` | A shrink: one request per step, 30 a second over its Takes time, and the same steps back at its end. Carries `fullscreen` and `videoDimensions` too, which IMA needs. |
| `Creative:requestPause`, `requestPlay` | A pause event (a question card): pause at its start, play after its duration or the viewer's answer. |
| `Creative:requestChangeVolume` | A mute event: muted at its start, unmuted at its end. |
| `Creative:requestFullscreen`, `requestExitFullscreen` | A fullscreen event, only when `fullscreenAllowed`. |
| `Creative:requestChangeAdDuration`, `requestStop` | An extend event, only when `variableDurationAllowed`. |
| `Creative:requestSkip` | The viewer presses the overlay's skip button. |
| `Creative:clickThru` | A click on a clickable layer or a QR code. With `navigationSupport: adHandles` the overlay opens the page itself first. |
| `Creative:log` | Refused requests (`refused shrink shrink-1: …`), QR codes not drawn, poll answers. |

A **scanned** event sends no request: its layers show for its `duration` when the host tells the overlay a scan of this ad arrived (`mountOverlay(…).scanned()`; a store screen does, through `<cuelay-video>`). In IMA or SIMID nothing tells it, so its layers never show. It belongs to a QR layer (`qr`), the code the member scans, and an ad has one. In the editor it is turned on in that QR layer's panel (**Member scan → Show a reply when a member scans**), offered only when the host says it reports scans (`mountApp(…, { scans: true })`); deleting the code deletes it and its reply layers, and a hidden code ships without them. The timeline draws it, and its reply layers, over its QR code's span plus `duration` (when a reply can be on screen), following the code; the canvas shows the reply layers while the QR code, the scan or a reply layer is selected, and in the preview, **Simulate a scan** shows them from that moment, as a store screen would.

A refused request is logged, and the event's fallback decides its layers: **skip this part** hides them, **show anyway** draws them over the full video. Defined in `messages.ts` but never sent yet: `Creative:getMediaState`, `requestNavigation`, `reportTracking`, `Creative:fatalError`.

## Layers: how each is built

There are no web components: the Stage builds every layer once, as plain DOM, from the creative JSON (`renderLayer` in `src/runtime/stage.ts`). After that only data attributes and a few inline styles change.

Every layer starts as the same two elements:

```
div.cuelay-layer          position and size from the box's pins, in design pixels (× --u)
  data-layer="qr-4"         data-phase = before | on | after   (set by timing)
  data-enter="fade"         data-exit="fade"                   (CSS poses in and out)
  data-click, role="link"   (with a click URL, or for a QR code)
  └─ div.cuelay-inner     fill, radius, border, opacity from the layer's style
       └─ the kind's own content
```

Showing and hiding is all CSS: each draw, `stage.update(t)` works out every layer's phase at the video's time and writes `data-phase`; the stylesheet (`STAGE_CSS`) hides `before` and `after` in the enter or exit pose, over the layer's own transition (0.3 s unless its 切り替え sets 0.1–3 s).

| Kind | What goes inside the inner div |
| --- | --- |
| Box | Nothing: the inner div's fill, radius and border are the box. |
| Text | The text as `textContent`, with font, size, weight, colour, alignment and line height as inline styles. |
| Image | An `<img>` filling the box, `object-fit` from Fit, `alt` = the layer's name. |
| QR code | An `<svg>` from the QR script: a background rectangle and one path of dark modules, fitted and square in any box. Missing script or a URL that can't be encoded: nothing drawn, a `qr … not drawn` log line. |
| Marquee | A `<span>` in a clipped div; each draw sets its `left` and `transform` from the video time alone, so it crosses once between In and Out. |
| Question card | A `<p>` with the question, a `<button>` per choice, an optional quiet Skip, a hidden thank-you `<p>`. A choice counts only while the card is on; then the thank-you shows for 2 s, or the card goes. |

**Panels.** A panel (`band`) takes its place from its shrink, not its box: `stage.video(shrinkId, scale)` sets it in percent of the player at every resize step. Its inner div is laid out at the panel's final size and pinned to the far edge, so its content doesn't squash while it grows. A layer in a panel (`inBand`) is appended to that inner div and placed relative to the panel, so it moves with it.

Every word reaches the page through `textContent` or a style property; nothing in a creative is parsed as HTML.

## Extending Cuelay

Most extensions are data first: describe the new thing in the creative JSON, teach the parser to accept it, teach the Stage or the event track to play it, then give the editor a way to make it. The lists below are every file the latest additions touched (the marquee and shape layers, the extend event). `npm run typecheck` flags switches with no default case; the ones with a default it can't flag, so go through the whole list.

### Add a layer kind

1. **Shape**: add the kind to the `Content` union and to `KINDS` in `src/creative/creative.ts`.
2. **Parser**: a case in `content()` there, checking every field with the existing helpers (`str`, `num`, `colour`, `oneOf`, `textStyle`). Add any rule for where it may sit (the marquee: in/out timing only, never in a panel). Bad input must fail with a path, never pass silently.
3. **Drawing**: a case in `renderLayer`, `src/runtime/stage.ts`. Write into the inner div; text through `textContent`; lengths through `u(n)` so they scale with the player. If it changes over time, update it in `update(t)` from the time alone, as the marquee does.
4. **Text variables**: if it shows words, a case in `mapStrings`, `src/creative/variables.ts`, so `{name}` gets filled.
5. **Fonts**: if it shows words, a case in `styled()`, `src/fonts/export-fonts.ts`, so the export subsets its font.
6. **Editor defaults**: an entry in `DEFAULTS` and a case in `newContent`, `src/editor/actions.ts` (name, size, starting content, style).
7. **Toolbar**: an icon in `src/editor/icons.ts` and an Add button in `src/editor/app.ts`.
8. **Properties**: a section for its fields in `src/editor/properties.ts`.
9. **Export**: only if it needs files or checks of its own. The QR code needed both: the QR script in `overlay.html` and a check that its URL fits (`src/export/export.ts`).
10. **Tests**: next to each file (`creative.test.ts`, `stage.test.ts`, `panels.test.ts`, …).

### Add a player event

An event is something the creative asks the player to do at a time (shrink, pause, mute, extend). There is no fullscreen event: a browser grants fullscreen only inside a viewer's tap, never at a time.

1. **Shape and parser**: the `PlayerEvent` union and its parse in `src/creative/creative.ts`, with a `fallback` like the others.
2. **Requests**: in `src/runtime/player-track.ts`, the SIMID request in `startRequest` and the undo in `endRequest`. If the player can forbid it up front, refuse it in `fire()` from the environment data, as fullscreen and extend do.
3. **Editor**: its default in `addEvent` (`src/editor/actions.ts`), its entry in the Player row's menu (`src/editor/timeline.ts`), its canvas label (`src/editor/canvas.ts`), its fields in `eventFields` (`src/editor/properties.ts`).
4. **VAST**: only if the tag must say so. An extend sets `variableDuration="true"` (`src/vast/write.ts`).

### Use a new SIMID message

- **From the player**: its payload and validator in `InboundPayload` and `inbound`, `src/protocol/messages.ts`. If the player expects an answer, add it to `PLAYER_REQUESTS` and give it a case in `onPlayerRequest`, `src/protocol/session.ts`. Then listen with `session.on(...)` in `src/runtime/overlay.ts`.
- **To the player**: its arguments in `CreativeRequestArgs` (`messages.ts`), then call `session.request(...)`. It never throws: check `ok` and log a refusal, as `player-track.ts` does.

### Rules that keep it working in players

- Only init may fail: its reject tells the player. After it, a throw has no reply to carry it, so the player never hears of it; catch it and log it with `session.log`.
- Nothing from a creative or a player is trusted: parse it, and put words on the page with `textContent` only.
- `overlay.html` fetches nothing before init is answered. Anything big goes in a separate inline script, loaded only when used (the QR script's pattern).
- Lengths in design pixels through `u(n)`, never raw `px`, or the layer breaks on a small player.

### After a change

1. `npm run typecheck` and `npm test`.
2. `npm run dev` (add `HTTP=1` for plain http on localhost), try it in the editor and its preview sizes, then play a tag in the probe.
3. To ship: `npm run build`, upload `dist/`, check the build label, and export again. The runtime lives inside the editor, so old exports keep the old runtime.

## Hosting and testing

One static bucket can hold the editor, the probe and the exported ads, laid out like this:

| Path | Upload | Open |
| --- | --- | --- |
| `/editor/`, `/assets/`, `/probe/` | `dist/` as it is | `<bucket>/editor/index.html` |
| `/export/` | The export zip's contents | Tag: `<bucket>/export/vast/<tag>.xml` |

What the host must do:

- **Content types**: `.xml` as `application/xml`, `.html` as `text/html`, `.ttf` as `font/ttf`.
- **CORS for the tag**: IMA fetches `vast/*.xml` from its own frame on `imasdk.googleapis.com`, with credentials. The host must answer with that exact origin in `Access-Control-Allow-Origin` plus `Access-Control-Allow-Credentials: true`; `*` fails.
- **Full paths**: some hosts (Cloudflare R2's r2.dev, for one) serve no `index.html` for a bare folder, so link the file itself.

The release routine:

1. `npm run build`, upload `dist/`.
2. Open the editor on the host, hard-refresh, check the build label matches the commit.
3. Export with the Base URL set to the host's `/export/` folder, upload the zip's contents there.
4. Play the tag.

Before a host, try an export locally: run the dev server, open `http://127.0.0.1:5173/demo/`, export with the Base URL it shows and unzip into `export/` at the top of the project. The page lists each tag with a button to play it in IMA (a news article) and in Cuelay's player (a shop page, sticky), and names the usual mistakes: a zip unpacked into a subfolder, a tag exported for another Base URL, a video missing next to `ad.json`.

Where to play it:

- **Probe**: `<bucket>/probe/index.html?tag=/export/vast/<tag>.xml`. It logs IMA's events, the inner error of any AdError, and the video's size every 200 ms. On iPhone add `&iosplayback=own`.
- **IMA Video Suite Inspector**, Google's test player: the web version (paste the tag URL in the VAST tag box) and the iOS app.
- **iOS Simulator** (Xcode): Safari in the simulator plays the probe; a page on `127.0.0.1` can stand in for the player at any size.

Players cache `overlay.html`. After an upload, add `?v=2` (any new value) to the tag URL to be sure a phone fetches the new files.
