# Screens and web in one ad Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A layer or Player event can be marked Screens only or Web only; the runtime drops what is for the other placement, picked once at start from SIMID's `navigationSupport`.

**Architecture:** Placement is a second axis beside orientation, so it reuses orientation's machinery: `src/creative/orientation.ts` gains a `Where` (`{ orientation?, placement? }`), `whereOf` (both axes, following what a thing hangs on), `meets` (can two things play in the same ad) and `forPlayer` (the ad one player gets). Every place that now asks `together(shapeOf…)` asks `meets(whereOf…)`. The player reports `notSupported` in playlist mode; the editor gets a "Shown on" select and a Screen/Web preview switch.

**Tech Stack:** TypeScript, lit-html, vitest. Checks: `npm test`, `npm run typecheck`, `npm run build`.

**Spec:** `docs/superpowers/specs/2026-11-22-placement-design.md` (and, for the machinery it copies, `docs/superpowers/specs/2026-11-18-portrait-landscape-design.md`).

## Global Constraints

- Format field: `placement?: 'screen' | 'web'` on `Layer` and on every `PlayerEvent` except `scanned`; absent = both. Same rules as `orientation`: not on a layer bound to an event (`'follows its event'`) or in a band (`'follows its band'`), not on a `scanned` event (`'follows its QR code'`).
- Runtime: `navigationSupport === 'notSupported'` is a screen; `'adHandles'` and `'playerHandles'` are web. A player that omits it is parsed as `notSupported` already (`protocol/messages.ts:172`), so it is a screen. Picked once at start.
- `<cuelay-video>`: `navigationSupport: 'notSupported'` when playing a playlist (`loop` set); `'adHandles'` for `src`, `tag`, `slot`, as now.
- Two things clash (one extend, overlapping events of a type, one member scan) only if they can play in the same ad on **both** axes.
- Editor copy, exactly: select label `Shown on`; options `Both`, `Screens only`, `Web only`; preview switch options `Screens and web`, `Screen`, `Web`.
- Ads that mark nothing behave exactly as today (all existing tests pass unchanged, except where a test asserts `forOrientation`'s call site, which may move to `forPlayer`).
- Never stage Cuelay's uncommitted `README.md`.

## Review Focus

- A QR layer marked Web only with a member scan on: the scan follows its QR code, so it is web only too, and a second member scan on a Screens-only QR is allowed (Task 1 test).
- A layer bound to a Screens-only shrink (a band's content): shown on screens only, and its "Shown on" field says it follows the shrink (Task 3 test).
- Freeing a layer from a Screens-only event keeps it Screens only, as freeing keeps its shape (Task 3 test).
- A screen player (`notSupported`) never opens a click-through even on a Both layer: unchanged behaviour of `click` in `runtime/overlay.ts`, now reached by every store screen (Task 2 test).
- Landscape-only + Web-only together: the editor previewing Vertical + Screen shows neither (Task 4 test).

---

### Task 1: Placement in the format and the shared filter

**Files:**
- Modify: `src/creative/creative.ts` (types, `layer()` validation, `event()`, the clash checks in `parseCreative`)
- Modify: `src/creative/orientation.ts`
- Test: `src/creative/orientation.test.ts`, `src/creative/creative.test.ts`

**Interfaces:**
- Produces, in `src/creative/creative.ts`: `export type Placement = 'screen' | 'web'`; `placement?: Placement` on `Layer` and on the `shrink`, `pause | mute | fullscreen` and `extend` event variants.
- Produces, in `src/creative/orientation.ts`:
  - `export type Where = { orientation?: Orientation; placement?: Placement }`
  - `export function whereOf(c: Creative, x: Layer | PlayerEvent): Where` — both axes from the root of what `x` follows (same walk and loop guard as `shapeOf`); `shapeOf` stays and returns `whereOf(c, x).orientation`.
  - `export const meets = (a: Where, b: Where): boolean` — `together` on each axis.
  - `export function forPlayer(c: Creative, w: Where): Creative` — keeps what `meets` `w`; returns `c` itself when nothing goes. `forOrientation(c, o)` stays as `forPlayer(c, { orientation: o })`.
  - `export const playerPlacement = (nav: NavigationSupport | undefined): Placement` — `'screen'` for `'notSupported'` or `undefined`, else `'web'`. (`NavigationSupport` = the union in `protocol/messages.ts:29`; export it there as a type if it isn't.)
  - `together` becomes generic: `<T>(a: T | undefined, b: T | undefined) => boolean`.

- [ ] **Step 1: Write the failing tests** (in `orientation.test.ts`, following its existing style)

```ts
test('placement: a screen gets screen and unmarked layers, a web player web and unmarked', () => {
  const c = creativeWith([layer('a', { placement: 'screen' }), layer('b', { placement: 'web' }), layer('c')]);
  expect(forPlayer(c, { placement: 'screen' }).layers.map(l => l.id)).toEqual(['a', 'c']);
  expect(forPlayer(c, { placement: 'web' }).layers.map(l => l.id)).toEqual(['b', 'c']);
  expect(forPlayer(c, {})).toBe(c);
});
test('both axes: a landscape-only web-only layer is dropped by a portrait player and by a screen', () => {
  const c = creativeWith([layer('a', { orientation: 'landscape', placement: 'web' })]);
  expect(forPlayer(c, { orientation: 'landscape', placement: 'web' }).layers).toHaveLength(1);
  expect(forPlayer(c, { orientation: 'portrait', placement: 'web' }).layers).toHaveLength(0);
  expect(forPlayer(c, { orientation: 'landscape', placement: 'screen' }).layers).toHaveLength(0);
});
test('a bound layer takes its event\'s placement', () => {
  // a shrink marked placement 'screen', a layer bound to it with no placement
  expect(whereOf(c, boundLayer)).toEqual({ placement: 'screen' });
});
test('playerPlacement', () => {
  expect(playerPlacement('notSupported')).toBe('screen');
  expect(playerPlacement(undefined)).toBe('screen');
  expect(playerPlacement('adHandles')).toBe('web');
  expect(playerPlacement('playerHandles')).toBe('web');
});
```

In `creative.test.ts`: `placement: 'kiosk'` on a layer fails at `layers[0].placement`; on a bound layer fails `'follows its event'`; on a `scanned` event fails `'follows its QR code'`; two `extend` events, one `placement: 'screen'` and one `'web'`, parse; two unmarked fail `'only one extend event is allowed'`; two overlapping pauses, screen and web, parse; two member scans whose QR layers are screen-only and web-only parse.

(`creativeWith`, `layer`, `c`, `boundLayer` stand for the fixtures the file already uses; build them the way the orientation tests do.)

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/creative/orientation.test.ts src/creative/creative.test.ts`
Expected: FAIL (`forPlayer`, `whereOf`, `playerPlacement` not exported; placement not validated).

- [ ] **Step 3: Implement** the Interfaces above. In `parseCreative`, track each event's `Where` (not just its shape) and use `meets` wherever `together` compares two things today (extend, spans, member scans); a member scan's `Where` is its QR layer's `whereOf` equivalent (its own fields, or its event's when bound).

- [ ] **Step 4: Run** `npx vitest run src/creative` — PASS, and `npm run typecheck` clean.

- [ ] **Step 5: Commit** `feat(creative): a layer or event may be for screens or the web only`

### Task 2: The runtime and `<cuelay-video>` pick the placement

**Files:**
- Modify: `src/runtime/overlay.ts:137`
- Modify: `src/player/cuelay-video.ts:185`
- Test: `src/runtime/overlay.test.ts`, `src/player/cuelay-video.test.ts`

**Interfaces:**
- Consumes: `forPlayer`, `playerPlacement`, `playerShape` (Task 1).

- [ ] **Step 1: Failing tests.**
  - `overlay.test.ts`: an ad with a `placement: 'web'` text layer and a `placement: 'screen'` one, started with `navigationSupport: 'notSupported'`, renders only the screen layer; with `'adHandles'`, only the web layer; with `navigationSupport` absent from the environment, only the screen layer.
  - `overlay.test.ts`: with `'notSupported'`, clicking an unmarked clickable layer sends no `Creative:clickThru` (pins today's behaviour for every store screen).
  - `cuelay-video.test.ts`: in playlist mode (`el.playlist = [ad]`), the overlay is started with `navigationSupport: 'notSupported'`; with `slot=`/`src=` it is `'adHandles'`. Assert through whatever the existing tests already observe (the env the fake player posts, or a web-only layer not being drawn on a playlist).
- [ ] **Step 2:** Run `npx vitest run src/runtime/overlay.test.ts src/player/cuelay-video.test.ts` — FAIL.
- [ ] **Step 3:** `overlay.ts`: `forPlayer(…, { orientation: playerShape(env?.videoDimensions), placement: playerPlacement(env?.navigationSupport) })`, once at start as now. `cuelay-video.ts`: `navigationSupport: loop ? 'notSupported' : 'adHandles'`, with the comment saying a store screen can't open links.
- [ ] **Step 4:** Run the two files, then `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(runtime): a player that can't open links gets the screen layers; <cuelay-video> playing a playlist says so`

### Task 3: "Shown on" in the editor's properties and actions

**Files:**
- Modify: `src/editor/actions.ts` (`eventProblem` near :275, `own` :312, `scanClash` :315, `setOrientation` :330, `following` :384, `freed` :386)
- Modify: `src/editor/properties.ts` (`shownIn` :102, and where it is rendered)
- Test: `src/editor/actions.test.ts`, `src/editor/panels.test.ts`

**Interfaces:**
- Consumes: `Where`, `whereOf`, `meets` (Task 1).
- Produces: `export function setPlacement(p: Project, id: string, pl: Placement | undefined): Project | { error: string }` in `actions.ts`, the twin of `setOrientation` (same follows/scan rules, same clash re-check). Share one private helper between the two rather than copying.

- [ ] **Step 1: Failing tests.**
  - `actions.test.ts`: `setPlacement` sets and clears `placement` on a layer and an event; is a no-op on a bound layer and a `scanned` event; two pauses at the same time are allowed when one is screen and the other web, and `setPlacement(…, undefined)` on one of them then errors `/^Overlaps/`; a second member scan is allowed when the QR codes are screens-only and web-only; freeing a layer bound to a screens-only shrink leaves it `placement: 'screen'` (and keeps its orientation, as today); binding a marked layer to an event drops its `placement` as it drops `orientation`.
  - `panels.test.ts` (beside the `orientation` tests at :1139): a `placement` select labelled `Shown on` with options `[['', 'Both'], ['screen', 'Screens only'], ['web', 'Web only']]`; changing it sets and clears the field; on a layer that follows something, the existing follows hint names the placement too (e.g. `Follows Shrink 1: screens only`) and no select is shown.
- [ ] **Step 2:** Run `npx vitest run src/editor/actions.test.ts src/editor/panels.test.ts` — FAIL.
- [ ] **Step 3:** Implement; every `together(shapeOf…)`/`together(own…)` in `actions.ts` becomes `meets(whereOf…)`/`meets(own…)` with `own` returning a `Where`. The select sits directly under "Shown in".
- [ ] **Step 4:** Run the two files, then `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(editor): Shown on: a layer or event for screens or the web only`

### Task 4: Preview as a screen or the web

**Files:**
- Modify: `src/editor/app.ts` (`Ui` :42, the toolbar beside the frame-size select :791, `mountPreview` options :271)
- Modify: `src/editor/canvas.ts` (`viewShape` :31 → a viewer `Where`, `shapeBadge` :35, the draw at :323)
- Modify: `src/editor/layers-panel.ts:48,166`, `src/editor/timeline.ts:89-116`
- Modify: `src/editor/preview.ts:100` (`PreviewOptions` gains `placement?: Placement`)
- Test: `src/editor/canvas.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `Where`, `whereOf`, `meets`, `forPlayer` (Task 1); `setPlacement` (Task 3, for fixtures).
- Produces: `Ui.place?: Placement` (absent = both); `export const viewer = (ui: Pick<Ui, 'frame' | 'place'>): Where` in `canvas.ts`, replacing the uses of `viewShape` (keep `viewShape` if other code needs it).

- [ ] **Step 1: Failing tests.**
  - `canvas.test.ts` (beside the portrait test at :889): with `ui.place = 'screen'`, a web-only layer is not drawn and a screen-only one is; with `place` absent, both are drawn; with frame `vertical` and `place: 'screen'`, a landscape-only web-only layer is not drawn.
  - `app.test.ts`: a `select[data-field="place"]` with options `Screens and web` / `Screen` / `Web` (values `''`, `screen`, `web`); choosing Screen dims a web-only layer in the layers panel and timeline (the same `data-other-shape` attribute the shape uses) and the preview's player is started with `navigationSupport: 'notSupported'`; choosing Web starts it with the preview's usual value.
  - A layer marked screens-only shows a small badge in the timeline and layers panel (title `Screens only`), as `shapeBadge` does for shape; web-only shows one titled `Web only`.
- [ ] **Step 2:** Run `npx vitest run src/editor/canvas.test.ts src/editor/app.test.ts` — FAIL.
- [ ] **Step 3:** Implement. The switch is a `<select data-field="place">` right after the frame-size select, same styling; changing it restarts a running preview as the frame-size select does (`seekPreview(true)`). The preview passes `navigationSupport: 'notSupported'` only for `place === 'screen'`.
- [ ] **Step 4:** Run the two files, then `npm test`, `npm run typecheck`, `npm run build` — PASS.
- [ ] **Step 5: Commit** `feat(editor): preview the ad as a screen or the web`

### Final check

- [ ] `npm test`, `npm run typecheck`, `npm run build` in `~/cuelay` — all pass.
- [ ] Endcapt still builds against it: `cd ~/endcapt/design && npx vitest run && npx tsc --noEmit && npm run build`.
- [ ] Owner check in Chrome (`~/endcapt` `dev/demo.sh`): in the Breakfast flyer, mark the QR code Screens only and add a "Order now" text layer marked Web only; Put on screens; the paired screen shows the QR and not the text; the slot page's Preview shows the text and not the QR.
