# QR code layer — design

Owner request, 2026-11-16. Extends the main spec `docs/superpowers/specs/2026-11-14-cuelay-design.md`.

## Intent

Video ads run more and more on TVs, where nobody can click. A QR code is how a viewer acts on the ad there: they scan it with their phone. The owner's purpose is **attribution**: scans must tell which campaign the viewer came from. The owner's rule: **a QR code goes where a click goes** ("it's same as click url"). Each tag's VAST already carries its own click-through, after whatever the ad server and wrappers add (campaign IDs, per-view IDs). So the code is drawn while the ad plays, from the URL the click would use at that moment.

## Goals

- A new layer kind, **QR code**, placed, sized, timed, animated, bound to events and put in squeezeback bands like any other layer.
- The code encodes exactly the URL a click on the layer would open: the layer's own click URL if it has one, otherwise the ad's click-through, which the player hands the ad at start (`creativeData.clickThruUrl`, already used by `src/runtime/overlay.ts`).
- The code is encoded and drawn at play time in the exported ad, the preview and the editor canvas, by the same renderer (product principle: what you preview is what ships).
- Ads without a QR layer don't change at all: same `overlay.html`, same script, same size.

## Non-goals

- A QR address separate from the click URL, and `{variables}` in click URLs. Campaigns differ through each tag's click-through.
- Logos or images in the middle of the code, rounded dots, gradients and other styling beyond two colours.
- Short-link services, redirects or scan counting run by Cuelay (static only, no server; see PRODUCT.md and memory "Cuelay is not a platform yet").
- Text modes other than bytes (kanji or numeric modes): URLs are bytes.

## Anti-goals

- Making every ad bigger or slower because QR exists. That is why the encoder ships only with ads that use it (Approaches, below).
- A code that scans somewhere a click wouldn't go.
- Cuelay adding viewer identifiers to the URL. Only what the designer, the tag and the ad server put there goes in (product principle: no personal data).
- Breaking the agency's measurement: a scan opens the same tracked click-through a click opens; impressions and tracking are untouched.

## Approaches (owner picked A)

- **A. The encoder ships only in ads with a QR layer.** It's a second small script that the export adds to `overlay.html` only when the creative has a QR layer. Ads without one stay at 10.2 KB gzipped. Ads with one grow by the encoder's size (estimate 3–4 KB gzipped). Costs a second bundle and an export choice.
- **B. The encoder is always in the one runtime bundle,** with the limit raised to about 15 KB. Simplest, but every ad pays for QR.
- **Rejected: drawing codes ahead of time** (in the editor or at export, as images). The click-through is only final once the ad server and player have handed it over, so it can't be drawn ahead of time.
- **Rejected: WASM.** Encoding one code is well under a millisecond in JavaScript. A WASM build plus its glue would be bigger, has to be embedded as base64 in the one-file `overlay.html`, compiles asynchronously, and can be blocked by a host page's security rules.

## Decided

- **Encoder:** vendor Project Nayuki's QR Code generator (TypeScript, MIT, https://github.com/nayuki/QR-Code-generator), trimmed to byte mode. Not an npm dependency. Its MIT notice stays at the top of the vendored file, and **must survive into every exported `overlay.html` that contains it** (MIT requires the notice in copies; esbuild keeps `/*! … */` legal comments when told to). Writing our own encoder was rejected: the error-correction maths is easy to get subtly wrong. Popular npm packages are about twice the size.
- **Correctness proof:** tests decode codes with a QR reader (`jsQR`, test-only devDependency, exact version pinned, published at least 30 days ago) and check the URL comes back exactly. They cover short, long (500-character tracking URLs) and non-ASCII (UTF-8) URLs. The tests rasterise the encoder's module matrix into a bitmap (the test DOMs have no canvas). A separate Stage test checks that the SVG path draws exactly the dark modules of that matrix.
- **Error correction level:** M (15%). It is the usual choice for URLs on screens: it survives video compression and moiré without making the code much denser.
- **Content:** `{ kind: 'qr'; color: string; background: string }`. Defaults: black on white. The URL is not in the content; it comes from the click rule below.
- **Which URL:** the same resolution as a click: `layer.click?.url ?? creativeData.clickThruUrl`. The QR layer keeps the existing Click section (a URL, or empty for the ad's click-through). One shared helper resolves the URL for both the click and the code, so the two can't drift.
- **Click:** a QR layer is always clickable, by its content kind, even with no `click` field. On players that allow clicks, clicking the code opens the same URL it encodes, through `Creative:clickThru`.
- **Drawing:** an inline SVG built with DOM calls (`createElementNS`, attributes set by name), never parsed from a string (stage.ts: nothing parsed as HTML). One `<path>` for the dark modules on a background `<rect>`. The SVG's viewBox includes the 4-module quiet zone scanners need, and `preserveAspectRatio` keeps the code square and centred in any box. `shape-rendering="crispEdges"`, no blur. The Stage draws the code once the click-through is known (after `Player:init`); a layer with its own click URL can draw at once.
- **No URL, or a bad one:** if there's no URL (no click URL and the player gave no click-through), or it isn't http(s), or it's too long for any QR version at level M, the layer is not drawn and the runtime logs a `Creative:log` line saying why. The same goes when the encoder global is missing. Nothing ever throws, and the runtime's own tests run without the encoder.
- **Export check:** the export refuses when a QR layer has no click URL and some tag has no click-through, with a path-named error such as `tags[1] "Spring – Osaka": QR "Offer code" has no URL: give the layer a click URL or the tag a click-through`. It can't check what the ad server and player finally hand over; that's logged at play time.
- **Shipping:** two bundles from the existing Vite plugin pattern: the runtime as today, and `virtual:cuelay-qr`, an IIFE built from the same vendored module that sets one global encoder function. The runtime's Stage looks that global up when it draws a QR layer. The export inlines the QR script before the runtime script in `overlay.html` only when some layer is a QR layer. The editor imports the same module as ordinary code at start-up and sets the same global, so canvas and preview always have it, even when a layer becomes a QR layer mid-session.
- **Size limits:** the runtime keeps its 12 KB gzip test, for the runtime bundle alone. The QR script gets its own gzip test: its measured size rounded up to the next KB, stated in the plan for the owner to see. An export test checks that an ad without a QR layer gets no QR script.
- **Editor:** "QR code" in the toolbar's Add group. New layer: 200 × 200 design px, centred like other new layers, black on white. The box isn't locked square: the code stays square and centred inside it. Properties: the two colours, and the existing Click section, whose hint says the code encodes this URL, or the tag's click-through when it's empty. The canvas and the preview draw the code for the layer's click URL, or else the selected tag's click-through; the preview hands that click-through to its fake player at start, as a real player would. With neither, the canvas shows the layer's empty box and the properties say "No URL yet: set a click URL, or select a tag with a click-through".
- **Scannability hint:** the properties show how many modules wide the code is. Module px = the shorter side of the layer's box in design-frame px ÷ (modules + 8, the quiet zone). The box is stored in frame px even inside a band, so the same formula holds there. When a module would be under 4 design px: "Small modules are hard to scan from a sofa: make the layer bigger or the URL shorter". Tracking click-throughs are often long, so this hint will matter.
- **Untrusted files:** a QR URL is encoded, never fetched, so the trust and allow-list logic for images and fonts doesn't change.

## Left to the builder

- Exact global name for the encoder, and how the editor installs it.
- How the trimmed encoder is cut down, as long as byte mode, level M and all versions 1–40 stay correct and the decode tests pass.
- The toolbar icon, and exact copy beyond what is quoted here.
- Where the module-size hint sits in the properties panel.
