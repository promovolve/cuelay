# IMA HTML5 SIMID capabilities

Measured with `probe/` (plan 1, Task 5). One table per browser. Spec §4 gate: if
`requestResize` is refused or has no visible effect on **every** target, stop and
report to the owner before the Player track.

**Gate status: passed** (resize honoured and visibly applied on Chrome and Safari desktop).
**iOS Safari:** resize refused under IMA defaults, honoured when the publisher sets
`setDisableCustomPlaybackForIOS10Plus(true)` (see below). Android Chrome not run (no device).

## Chrome 157 desktop (macOS) — IMA SDK 3.799.0 — 2026-11-14

Setup: `https://localhost:5173/probe/`, VAST by `adTagUrl`, default VPAID mode (1),
`chrome://flags/#local-network-access-check` **disabled** (see "Local testing").

### `Player:init` environment

| Field | Value |
|---|---|
| `version` | `"1.0"` |
| `videoDimensions` / `creativeDimensions` | 640×360 at 0,0 (both) |
| `fullscreen` / `fullscreenAllowed` | false / true |
| `variableDurationAllowed` | true |
| `skippableState` | `notSkippable` |
| `navigationSupport` | `adHandles` |
| `creativeData.adParameters` | `not json` delivered verbatim; init resolved, no AdError 1212 |

### Creative requests

| Request | Result | Observed effect |
|---|---|---|
| `requestResize` (spec args: `mediaDimensions` + `videoDimensions` + `creativeDimensions`) | **reject 1211** "Invalid message arguments." | none |
| `requestResize` + `fullscreen: false` | **resolve** | ad `<video>` moved 16,16 640×360 → 272,16 384×216 (60 %, top-right); no `Player:resize` sent |
| `requestResize` back to full size + `fullscreen` | resolve | `<video>` back to 640×360 |
| `requestPause` / `requestPlay` | resolve / resolve | AdEvent pause / resume; `Media:pause` / `Media:play` |
| `requestChangeVolume` (mute, unmute) | **reject 1203** "Unsupported event type" | none |
| `requestFullscreen` / `requestExitFullscreen` | **reject 1203** "Unsupported event type" | none |
| `requestChangeAdDuration` (+10 s) | resolve | AdEvent durationChange |
| `getMediaState` | resolve | includes an extra `ended` field; `duration` 180.63 disagreed with `Media:durationchange` (115.32) |
| `clickThru` (`playerHandles: true`) | resolve | AdEvent click, then IMA paused the ad |
| `requestNavigation` (`https://example.com/`) | resolve | not checked whether a window opened (`navigationSupport` is `adHandles`) |
| `requestSkip` | resolve | `Player:adSkipped`, then AdEvent skip / allAdsCompleted, although `skippableState` was `notSkippable` |
| `requestStop` (`?end=stop`, built probe via adsResponse) | resolve | `Player:adStopped` `{code: 4}` follows; the session answers it, then AdEvent contentResumeRequested / allAdsCompleted |

### Player → creative traffic

- `Media:timeupdate`: mean interval **266 ms** (first 20 events).
- Seen: `Media:durationchange`, `Media:play`, `Media:pause`, `Player:log` (`"pp"`), `Player:adSkipped`.
- **Never seen:** `Player:resize` (not even after a granted resize), `Media:volumechange`.
- Messages arrive from `window.parent`, so `connectToParent`'s source check holds.

### What this means for plan 2 (runtime / Player track)

- **Shrink video works**, but only if `requestResize` carries `fullscreen`. The library now always sends it.
- IMA sends no `Player:resize` after a granted resize. The runtime must apply the layout it asked for once the request resolves, not wait for a resize message.
- **Mute/unmute and fullscreen are not supported** by IMA HTML5. These Player-track events always take their fallback on this player.
- Extend ad duration, pause/play, click-through and skip are usable.
- Don't trust `getMediaState().duration`; track `Media:durationchange` instead.
- A 266 ms time update means layer in/out times can be up to ~0.27 s late unless the runtime interpolates between updates.

## Safari 18.6 desktop (macOS) — IMA SDK 3.799.0 — 2026-11-14

Setup: built probe on R2 (`https://pub-…r2.dev/probe/index.html`), VAST as adsResponse, default VPAID mode.

**Identical to Chrome desktop** in every row: same `Player:init` environment (including
`notSkippable` / `adHandles` and non-JSON AdParameters resolving); `requestResize` resolves and is
visibly applied (`<video>` 640×360 → 272,16 384×216, then restored); volume and fullscreen reject
1203; pause/play, changeAdDuration, clickThru, requestNavigation and requestSkip resolve; no
`Player:resize`, no `Media:volumechange`; `getMediaState().duration` 180.63 vs `Media:durationchange`
115.315. `Media:timeupdate` mean interval **251 ms**.

## iOS Safari (iOS 18.7, Safari 26.6.2, iPhone) — IMA SDK 3.799.0 — 2026-11-14

Setup: built probe on R2, VAST as adsResponse, default VPAID mode, IMA defaults (custom playback on).
Player 343×193.

- **`requestResize` rejects 1203 "Resize is not supported."** for all three shapes. No visible change.
- Only **one** `<video>` exists: IMA plays the ad in the page's content element (iOS custom
  playback, IMA's default on iOS 10+). On desktop IMA used its own second `<video>`.
- Everything else is identical to desktop: env (`notSkippable`, `adHandles`, non-JSON AdParameters
  resolve), pause/play, changeAdDuration, clickThru, requestNavigation, requestSkip resolve; volume
  and fullscreen reject 1203; no `Player:resize`; `getMediaState().duration` 180.63 vs
  `Media:durationchange` 115.315; `Media:timeupdate` mean **251 ms**.

### With `setDisableCustomPlaybackForIOS10Plus(true)` (probe `?iosplayback=own`)

- IMA plays the ad in **its own second `<video>`**, as on desktop.
- **All three `requestResize` shapes resolve and are visibly applied**: ad `<video>` 16,16 343×193 →
  153,16 206×116 (60 %, top-right), restored 7 s later. No `Player:resize`.
- Every other row is unchanged from the default run (volume/fullscreen 1203, timeupdate 251 ms,
  same env).

**For plan 2 / the product:** on iPhone, "shrink video" works only on publishers whose IMA
integration disables iOS custom playback (a publisher-side setting, default off). Otherwise it takes
its fallback. The runtime learns which from the 1203 reject, not from `Player:init` (env is
identical in both modes). Agency-facing docs should name the setting.

## Runtime end-to-end (plan 2) — Chrome 157 desktop — IMA SDK 3.799.0 — 2026-11-15

Setup: built probe served locally (`python3 -m http.server -d dist`), LNA flag disabled,
`probe/index.html?vast=sample` (`probe/sample.xml` + `probe/overlay.html`, the production runtime with
an inlined sample creative). Layer phases were read straight from the overlay frame's DOM (same
origin as the host page), timed against `AdEvent start`.

| # | Check | Result |
|---|---|---|
| 1 | Windowed layers on the video clock | ✅ logo 0–60 s, CTA in at 3.13 s; logo out at 60 s of video (68 s wall, the pause froze the clock) |
| 2 | Shrink 5–11 s + bound side panel | ✅ video 640×360 → 272,16 384×216; panel on at 5.23 s, off and video restored at 11.13 s |
| 3 | Pause at 14 s + bound question card | ✅ AdEvent pause at 14.07 s, card on; answering "Coffee" 1.6 s later → AdEvent resume 0.01 s after the tap, card dismissed. Unanswered, the 8 s cap resumed it (first run) |
| 4 | Mute 24 s / fullscreen 28 s, fallback `skip` | ✅ both notes stayed hidden (IMA rejects 1203; fallback applied) |
| 5 | CTA click, no layer url | ✅ exactly **one** tab, to the VAST `ClickThrough` (so `creativeData.clickThruUrl` arrives). `navigationSupport: adHandles` → overlay `window.open` once + `clickThru {playerHandles:false}`; IMA fired AdEvent click and did **not** pause the ad |
| 6 | Extend +5 s → end card | ✅ AdEvent complete at video end, "thanks" on 0.04 s later, `requestStop` 5 s later → AdEvent allAdsCompleted. IMA holds the ad open for the extension |
| 7 | `skippableState` with `skipoffset="00:00:05"` | ⚠️ **`adHandles`**, and IMA draws **no skip button**. The creative must draw it and call `requestSkip`; the runtime does not yet, so a skippable ad becomes unskippable. Reported to the owner |
| 7b | Skip button (plan 2 Task 7, owner's option A) | ✅ the runtime draws it for `adHandles`: "Skip in 3" countdown, "Skip ›" at 5 s (default offset; AdParameters had none), tap → `requestSkip` → AdEvent skip + allAdsCompleted, so the agency's skip tracking fires |

## Export end-to-end (plan 3)

Setup: Chrome 157 desktop, IMA HTML5 3.799, `HTTP=1 npx vite --host 127.0.0.1` (LNA flag off).
The probe "agency" tag `probe/agency-wrapper.xml` → `probe/agency-inline.xml` was snapshotted and exported
(`CUELAY_EXPORT=http://127.0.0.1:5173/export/ npx vitest run scripts/export-sample.test.ts`) to `dist/export/`,
served raw at `/export/`. Host page `?tag=http://127.0.0.1:5173/export/vast/sample.xml`, so **IMA fetches the
exported tag itself** (`adTagUrl`), as in production. Pixels log on the dev server as `px <name>`.
Run 1 clicked the CTA and then Skip; run 2 watched to the end.

| # | Check | Result |
|---|---|---|
| 1 | IMA fetches `vast/sample.xml` | ✅ with `Origin: http://imasdk.googleapis.com` (its own iframe). `https://imasdk.googleapis.com` on https pages is **inferred, not measured** (pending the CDN run). The README tells hosts to allow both, with credentials |
| 2 | Creative requests | ✅ `overlay.html` only (runtime + creative inlined), no other request to the bundle |
| 3 | Skip offset from the agency's `skipoffset="00:00:07"` | ✅ "Skip in 3" about 4 s in, "Skip ›" at 7 s: AdParameters `{"skipOffset":7}` reached the runtime |
| 4 | Impressions, both levels | ✅ `w-imp` and `i-imp` once per run, `[CACHEBUSTING]` filled by IMA (e.g. `cb=25434738`) |
| 5 | Linear tracking | ✅ `w-start` + `i-start`, `i-progress3`, `i-firstQuartile`, `i-midpoint`, `i-thirdQuartile`, `i-complete` (run 2); `i-skip` on Skip (run 1) |
| 6 | CTA click (`adHandles`) | ✅ one tab to the VAST ClickThrough; IMA fired `w-click` and `i-click` (AdEvent click) |
| 7 | Verification / Viewable | ✅ IMA requested the copied OMID `JavaScriptResource` (`omid.js`). ⚠️ `Viewable` was never requested in either run (copied anyway) |
| 8 | Overlay | ✅ as in plan 2: shrink 6.84–12.84 s, pause card 15.80–23.80 s (8 s cap), extend end card 5 s after `complete`, then allAdsCompleted |

## Shrink pace: stepped `requestResize` — Chrome 157 desktop — IMA SDK 3.799.0 — 2026-11-16

**Question.** Can a shrink have a pace? IMA applies one `requestResize` at once, and the creative can't
animate the player's `<video>`. The only way is many resizes in a row. Does IMA keep up, or does it lag,
stutter or refuse?

**Probe:** `probe/index.html?probe=pace` (`&steps=N`, default 12). The probe:
- shrinks the video to 60 % (top-right) and back, in N resizes over about 0.5 s, with ease-in-out;
- runs this twice: first with each request awaited before the next, then sent on a timer without waiting;
- has the host page log the ad `<video>`'s rect on every animation frame where it changes (`window.cuelaySizes`).

| Run | Requests | Refused | Reply time | What was shown |
|---|---|---|---|---|
| 12 steps, awaited and timed, shrink and restore | 48 | 0 | 0–49 ms | Each phase showed 12 sizes over about 504 ms, one every 16–86 ms (mostly 30–50 ms). Each size was exactly the one asked for, in order: 636 → 626 → 608 → … → 384 wide, x moving 20 → 272. |
| 30 steps (about one per frame), awaited and timed | 120 | 0 | 0–13 ms | Each phase showed 28–30 sizes over 505–597 ms, 14–56 ms apart. Every phase ended at exactly 384×216 or 640×360. Two restore steps landed in the same frame, so their middle size was never painted. |

No `Player:resize` was sent, and the console showed no errors. The ad played to `requestSkip` as usual.

**What this means.** On Chrome desktop, a paced shrink is possible: IMA follows a stream of resizes frame by
frame, with no refusals and no lag that builds up. The timed variant is as good as the awaited one, so a
step needn't wait for the previous reply.

**Not run yet.** Safari desktop, and iOS with `?iosplayback=own`. iOS under IMA's defaults refuses every
resize anyway (1203), so a paced shrink there falls back like a refused one.

**The runtime's own shrink, same day.** A shrink event's `transition` (the editor's "Takes (s)", 0–2 s)
sends `round(transition × 30)` eased resizes, one now and the rest a frame apart without waiting for replies.
On the way back it steps up again from wherever it got to. A step refused on the way down puts the video back
and uses the event's fallback. `probe/index.html?vast=sample&probe=pace` runs the sample creative (`probe/overlay.html`,
0.5 s): IMA showed 15 sizes over 482 ms, 638 → 384 wide, ending at exactly 384×216 top-right. The way back
was 15 sizes over 483 ms, ending at 640×360. Nothing was refused. The editor preview shows the same 15 sizes,
and it no longer adds a CSS ease of its own.

## Local testing: Chrome Local Network Access

Chrome blocks IMA's iframe (`imasdk.googleapis.com`, a public origin) from fetching
`localhost`, because the iframe does not delegate the `local-network-access`
permission. The symptom is **AdError 1005 within ~0.1 s, with no request sent**.
Locally, either disable `chrome://flags/#local-network-access-check` or serve the
probe from a public HTTPS host. Production is unaffected, since exported bundles
live on a public CDN.

## Running the built probe on a public host

`npm run build`, then upload `dist/` as is (keep `assets/` and `probe/` side by side) to any
HTTPS static host, and open `<host>/<prefix>/probe/index.html`. The page fills the VAST itself
and passes it as `adsResponse`, so the bucket needs no CORS setup. `.js` must be served as
`text/javascript`, since module scripts refuse other types. Query options: `?iosplayback=own` (iOS: IMA uses its own `<video>`); `?end=stop` ends with
`requestStop` instead of `requestSkip`; `?vpaid=enabled|insecure|disabled`. Tap **Play**, wait
about 30 s for `allAdsCompleted`, then **Copy results**.

## Pending

- Runtime end-to-end on iOS Safari (IMA defaults and `?iosplayback=own`): needs a public host.
- Export end-to-end on iOS Safari and from a real CDN (CORS rule above): needs a public host.

- Chrome Android: **not run** (owner has no Android device). Open item before claiming mobile web
  support; run the built probe on any Android phone.

## Portrait player — Chrome desktop (macOS) — IMA SDK 3.799.0 — 2026-11-18

Setup: `http://localhost:5173/probe/index.html?shape=portrait`: the player box 360×640, `linearAdSlotWidth/Height`
360×640, `manager.init(360, 640, NORMAL)`; the capability probe's VAST.

- `Player:init` **`videoDimensions` and `creativeDimensions` are both 360×640 at 0,0**: IMA passes on the size the
  publisher gives `manager.init`. A Cuelay ad in this player takes the **portrait** shape (`playerShape`: taller than wide).
- The ad `<video>` fills the box at 360×640; `requestResize` (+ `fullscreen`) still resolves and is applied
  (360×640 → 216×384 at the top right, then back).
- What the runtime sees is only what the publisher's player passes to `manager.init`. A page that sizes its player
  16:9 on an upright phone reports landscape, and gets the landscape ad.
- Not yet run on a phone held upright (iOS Safari, Android Chrome): use the same URL over https on the LAN.
