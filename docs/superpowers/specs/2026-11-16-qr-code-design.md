# QR code layer — design

Owner request, 2026-11-16. Extends the main spec `docs/superpowers/specs/2026-11-14-cuelay-design.md`.

## Intent

Video ads run more and more on TVs, where nobody can click. A QR code is how a viewer acts on the ad there: they scan it with their phone. The owner's purpose is **attribution**: scans must tell which campaign the viewer came from. So the code's address is not one fixed link. It is whatever the tag specifies, and it differs per campaign (owner: "whatever gets specified, therefore dynamic"). The ad draws the code itself, while it plays, from the final address.

## Goals

- A new layer kind, **QR code**, placed, sized, timed, animated, bound to events and put in squeezeback bands like any other layer.
- Its address is a pattern with per-tag variables, e.g. `https://brand.example/offer?utm_campaign={campaign}`. Each tag's ad shows a code for its own filled-in address.
- The code is encoded and drawn at play time in the exported ad, the preview and the editor canvas, by the same renderer (product principle: what you preview is what ships).
- Ads without a QR layer don't change at all: same `overlay.html`, same script, same size.

## Non-goals

- Logos or images in the middle of the code, rounded dots, gradients and other styling beyond two colours.
- Short-link services, redirects or scan counting run by Cuelay (static only, no server; see PRODUCT.md and memory "Cuelay is not a platform yet").
- Ad-server macro expansion inside the static VAST. Values reach the ad through the tag's variables in AdParameters (§6.4). Whether a given ad server expands macros there is ad ops' concern, not Cuelay's.
- Text modes other than bytes (kanji or numeric modes): URLs are bytes.

## Anti-goals

- Making every ad bigger or slower because QR exists. That is why the encoder ships only with ads that use it (Approaches, below).
- A code that silently scans to the wrong place, e.g. with `{campaign}` left unfilled. An address that isn't a valid http(s) URL after filling is never drawn.
- Cuelay adding viewer identifiers to the address. Only what the designer and the tag specify goes in (product principle: no personal data).
- Breaking the agency's measurement: a QR layer doesn't touch the tag's impressions, tracking or click-through.

## Approaches (owner picked A)

- **A. The encoder ships only in ads with a QR layer.** It's a second small script that the export adds to `overlay.html` only when the creative has a QR layer. Ads without one stay at 10.2 KB gzipped. Ads with one grow by the encoder's size (estimate 3–4 KB gzipped). Costs a second bundle and an export choice.
- **B. The encoder is always in the one runtime bundle,** with the limit raised to about 15 KB. Simplest, but every ad pays for QR.
- **Rejected: drawing codes ahead of time** (in the editor or at export, as images). That can't follow an address that is only known when the ad plays, which is the owner's requirement.

## Decided

- **Encoder:** vendor Project Nayuki's QR Code generator (TypeScript, MIT, https://github.com/nayuki/QR-Code-generator), trimmed to byte mode. Not an npm dependency. Its MIT notice stays at the top of the vendored file, and **must survive into every exported `overlay.html` that contains it** (MIT requires the notice in copies; esbuild keeps `/*! … */` legal comments when told to). Writing our own encoder was rejected: the error-correction maths is easy to get subtly wrong. Popular npm packages are about twice the size.
- **Correctness proof:** tests decode the drawn code with a QR reader (`jsQR`, test-only devDependency, exact version pinned, published at least 30 days ago) and check the address comes back exactly. They cover short, long and non-ASCII (UTF-8) addresses.
- **Error correction level:** M (15%). It is the usual choice for URLs on screens: it survives video compression and moiré without making the code much denser.
- **Content:** `{ kind: 'qr'; address: string; color: string; background: string }`. `address` is the pattern; `fillVariables` already fills every string in a layer's content per tag, so per-tag values need no new code. Defaults: black on white.
- **Drawing:** an inline SVG built with DOM calls (`createElementNS`, attributes set by name), never parsed from a string (stage.ts: nothing parsed as HTML). One `<path>` for the dark modules on a background `<rect>`. The SVG's viewBox includes the 4-module quiet zone scanners need, and `preserveAspectRatio` keeps the code square and centred in any box. `shape-rendering="crispEdges"`, no blur.
- **Invalid address:** after filling, if the address isn't an http(s) URL (`isHttpUrl`, as for click URLs), or is too long for any QR version at level M, the layer is not drawn and the runtime logs a `Creative:log` line saying why. In the editor, the layer's properties say why too.
- **Click (my call):** a QR layer is always clickable, by its content kind; it has no `click` field and no Click section. A click sends `Creative:clickThru` with the **filled** address as `url`, the same message a layer's click URL sends today. The player still fires the tag's ClickTracking, so the agency's measurement is untouched. (`fillVariables` fills content strings, not `click.url`, which is why the address lives in content and the click reads it from there.)
- **Validation when a file opens (my call):** `address` must be a non-empty string of at most 2,000 characters. It isn't checked as a URL then, because `{base}/offer` is a legitimate pattern. http(s) is checked once it's filled, at play time and at export.
- **Export check (my call):** tag variables are static strings in each tag's VAST, so the export knows each tag's final address. It refuses when a tag's filled address isn't http(s) or is too long for a QR code, with a path-named error such as `tags[1] "Spring – Osaka": QR "Offer code" address is not an http(s) URL after filling: {campaign} is not set`. A code that would never draw for a whole campaign is the "scans wrong" failure the anti-goals rule out. The editor's tag warnings show the same problem before export.
- **Missing encoder (my call):** if the encoder global isn't there, the Stage doesn't draw the layer and logs why. It never throws. The runtime's own tests run without it.
- **New layer defaults (my call):** 200 × 200 design px, centred like other new layers; black on white; address `https://example.com/`. The box isn't locked square: the code stays square and centred inside it.
- **Module-size hint:** module px = the shorter side of the layer's box in design-frame px ÷ (modules + 8, the quiet zone). The box is stored in frame px even inside a band, so the same formula holds there.
- **Untrusted files:** a QR address is encoded, never fetched, so the trust and allow-list logic for images and fonts doesn't include it.
- **Shipping:** two bundles from the existing Vite plugin pattern: the runtime as today, and `virtual:cuelay-qr`, an IIFE built from the same vendored module that sets one global encoder function. The runtime's Stage looks that global up when it draws a QR layer. The export inlines the QR script before the runtime script in `overlay.html` only when some layer is a QR layer. The editor imports the same module as ordinary code at start-up and sets the same global, so canvas and preview always have it, even when a layer becomes a QR layer mid-session.
- **Size limits:** the runtime keeps its 12 KB gzip test, for the runtime bundle alone. The QR script gets its own gzip test: its measured size rounded up to the next KB, stated in the plan for the owner to see. An export test checks that an ad without a QR layer gets no QR script.
- **Decode tests:** they rasterise the encoder's module matrix into a bitmap in the test (the test DOMs have no canvas) and give it to jsQR. A separate Stage test checks that the SVG path draws exactly the dark modules of that matrix.
- **Editor:** "QR code" in the toolbar's Add group. Properties: an **Address** field with a hint that `{name}` variables come from tags, plus the two colours. The canvas and preview draw the code for the address filled with the selected tag's variables, exactly as text layers show variables today. The existing tag warnings for missing variables cover the address, since it's a content string.
- **Scannability hint:** the properties show how many modules wide the code is. When a module would be under 4 design pixels, they show a hint: "Small modules are hard to scan from a sofa: make the layer bigger or the address shorter".

## Left to the builder

- Exact global name for the encoder, and how the editor installs it.
- How the trimmed encoder is cut down, as long as byte mode, level M and all versions 1–40 stay correct and the decode tests pass.
- The toolbar icon, and exact copy beyond what is quoted here.
- Where the module-size hint sits in the properties panel.
