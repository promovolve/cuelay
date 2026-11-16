# Content in an L-shape band Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A text, image, box or card layer can be shown *in* an L-shape band: revealed and clipped with the band as the video shrinks and grows back, never shown when the player refuses, and moved with the band when the shrink's scale, corner or layout changes.

**Architecture:** A layer gets an optional `inBand` naming a band layer bound to the same shrink. Its `box` stays in frame px, where it shows once the video has shrunk, so the editor's selection, drag, resize, snap and text editing work unchanged. The runtime Stage puts the layer's element inside the band's inner element (laid out at the band's final size), with its box made local to the band's final rect (from `bandRect`, never the band's box), and gives it the band's phase. `syncBands` keeps the relation sound: what is in a band moves with it, and a layer whose band is gone or no longer a band leaves it.

**Tech Stack:** TypeScript, lit-html (editor), vitest (happy-dom; jsdom for container units). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md`, Player track bullet, the **Content in a band** paragraph (owner, 2026-11-16). Builds on the L-shape plan `docs/superpowers/plans/2026-11-16-cuelay-l-shape.md` and branch `fix/l-shape-layout` (`1bb8db9`: the corner band stays a corner band under every layout, with no size outside `corner`).

## Global Constraints

- No new dependency (30-day npm cooldown; exact pins). Never `npx`.
- Edit source, test and doc files with Edit/Write only: no `sed -i`, heredoc or script edits.
- Tests: `npm test -- <path>`; types: `./node_modules/.bin/tsc --noEmit -p .`. Never `npm run build` (it empties `dist/`).
- Every creative string goes through `textContent` or a style property; nothing is parsed as HTML (stage.ts header).
- The creative format stays `version: 1`; `inBand` is optional and absent when the layer is in no band.
- Layout is pure CSS once placed: what is in a band uses `%` of the band (via `boxCss`) and the band's container-unit inner, no measuring.
- The runtime never reads a band's `box` (bands.ts: editor-only bookkeeping); band geometry at runtime comes from `bandRect`.
- A saved file always reopens: every editor action leaves `inBand` valid, and `parseCreative` refuses an invalid one.
- English UI copy; no `@name` handles in commits.

## Review Focus

1. A band hidden in the editor (eye toggle): what is in it is not drawn and not exported. Otherwise the exported creative names a missing band and the ad fails to parse. Pinned in Task 3 (`shippedCreative`).
2. Deleting a band, unbinding it (Shown → Timeline), or deleting its shrink: the layers in it stay where they are, with `inBand` gone, and the file still parses. Pinned in Task 3.
3. A layer in the corner band while the layout is not "Three pieces": it is not drawn (the band has no size) and a press does not pick it. Pinned in Task 2 (Stage, clipped) and Task 4 (canvas).
4. A press on a layer in a band whose band is later in the layer list: the layer is picked, not the band. Pinned in Task 4.
5. A player that refuses the shrink: nothing in a band shows, even with a `fade` enter preset. Pinned in Task 2.

---

### Task 1: The model, its validation and `syncBands`

**Files:**
- Modify: `src/creative/creative.ts` (`Layer`, `parseCreative`), `src/creative/bands.ts` (`syncBands`)
- Test: `src/creative/creative.test.ts` (describe `parseCreative bands`), `src/creative/bands.test.ts`

**Interfaces:**
- Produces: `Layer.inBand?: string`, the id of a band layer (`band` set) whose `timing.event` equals this layer's `timing.event`. Doc comment: "Shown in this band: revealed and clipped with it. The box is in the frame, where it shows once the video has shrunk."
- Produces: `syncBands(c: Creative): Creative`, as today plus two rules: (a) a layer in a band moves by the band's box change (new box x/y minus old box x/y; its size is kept); (b) a layer whose `inBand` does not name a band bound to its own `timing.event` loses `inBand`, its box unchanged.

- [ ] **Step 1: Write the failing tests**

In `creative.test.ts`, inside `describe('parseCreative bands', …)` (reuse its `shrink` helper and `fixture`):

```ts
test('accepts a layer in a band of its shrink', () => {
  const c = fixture({ events: [{ ...shrink('s', 5, 6), layout: 'corner' }] });
  c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', inBand: 'b', timing: { event: 's' } }];
  expect(() => parseCreative(c)).not.toThrow();
});
test.each([
  ['no such layer', (c: Creative) => { c.layers[1].inBand = 'zz'; }],
  ['not a band', (c: Creative) => { delete c.layers[0].band; }],
  ['another shrink', (c: Creative) => { c.layers[1].timing = { event: 't' }; }],
  ['on the timeline', (c: Creative) => { c.layers[1].timing = { in: 0, out: 1 }; }],
])('refuses inBand: %s', (_, f) => {
  const c = fixture({ events: [shrink('s', 5, 6), shrink('t', 8, 9)] });
  c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', inBand: 'b', timing: { event: 's' } }];
  f(c);
  expect(() => parseCreative(c)).toThrow('layers[1].inBand: must name a band bound to the same shrink');
});
test('refuses a band in a band', () => {
  const c = fixture({ events: [shrink('s', 5, 6)] });
  c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', band: 'horizontal', inBand: 'b', timing: { event: 's' } }];
  expect(() => parseCreative(c)).toThrow('layers[1].inBand: a band cannot be in a band');
});
```

(`shrink(id, at, end)` is the describe's existing helper; if its signature differs, adapt the calls, not the assertions.)

In `bands.test.ts`:

```ts
test('syncBands moves what is in a band with it, size kept', () => {
  const base = fixture().layers[0];
  const ev = (scale: number): PlayerEvent => ({ id: 's', type: 'shrink', at: 1, duration: 5, scale, corner: 'top-left', layout: 'corner', fallback: 'skip' });
  const band: Layer = { ...base, id: 'b', timing: { event: 's' }, band: 'vertical' };
  const kid: Layer = { ...base, id: 'k', timing: { event: 's' }, inBand: 'b', box: { x: 700, y: 50, width: 100, height: 40, h: 'scale', v: 'scale' } };
  const at6 = syncBands(fixture({ frame: { width: 1000, height: 500 }, events: [ev(0.6)], layers: [band, kid] }));
  const at8 = syncBands({ ...at6, events: [ev(0.8)] });
  expect(at8.layers[0].box.x).toBe(800);
  expect(at8.layers[1].box).toEqual({ ...kid.box, x: 900 });
});

test('syncBands takes a layer out of a band that is gone or no longer a band', () => {
  const base = fixture().layers[0];
  const ev: PlayerEvent = { id: 's', type: 'shrink', at: 1, duration: 5, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' };
  const kid: Layer = { ...base, id: 'k', timing: { event: 's' }, inBand: 'b' };
  const gone = syncBands(fixture({ events: [ev], layers: [kid] }));
  expect('inBand' in gone.layers[0]).toBe(false);
  expect(gone.layers[0].box).toEqual(kid.box);
  const plain = syncBands(fixture({ events: [ev], layers: [{ ...base, id: 'b', timing: { event: 's' } }, kid] }));
  expect('inBand' in plain.layers[1]).toBe(false);
});
```

- [ ] **Step 2: Run them, watch them fail**

Run: `npm test -- src/creative`
Expected: the new tests FAIL (inBand is accepted unchecked; syncBands leaves `k` where it is).

- [ ] **Step 3: Implement**

`creative.ts`: add `inBand?: string` to `Layer`. In `parseCreative`, after all layers are parsed (the check needs every layer), for each layer with `inBand !== undefined`: `str(…)`; if it has `band`, fail `layers[i].inBand` with `a band cannot be in a band`; else, unless it has event timing and the named layer exists, has `band` and the same `timing.event`, fail with `must name a band bound to the same shrink`.

`bands.ts` `syncBands`: compute the new band boxes as today, then map once more: a layer with `inBand` whose band (in the new layers) is a band with the same `timing.event` gets `box.x/y` plus that band's new minus old box x/y; otherwise it loses `inBand`.

- [ ] **Step 4: Run them, watch them pass; run the suite**

Run: `npm test -- src/creative` then `npm test` and `./node_modules/.bin/tsc --noEmit -p .`
Expected: all pass, tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/creative
git commit -m "feat(l-shape): a layer can be in a band (inBand), validated; it moves with its band and leaves a band that is gone"
```

---

### Task 2: The Stage draws what is in a band inside it

**Files:**
- Modify: `src/runtime/stage.ts`
- Test: `src/runtime/stage.test.ts` (describe `bands`), `src/runtime/stage-bands.test.ts` (jsdom)

**Interfaces:**
- Consumes: `Layer.inBand` (Task 1), `bandRect(piece, layout, corner, scale): Frac` (`src/creative/bands.ts`).
- Produces: no new API. A layer in a band is a child of that band's `.cuelay-inner`, styled `boxCss(local, size)` where `size` = the band's final rect in frame px (`bandRect(piece, layout, corner, shrink.scale)` × `creative.frame`) and `local` = its box minus that rect's x/y. Its phase is its band's phase (the band rule in `update`, not `layerPhase`).

- [ ] **Step 1: Write the failing tests**

In `stage.test.ts`, describe `bands`, add to `make` an optional extra layer list, or build inline:

```ts
const kid = (box: Partial<Layer['box']> = {}): Layer => ({
  ...fixture().layers[0], id: 'k', inBand: 'v', timing: { event: 'shrink-1' }, enter: 'fade',
  box: { x: 700, y: 60, width: 200, height: 90, h: 'scale', v: 'scale', ...box },
});
const withKid = () => {
  const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' }] });
  c.frame = { width: 1000, height: 500 };
  c.layers = [kid(), band('v', 'vertical')]; // listed before its band: still drawn inside it
  return new Stage(c, root);
};
test('a layer in a band is drawn inside it, placed in % of the band at its final size', () => {
  withKid();
  expect(el('k').parentElement).toBe(inner('v'));
  expect([el('k').style.left, el('k').style.top, el('k').style.width, el('k').style.height]).toEqual(['25%', '20%', '50%', '30%']);
});
test('a layer in a band has its band\'s phase, and never shows when the player refuses', () => {
  const s = withKid();
  s.update(2, () => 'on'); // refused: the event is on (showAnyway) but the video was never shrunk
  expect(el('k').dataset.phase).toBe('after');
  s.video('shrink-1', 0.8);
  s.update(2, () => 'on');
  expect(el('k').dataset.phase).toBe('on');
  s.video('shrink-1', 1);
  s.update(9, () => 'after');
  expect(el('k').dataset.phase).toBe('after');
});
```

(The band `v` final rect at 0.6 top-left is x 600, y 0, 400 × 300 px: 700→25 %, 60→20 %, 200→50 %, 90→30 %. `el` and `inner` are the describe's helpers.)

- [ ] **Step 2: Run them, watch them fail**

Run: `npm test -- src/runtime/stage.test.ts`
Expected: FAIL (`k` is a child of the stage, placed in % of the frame, with its own phase).

- [ ] **Step 3: Implement**

In the constructor, render every layer as today, then move each layer whose `inBand` names a rendered band into that band's `.cuelay-inner` (array order among siblings). In `renderLayer`, a layer in a band is styled from the band's final rect as above, not `boxCss(box, frame)`. A layer whose band is not in this creative is not rendered (the editor draws hidden layers' creative without them; Task 3 keeps them out of exports). In `update`, a layer in a band takes the band's `{ piece, layout, shrink }` entry for the phase rule, so the existing band expression decides.

- [ ] **Step 4: Run, pass; then the suite and tsc**

Run: `npm test -- src/runtime` then `npm test` and `./node_modules/.bin/tsc --noEmit -p .`
Expected: all pass, tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/runtime
git commit -m "feat(l-shape): the Stage draws a layer in a band inside it, revealed and clipped with it, with its phase"
```

---

### Task 3: Editor actions keep `inBand` sound

**Files:**
- Modify: `src/editor/actions.ts`
- Test: `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `Layer.inBand`, `syncBands` rules (Task 1).
- Produces: `placeInBand(p: Project, layerId: string, bandId: string): Project`. Sets `timing: { event: <band's shrink> }` and `inBand: bandId`; fits the box inside the band's box (width/height at most the band's, then x/y clamped so the box lies inside it). Returns `p` unchanged for a marquee, for a band, or when `bandId` is not a band.
- Produces: `dropBand` also drops `inBand`. `deleteLayers`, `deleteEvent`, `setTiming` and `bindLayer` return `synced(…)`, so a layer in a deleted or demoted band leaves it. `shippedCreative` leaves out hidden layers **and** layers in a hidden band.

- [ ] **Step 1: Write the failing tests**

Using the file's `lshape()` helper (frame 1000 × 500, shrink `shrink-1` at 4.26, layers `[side, bottom, corner]` = `r.layers`) and `addLayer`:

```ts
const withText = () => {
  const r = lshape();
  const t = addLayer(r.project, 'text');
  return { ...r, project: t.project, text: t.id };
};
test('placeInBand binds to the band\'s shrink and fits the box inside the band', () => {
  const r = withText();
  const side = r.project.creative.layers.find(l => l.id === r.layers[0])!.box; // x 600, y 0, 400 × 500 (vertical layout)
  const q = setBox(r.project, r.text, { ...r.project.creative.layers.find(l => l.id === r.text)!.box, x: 20, y: 480, width: 900, height: 60 });
  const p = placeInBand(q, r.text, r.layers[0]);
  const l = p.creative.layers.find(x => x.id === r.text)!;
  expect([l.inBand, l.timing]).toEqual([r.layers[0], { event: 'shrink-1' }]);
  expect(l.box).toMatchObject({ x: side.x, width: side.width, y: side.y + side.height - 60, height: 60 });
  expect(() => parseCreative(p.creative)).not.toThrow();
});
test('placeInBand leaves a marquee, a band, or a non-band target alone', () => {
  const r = withText();
  const m = addLayer(r.project, 'marquee');
  expect(placeInBand(m.project, m.id, r.layers[0])).toBe(m.project);
  expect(placeInBand(r.project, r.layers[1], r.layers[0])).toBe(r.project);
  expect(placeInBand(r.project, r.text, r.text)).toBe(r.project);
});
test('a layer leaves its band when the band is deleted, unbound or its shrink deleted; the file still parses', () => {
  const r = withText();
  const p = placeInBand(r.project, r.text, r.layers[0]);
  const box = p.creative.layers.find(x => x.id === r.text)!.box;
  for (const q of [deleteLayers(p, [r.layers[0]]), bindLayer(p, r.layers[0], null), setTiming(p, r.layers[0], { in: 1, out: 2 }), deleteEvent(p, 'shrink-1')]) {
    const l = q.creative.layers.find(x => x.id === r.text)!;
    expect('inBand' in l).toBe(false);
    expect(l.box).toEqual(box);
    expect(() => parseCreative(q.creative)).not.toThrow();
  }
  const own = bindLayer(p, r.text, null);
  expect('inBand' in own.creative.layers.find(x => x.id === r.text)!).toBe(false);
});
test('a hidden band hides what is in it from the shipped creative', () => {
  const r = withText();
  const p = toggleHidden(placeInBand(r.project, r.text, r.layers[0]), r.layers[0]);
  const shipped = shippedCreative(p);
  expect(shipped.layers.map(l => l.id)).not.toContain(r.text);
  expect(() => parseCreative(shipped)).not.toThrow();
});
```

(Import `placeInBand`, `setTiming`, `toggleHidden`, `shippedCreative` and `parseCreative` if not already. If `lshape()`'s layout is `corner`, the side band's box is 400 × 300: read `side` from the project as the test does, so the expectation follows.)

- [ ] **Step 2: Run them, watch them fail**

Run: `npm test -- src/editor/actions.test.ts`
Expected: FAIL (`placeInBand` is not exported).

- [ ] **Step 3: Implement** as in Interfaces.

- [ ] **Step 4: Run, pass; suite and tsc**

Run: `npm test -- src/editor/actions.test.ts` then `npm test` and `./node_modules/.bin/tsc --noEmit -p .`
Expected: all pass, tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/editor/actions.ts src/editor/actions.test.ts
git commit -m "feat(l-shape): placeInBand; deleting, unbinding or hiding a band keeps what was in it sound"
```

---

### Task 4: The editor: "Shown: In <band>", the canvas, the spec check

**Files:**
- Modify: `src/editor/properties.ts`, `src/editor/canvas.ts`
- Test: `src/editor/panels.test.ts`, `src/editor/canvas.test.ts`

**Interfaces:**
- Consumes: `placeInBand`, `bindLayer` (Task 3), `bandsOf(c, shrinkId)` (`src/creative/bands.ts`).
- Produces: the Shown select lists, right after each shrink that has bands, one option per band: value `band:<id>`, label `In <band name>`. Its value is `band:<inBand>` for a layer in a band. Picking a `band:` option commits `placeInBand`; any other option commits `bindLayer` as today. Bands do not get `band:` options (a band cannot be in a band); marquees have no Shown select (unchanged). For a layer in a band, the Timing section's hint reads `Shown with <band name>: revealed and clipped with it` under the select.
- Produces (canvas): a layer in a band counts as visible exactly when its band does and the band has a place in the layout (the existing `visible` and `placed` helpers applied to the band). `hitAt` picks a layer in a band before any band: bands are tried last.

- [ ] **Step 1: Write the failing tests**

`panels.test.ts` (next to the layout-select test; `mount(project, selection, event?)`, `options(field)`, `field(name)`, `$` are the file's helpers):

```ts
test('Shown offers the bands; picking one puts the layer in it', () => {
  const made = addLShape(three(), 2);
  if ('error' in made) throw new Error(made.error);
  const id = made.project.creative.layers.find(l => !l.band)!.id;
  mount(made.project, [id]);
  const names = made.layers.map(b => `In ${made.project.creative.layers.find(l => l.id === b)!.name}`);
  expect(options('timing')).toEqual(expect.arrayContaining(names));
  field('timing').value = `band:${made.layers[1]}`;
  field('timing').dispatchEvent(new Event('change', { bubbles: true }));
  expect(store.state.creative.layers.find(l => l.id === id)!.inBand).toBe(made.layers[1]);
  mount(store.state, [made.layers[0]]);
  expect(options('timing').some(o => o.startsWith('In '))).toBe(false);
});
```

(Adapt `three()` and the `addLShape` time to the file's fixtures; `options` returns labels.)

`canvas.test.ts` (in the L-shape describe; reuse `project()`, `mount`, `at`, `down`, `up`, `ui`):

```ts
test('a press inside a band picks the layer in it, and nothing in the corner band shows outside its layout', () => {
  const made = addLShape(project(), 5);
  if ('error' in made) throw new Error(made.error);
  const text = 'text-1'; // or the fixture's first non-band layer id
  let p = placeInBand(made.project, text, made.layers[1]);
  mount(p);
  at(6);
  const b = box(text);
  down(b.x + 2, b.y + 2);
  up(b.x + 2, b.y + 2);
  expect(ui.selection).toEqual([text]);
  p = setLayout(placeInBand(p, text, made.layers[2]), made.id, 'vertical');
  mount(p);
  at(6);
  const c = box(text);
  down(c.x + 2, c.y + 2);
  up(c.x + 2, c.y + 2);
  expect(ui.selection).not.toContain(text);
});
```

(Adapt `text` to an id the canvas fixture has; `box(id)` reads the layer's box from the store.)

- [ ] **Step 2: Run them, watch them fail**

Run: `npm test -- src/editor/panels.test.ts src/editor/canvas.test.ts`
Expected: FAIL (no `In …` options; the press picks the band).

- [ ] **Step 3: Implement** as in Interfaces.

- [ ] **Step 4: Run, pass; suite and tsc**

Run: `npm test` and `./node_modules/.bin/tsc --noEmit -p .`
Expected: all pass, tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/editor
git commit -m "feat(l-shape): Shown: In <band> puts a layer in a band; the canvas picks it before the band"
```

After the last task, the controller checks in Chrome (tab per the session notes): an L-shape at 10 s, a text layer put in the bottom band, preview with and without "Refusing player", and a layout switch moving it with the band.
