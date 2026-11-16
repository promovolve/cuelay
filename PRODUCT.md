# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Agency designer (primary).** Expects Figma-level freedom and does not write HTML. They design interactive overlays for a video ad on a canvas over the real ad video, time them on a timeline, script player events, and preview the result.
- **Ad ops.** They add the agency's VAST tags, read the tag warnings (duration, aspect, missing variables), and export the bundle and VAST tag they traffic in their own ad server.
- **Reviewers and clients.** Account managers or brand clients open a project to watch the preview and approve it.

## Product Purpose

Cuelay (cue + overlay) is a browser-only design tool for interactive overlays on video ads. It delivers them through IAB SIMID inside VAST players. The overlays include layers that appear on cue, brand-lift question cards, and player events the creative triggers: shrink, pause, mute, fullscreen, and extend. It exports a static bundle plus a VAST tag.

Success means a designer gets a normal result without writing HTML or CSS, and the exported overlay keeps working on real players, including ones that refuse requests.

## Positioning

The earlier SIMID editor only placed developer-written HTML templates on a timeline, so nobody could *design* an overlay. Cuelay is a real design surface: canvas, gestures, undo, guides, layers. The editor preview and the delivered ad share one renderer. Every player-side event carries a designer-chosen fallback for when the player refuses it, and that behaviour has been verified against Google IMA's HTML5 SDK.

## Operating Context

- **Runs in the browser**, with no accounts and no Cuelay servers. Projects are saved and opened as `.cuelay` files. A `.cuelay` file from a third party is untrusted and reviewed before it opens.
- **Starts from the agency's real ad.** The designer brings the reference video (a URL or a local file) and the agency's VAST tags. Tags are snapshotted, so the agency's own impressions and tracking still fire from viewers' browsers.
- **Hands off to ad ops.** Ad ops host the exported static files on a CDN of their choice and traffic the VAST tag in their ad server or DSP.
- **Target player:** Google IMA HTML5 SDK, desktop and mobile web. iOS under IMA defaults refuses resize, volume and fullscreen requests, so the fallbacks matter there.

## Capabilities and Constraints

- **Layers:** text, box, image, question card (with skip and thank-you), and marquee. Layers can be grouped, reordered, constrained, and timed either by in/out or by a player event.
- **Player track:** shrink (with an optional shrink time), pause, mute, fullscreen, and extend. Each has the fallback "show layers anyway" or "skip this part".
- **Tags:** per-tag name, click-through override, extra impressions, `{variables}`, re-sync, and warnings. Export writes one VAST per tag.
- **Static only.** Output must be servable as static files from any CDN. No dependency is added without need, and versions are pinned.
- **Out of scope:** campaign management, video hosting and transcoding, and players other than IMA HTML5.
- **Undecided:** where brand-lift answers go, and how consent is handled (TCF/GPP). Until decided, answers only reach a log line.
- **Language:** the interface is English only. Overlay content may be in any language, including Japanese text and fonts.

## Brand Commitments

The name **Cuelay** is fixed. There is no logo, brand guide or defined voice yet; that is undecided.

## Evidence on Hand

- **IMA capability results** from real runs in `docs/ima-capabilities.md`: Chrome, Safari, iOS Safari, and shrink pace.
- **The design spec**, `docs/superpowers/specs/2026-11-14-cuelay-design.md`.
- **Curated open-licence fonts** in `src/fonts/files/`.
- **No customers, testimonials, case studies, pricing or press exist.** Do not invent them.

## Product Principles

1. **Design, not code.** A designer reaches a normal result without writing HTML or CSS.
2. **Never break the ad.** An overlay never leaves the player waiting. A refused request always lands on the designer's fallback, never a silent failure.
3. **Respect the agency's measurement.** Their tags, impressions and tracking fire as they would without Cuelay.
4. **What you preview is what ships.** The editor and the delivered overlay share one renderer.
5. **No personal data.** Brand-lift answers carry only the card and the choice.
