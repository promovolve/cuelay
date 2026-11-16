# Cuelay — design

*Cuelay = cue + overlay: layers that appear on cue over a video ad.*
Status: draft for owner review, 2026-11-14.

## 1. What it is and why

Cuelay is a design tool for **interactive overlays on video ads**,
delivered through the IAB **SIMID** standard (Secure Interactive Media
Interface Definition) inside VAST video players.

It is a from-scratch redesign. Two existing projects are **reference
material, not code to fork**:

| Reference | What we learn from it |
|---|---|
| `~/pj-simid-client` | SIMID protocol knowledge (`SimidClient.ts`), IMA SDK examples, player emulator (`PlayerEmulator.ts`), the "shrink video" behaviour (`ui-ima-simid-video-resize`), the timeline idea. |
| `~/promovolve/platform/creative-designer` (+ `platform/banner-component`) | How authoring should feel: canvas, gestures, single store with undo, guides, layers, brand kit, animation presets, one render path shared by editor and delivery. |
| Promovolve event pipeline (`platform/banner-bootstrap` → core → dashboard reporting) | Later: how brand-lift answers could be collected and reported (see §8, open). |

Why start over:
- The old SIMID editor only placed **developer-written HTML templates** on
  a timeline. Nobody could *design* an overlay. That is the core gap.
- The old protocol client works in the happy path but fails badly under
  real conditions (see §6.3).

## 2. Who it's for

An **agency designer who expects Figma-level freedom**. They do not write
HTML. They hand a finished VAST tag to ad ops, who traffic it in their ad
server.

## 3. Goals, non-goals, anti-goals

**Goals (v1)**
- Design overlays freely on a canvas over the real ad video.
- Time them against the video on a timeline.
- Script player-side events the creative triggers (shrink, pause, …) with
  a fallback when the player refuses.
- Brand-lift question cards (answer destination: see §8, open).
- Export a VAST tag that ad ops can paste into their ad server.
- Overlays that keep working on hostile or partial player implementations.

**Non-goals (v1)**
- A backend: no accounts, no database, no Cuelay-run servers (§5).
- Campaign management (budget, dates, targeting, pacing). That lives in the
  agency's ad server / DSP.
- Hosting or transcoding video.
- Collecting and analysing brand-lift results ourselves (control groups,
  statistics). Possible later product.
- Players other than the IMA HTML5 SDK (§4); formats other than SIMID linear.

**Anti-goals (a failure even if it "works")**
- A designer has to write HTML/CSS to get a normal result.
- An overlay that leaves the player waiting (unanswered `init` /
  `startCreative`) and gets the ad killed.
- A creative that silently breaks when a player refuses a request.
- Breaking the agency's own measurement (impressions, IVT filtering).
- Brand-lift answers that carry personal data.

## 4. Constraints

- **Target player (definition of done): Google IMA HTML5 SDK, desktop and
  mobile web.** Other SIMID players and the IMA iOS/Android SDKs are out of
  scope for v1.
- **Builder verifies first** which SIMID requests IMA HTML5 actually honours
  (resize, pause/play, change duration, fullscreen, navigation, skip). If a
  headline feature such as "shrink video" is always refused there, report
  it to the owner **before** building the Player track around it.
- **Static only.** Everything Cuelay produces must be servable as static
  files from any CDN the user chooses.
- SIMID lives in an **Inline** ad's `<Linear><MediaFiles>` as
  `<InteractiveCreativeFile apiFramework="SIMID">` (VAST 4.1+). Builder
  verifies against the VAST 4.x / SIMID spec.

## 5. How it connects

### 5.1 Overview

```
AUTHORING (browser only, no Cuelay servers)

 Editor ──save/open──► project file (.cuelay)
   │                     ├─ creative (layers, timeline, player events, cards)
   │                     ├─ reference video
   │                     └─ tags [ … ]
   │
   │  Tag setup: paste agency VAST URL ─► SNAPSHOT (one fetch, in the editor)
   │      unwrap Wrapper chain → Inline ad; copy video MediaFile(s)
   │      + every Impression / Tracking / Error / ClickTracking URL
   │      from every level of the chain
   │
   └─ Export tag ─► static bundle
                     ├─ overlay.html   (runtime + creative JSON inlined)
                     ├─ assets/…       (images, font subsets)
                     └─ vast/{tag}.xml (Inline: agency video + agency
                                        tracking + our SIMID file)
                    user uploads bundle to their CDN at the project's
                    base URL → ad ops pastes https://…/vast/{tag}.xml

PLAYBACK (every view)

 IMA player ─► GET vast/{tag}.xml (static)
            ─► plays the agency's video file, fires the agency's pixels
               directly from the viewer's browser (real IP / UA)
            ─► loads overlay.html in an iframe ⇄ SIMID messages
                  · shows layers on time
                  · triggers player events (shrink / pause / …) + fallbacks
                  · clicks, brand-lift answers → destination (§8, open)
```

### 5.2 Data model

- **Project file** (`.cuelay`, JSON + embedded or referenced assets): one
  creative and its tags. Single user; save = download, open = upload
  (File System Access API where available is the builder's call).
- **Creative**: frame layers, timeline, player events, question cards,
  assets, and a **reference video** it is designed against.
- **Tag**: one place the creative runs. Holds the agency VAST URL, the
  **snapshot** taken from it (video files, tracking URLs, duration, aspect,
  snapshot time), click-through URL, answer destination, extra tracking
  URLs, and **text variables** (owner, 2026-11-15). One creative → many tags.
- **Text variables**: `name → value` pairs on a Tag, written into its VAST's
  AdParameters. The runtime fills `{name}` in text, marquee and card strings,
  always as text, never as markup. Plain names only. One creative can then
  run with different copy per placement (store location, price). The editor
  warns when a tag lacks a variable the creative uses.
- **Project setting: base URL** where the exported bundle will be hosted.
  It is baked into every exported VAST, so it is chosen once; changing it
  means re-exporting and re-trafficking.
- **"Campaign"** is deliberately *not* a Cuelay object.

## 6. Decisions made

### 6.1 Editor (what the designer sees)

```
┌────────────────────────────────────────────┬──────────────┐
│ Layers   │      [ video frame 16:9 ]       │  Properties  │
│ ▸ Logo   │   ┌──────┐                      │  X  Y  W  H  │
│ ▸ Card   │   │ logo │          ┌────────┐  │  Constraints │
│   CTA    │   └──────┘          │Learn → │  │  ⊢ ⊣  ⊤ ⊥    │
│          │                     └────────┘  │  Click: url  │
├──────────┴─────────────────────────────────┴──────────────┤
│            0s     5      10      15      20      25      30│
│ Player             ·       [ shrink 60% ]·       ⏸ pause 3s│
│ Logo        ████████████████████████████████████████       │
│ Card                       ▓▓▓▓▓▓▓▓▓▓▓▓▓▓                  │
│ CTA                              ████████████████████      │
└────────────────────────────────────────────────────────────┘
```

- **Canvas** = the player frame with the reference video frame at the
  playhead as backdrop. Layers, groups, numeric X/Y/W/H, guides, snapping,
  multi-select, undo. Zoom and pan as in Figma (Ctrl/⌘+wheel or pinch,
  ⌘=/−/0/1, wheel or Space-drag to pan); the view is not saved.
- **Hide and lock** (owner, 2026-11-16: "go ahead with B", as in Figma and
  Photoshop). A hidden layer is not drawn and is left out of the preview
  and the export; the Export menu names the hidden layers. A locked layer
  stays put: not picked on the canvas, and not dragged, nudged, aligned or
  distributed with a selection it is in (the properties fields still set
  it). It is still exported. Both are
  saved in the project file (`hidden`, `locked`: layer ids), not in the
  creative.
- **Constraints, not plain percentages** (a change from the Promovolve
  Designer). Each layer pins to left/right/top/bottom, centre, or scales
  with the frame, like Figma. Player size is unknown until runtime and
  changes mid-ad (`Player:resize`); a pinned 24 px button must stay a
  button on a big player. A **frame-size switcher** (small inline, large
  inline, fullscreen, vertical) lets the designer check.
- **Timeline** on the video's clock, stored in **seconds** (never pixels).
  One bar per layer (in/out). Entrance/exit **presets** play at bar edges
  (presets only, no keyframe editor in v1).
- **Player track**: events the **creative** triggers at authored times.
  The viewer never triggers these.
  Event types: shrink video (size, corner, duration, and how long the shrink
  takes, 0–2 s: eased resizes a frame apart), pause, mute/unmute,
  fullscreen, extend ad duration. Each event has a **fallback** chosen by
  the designer: "show layers anyway over full video" or "skip this part".
  **Squeezeback** (owner, 2026-11-16; called "L-shape" before the owner
  chose the broadcast name): one choice in the Player track's + adds
  a shrink at the playhead and three **bands**, layers bound to it that are
  the pieces of the L the shrunk video leaves. The shrink's layout, after
  `pj-simid-client`, is one of three: side full height, bottom full width,
  or three pieces (side, bottom and corner). Switching layouts keeps the
  same bands: the corner band has no size (and is not drawn) until the
  layout gives it the corner, so nothing is added or left behind. Bands get
  a placeholder shade each and are named on the canvas while shown, so the
  L reads before it is designed. A band is placed by its shrink
  from the resizes the player granted, not from a box the designer draws
  (so it has no resize handles and does not move on a drag), and its
  content is revealed at its final size. Bands show only while the video is
  smaller, and are set to skip if the player refuses (bands over the full
  video would cover it). The canvas draws the video and the bands at the
  scale for the playhead's instant, easing over the transition; while a
  shrink is at the playhead, a drag snaps to the shrunk video's final edges.
  **Content in a band** (owner, 2026-11-16): any layer but a marquee or a
  band can be shown *in* a band ("Shown: In Side band 1"). It stays where
  it is on the canvas (moved inside the band if it was outside), its box
  being where it shows once the video has shrunk. It shows exactly when its
  band does: revealed and clipped with it as the video moves, never when the
  player refuses. Its constraints are relative to the band. Changing the
  shrink's scale, corner or layout moves it with its band. If the band is
  deleted or stops being a band, the layer is no longer in it and stays
  where it is, bound to the shrink (or put on the timeline with it, if the
  shrink is deleted). A hidden band hides what is in it, in the editor and
  in the export. On the canvas a press picks what is in a band before the
  band.
- **Viewer interactions**: click-through (per-layer click param), and
  **question cards** for brand lift (question + choices + skip), styled
  freely. A question card can pair with a Player-track pause. A card may
  have a thank-you message: after a choice (not a skip) the card shows it
  for 2 s, the video still paused, then goes and the pause ends.
- **Marquee** (owner, 2026-11-15, from `pj-simid-client`'s
  `ui-ima-simid-marquee`): a layer kind whose box is a band with its text
  clipped to it. The text crosses the band **once, right to left**, between
  the layer's in and out: at `in` it enters at the band's right edge, at
  `out` it has fully left. Its position is a function of the video's time,
  so seek is exact and pausing the player freezes it (WCAG 2.2.2). No
  looping (repeat = another layer), no pause on hover (no hover on mobile
  or TV), no left-to-right direction until a right-to-left-language
  campaign needs one.
- **Preview** plays the reference video with the real overlay runtime
  through a **fake player**, with a switch to simulate a player that
  refuses requests.

### 6.2 Overlay runtime (runs inside the player's iframe)
- Creative JSON is **inlined in `overlay.html`**: no fetch before answering
  `init`. Assets load after.
- Renders the creative once; on every time update recomputes visibility as
  `start ≤ t < end`, so seek, replay and pause are correct by construction.
- Runs the Player-track events, checks capabilities from `init`
  (`variableDurationAllowed`, `navigationSupport`, `fullscreenAllowed`,
  `skippableState`, resize), applies the authored fallback when refused.
- Same renderer is used by the editor canvas: **one render path**.
- Zero dependencies, one small bundle, no lazy-loaded chunks.

### 6.3 Protocol library (hardened, rewritten)
Problems found in `pj-simid-client/packages/simid-client/src/SimidClient.ts`
that the rewrite must not repeat:
1. `JSON.parse(adParameters)` throws on non-JSON AdParameters (spec allows
   any string); exceptions in `init`/`startCreative` leave the message
   unanswered → player kills the ad (1212/1213).
2. `catch` blocks read `error.args.value`, but rejects pass args and
   timeouts pass `Error` → the error handler itself throws.
3. No `event.source === window.parent` check; click URLs from AdParameters
   not validated as http(s).
4. Time rounded to 0.5 s; cue points fire once and are dropped (seek back /
   replay never re-shows); cue end parsed but unused.
5. `Player:resize` never answered, `Player:log` unhandled; listeners and
   timeout timers never cleaned up.

Design:
- **Explicit state machine**: idle → session → initialized → started →
  stopped. Wrong-state messages are rejected, not dropped.
- **Every message that needs an answer gets exactly one** resolve or
  reject (try/catch + timeout).
- **Typed message map** (name → payload type); every inbound payload
  validated before use.
- **Conformance tests against a fake player** replaying spec sequences,
  including late replies, unexpected messages, malformed AdParameters.

### 6.4 VAST: snapshot at tag setup, static export
- At tag setup the editor fetches the agency VAST **once**, follows the
  Wrapper chain to the Inline ad, and records the video MediaFile(s) and
  **all** tracking URLs from every level (wrapper tracking must still fire).
- Export writes a **static Inline VAST**: the agency's video file(s), all
  their tracking URLs (macros such as `[CACHEBUSTING]` left in place for the
  player to fill), plus our `InteractiveCreativeFile` with tag config in
  AdParameters (JSON: the skip offset and the tag's text variables).
- The viewer's player fires the agency's pixels **directly**, so they see
  real viewer IP/UA. Cuelay runs no per-view server.
- **Trade-offs accepted:** the agency's ad-server decisioning at view time
  (rotation, dynamic creative) is lost; if the agency changes the video or
  tracking, the user **re-syncs** the tag and re-exports. The editor shows
  the snapshot time.
- Snapshot checks against the creative's reference video: **warn** on a
  different duration or aspect, flag timeline items/events beyond the
  video's end, **reject** a VAST with no usable Inline linear ad.
- If the browser fetch is blocked (CORS), the user can paste the VAST XML
  instead.
- **Project files from elsewhere are untrusted** (owner, 2026-11-16). A
  `.cuelay` this browser did not save is shown for review before it opens:
  the measurement scripts it would run on publishers' pages, the hosts
  viewers' browsers would contact, and where clicks go. Its assets must be
  images (or WOFF2 fonts) whose bytes match, and SVGs lose scripts, event
  handlers and external references, on open and on import.

### 6.5 Stack
- **TypeScript + Vite** throughout.
- **Editor UI**: `lit-html` templates (`render(template, container)`), no
  `LitElement` classes, no Shadow DOM (one global stylesheet, one state
  owner). Canvas and gestures are plain TS.
- **State**: one store, all changes through commit/replace (one gesture =
  one undo step), as in the Promovolve Designer.
- **Runtime + protocol**: plain TS, zero dependencies.
- **Rejected**: Stencil (lazy chunks hurt in-player load; own compiler and
  test runner; Shadow DOM pointless inside an iframe), React (weight; its
  state model fights a single undo store), Lit components (Shadow DOM vs
  global styles; state drifts into components).

## 7. Approaches considered

**Overall: fork vs redesign.** Forking the Promovolve Designer or extending
`simid-editor` was considered. Owner chose a clean redesign that borrows
ideas, not code: the Designer's magazine model and the old editor's
template model both work against a canvas-first SIMID tool.

**Backend for v1.**
- **Static first (chosen):** project files, static export, no accounts.
- Small backend (shared workspace + DB + our CDN) or full backend
  (accounts, teams): more to build before anything ships. Revisit when
  multi-user collaboration or brand-lift collection needs a server.

**VAST connection.**
- A. Produce the whole VAST, hosting the video ourselves: transcoding, CDN
  cost, our own impression tracking.
- B. Fetch and rewrite the agency VAST on every view: always current, but
  live ad serving on our side, the agency sees our IP not the viewer's
  (breaks impression counting / IVT), latency budget.
- **C. Snapshot at tag setup (chosen):** static, the agency's measurement
  stays intact, no per-view server; costs re-sync when the agency changes.

**UI stack.** Stencil / plain TS / Lit components / React → plain TS +
`lit-html` (§6.5).

**Target players.** IMA HTML5 web (chosen) vs adding IMA mobile SDKs vs any
SIMID player: IMA HTML5 keeps the test matrix small and matches the
reference project.

## 8. Open — owner to decide

- **Brand-lift answer destination** (owner: must be configurable on the
  Tag; deferred; Promovolve's event pipeline is the reference). To decide:
  - mechanism: SIMID `reportTracking` pixel URLs with macros, a POST to a
    Tag-configured endpoint, or (later) Cuelay collection;
  - consent: whether the runtime reads/forwards TCF / GPP / US-privacy
    strings and suppresses cards without consent;
  - payload shape.
  - Fact for the decision: **any** browser-side send exposes the viewer's
    IP and user agent to the destination; "no personal data" can only mean
    nothing *we add* to the payload identifies the viewer.
  - Until decided, v1 builds the question card UI and an internal "answer"
    event; the send step is a stub.
  - Owner, 2026-11-16: decided later.
- **Groups** (§6.1): owner confirmed, 2026-11-16, that v1 needs them. Their
  own plan.

## 9. Calls made without the owner (check these)

- **Constraints instead of percentages** for layout (§6.1).
- **Presets only** for animation in v1 (§6.1).
- **Creative is bound to one reference video**, chosen in the editor (local
  MP4 or a VAST URL resolved the same way as a tag snapshot); tags warn on
  mismatch rather than reject (§6.4).
- **Fonts**: a curated set of embeddable web fonts (e.g. OFL Google Fonts),
  subset into the export; custom font upload deferred (licensing).
- **Paste-XML fallback** when the agency VAST can't be fetched from the
  browser (§6.4).

## 10. Left to the builder

- Package layout (e.g. `editor`, `runtime`, `protocol`, `vast`).
- Exact constraint model and its CSS mapping.
- Preset catalogue for entrances/exits.
- Fake-player implementation (may borrow from `PlayerEmulator.ts`).
- SIMID version targeted (latest IAB 1.x that IMA HTML5 supports).
- Project-file format details and save/open mechanism.
- Test tooling (vitest; Playwright with the real IMA HTML5 SDK for
  end-to-end).
