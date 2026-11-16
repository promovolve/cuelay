# Groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Designers can group layers so they select, move, reorder and delete together, and the layers panel shows each group with its layers under it.

**Architecture:**
- A group is project data, not creative data. `Project.groups` is a list of `{ id, name, layers }`, and its members sit next to each other in the creative's z-order.
- The creative, the export and the overlay runtime never see groups. That gives the spec's "flattening on export" for free.
- The pure functions live in `src/editor/groups.ts` (group, ungroup, rename, block reorder, group-aware selection). The existing layer actions keep the invariants when layers are deleted, duplicated or reordered.

**Tech Stack:** TypeScript, lit-html, vitest (happy-dom / jsdom). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-14-cuelay-design.md`.
- §6.1 "Layers, groups, numeric X/Y/W/H, guides, snapping, multi-select, undo".
- §8, the owner's 2026-11-16 confirmation that v1 needs groups.
- The deferral note this plan answers, in `docs/superpowers/plans/2026-11-15-cuelay-editor-canvas.md`: "Groups need a tree in the layers panel and flattening on export".

## Global Constraints

- **Runtime and export.** Nothing in `src/runtime/` or `src/export/` changes. The runtime stays ≤ 12288 B gzip (`src/export/runtime-size.test.ts`).
- **Opening a file is a trust boundary.** `parseProject` validates every group field. Group names are bound as text or values, never as HTML.
- **Old files.** Project files are `version: 1`. A file with no `groups` opens with `groups: []`, and the version does not change.
- **Undo.** Every change is one undo step through `store.commit`. A drag is one step, as today.
- **How files may be changed:**
  - Source and test files change only through the Edit/Write tools: no `sed -i`, no python or perl, no shell heredocs.
  - Don't delete `dist/` or `.superpowers/sdd/*`, and don't run `npm run build`.
  - Never trigger a browser dialog. The discard `confirm` included: Chrome runs start from a saved state.
- **Commands.** Run tests as `npm test -- <path>`, and the dev server as `HTTP=1 ./node_modules/.bin/vite --host 127.0.0.1 --port 5173 --strictPort`. Never use `npx`.

## Review Focus

1. **Cmd+D on a group's top member.** The copy sits right above its source, which is outside the block, so it must join the group and the group must stay contiguous. Pinned in Task 2 (`a copy joins its source's group, even above the top member`).
2. **Moving an ungrouped layer up or down next to a group.** It jumps over the whole block and never lands inside it. Pinned in Task 2 (`a layer moving past a group jumps the whole block`).
3. **Deleting a group's layers.** Deleting some leaves the group with the rest. Deleting all, which is Delete with the group selected, leaves no empty group in the file. Pinned in Task 2 (`deleting the last member removes the group`).
4. **A hand-edited or foreign file's groups**: a missing layer, a layer in two groups, members that aren't next to each other, a duplicate group id. Each is refused, naming the field, and a file with no `groups` still opens. Pinned in Task 1 (`rejects …` rows and `a file without groups opens`).
5. **Pressing a grouped layer on the canvas.** It selects the whole group and the same press drags all of it, as one undo step. Pressing a member already selected on its own, from the panel, drags only that member. Pinned in Task 4 (`pressing a grouped layer drags its group, one undo step` and `a member picked in the panel drags alone`).

---

### Task 1: Groups in the project file

**Files:**
- Modify: `src/project/project.ts` (types, `emptyProject`, `parseProject`; `serializeProject` needs nothing), `src/project/project.test.ts`
- Modify: any test or source that builds a `Project` literal without `emptyProject()`. Find them with `npm run typecheck` once `groups` is required.

**Interfaces:**
- Produces:
  - `export type Group = { id: string; name: string; layers: string[] }`. `layers` is a set of layer ids, and its order means nothing: z-order comes from `creative.layers`.
  - `Project.groups: Group[]`, required, with `emptyProject().groups` equal to `[]`.

- [ ] **Step 1: Write the failing tests.**
  - `a file without groups opens`. Delete `groups` from the JSON: `parseProject(...).groups` equals `[]`.
  - `groups survive save and open`. A project with layers `a`, `b`, `c` and `groups: [{ id: 'group-1', name: 'Logo lockup', layers: ['a', 'b'] }]`: `parseProject(serializeProject(p))` deep-equals `p`.
  - New `rejects` rows, using the existing `file(o => …)` helper with three layers whose ids are `a`, `b`, `c` in this order:

```ts
['groups that are not an array', file(o => { o.groups = {}; }), /^groups: must be an array/],
['a group without a name', file(o => { o.groups = [{ id: 'g', name: '', layers: ['a'] }]; }), /^groups\[0\]\.name: must not be empty/],
['a group of a missing layer', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['zz'] }]; }), /^groups\[0\]\.layers\[0\]: no layer "zz"/],
['an empty group', file(o => { o.groups = [{ id: 'g', name: 'G', layers: [] }]; }), /^groups\[0\]\.layers: must not be empty/],
['a layer in two groups', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a'] }, { id: 'h', name: 'H', layers: ['a'] }]; }), /^groups\[1\]\.layers\[0\]: "a" is already in group "g"/],
['a duplicate group id', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a'] }, { id: 'g', name: 'H', layers: ['b'] }]; }), /^groups\[1\]\.id: duplicate "g"/],
['members that are not next to each other', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a', 'c'] }]; }), /^groups\[0\]\.layers: must be next to each other in the layer order/],
```

- [ ] **Step 2: Run** `npm test -- src/project/project.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `groups` is optional on read, defaulting to `[]`.
  - `id` and `name` must be non-empty strings, and so must every entry in `layers`. A layer id may appear only once in `layers`; refuse a repeat with `groups[i].layers[j]: duplicate "<id>"`.
  - **Contiguity:** the members' indexes in `creative.layers`, sorted, have `max - min + 1 === layers.length`.
  - Then run `npm run typecheck` and add `groups: []` wherever a `Project` literal now fails.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass, clean.

- [ ] **Step 5: Commit** `feat(project): groups in the project file`.

### Task 2: Group actions, and layer actions that keep groups whole

**Files:**
- Create: `src/editor/groups.ts`, `src/editor/groups.test.ts`
- Modify: `src/editor/actions.ts` (`deleteLayers`, `duplicateLayers`, `reorder`), `src/editor/actions.test.ts`

**Interfaces:**
- Consumes: `Project`, `Group` (Task 1); `nextNumber` from `actions.ts` (export it).
- Produces, in `groups.ts`:
  - `groupOf(p: Project, layerId: string): Group | undefined`
  - `pressSelection(p: Project, layerId: string): string[]`: the group's members in z-order, top first, or `[layerId]`.
  - `groupLayers(p: Project, ids: string[]): { project: Project; id: string } | { error: string }`
  - `ungroup(p: Project, groupId: string): Project`
  - `renameGroup(p: Project, groupId: string, name: string): Project`
  - `reorderGroup(p: Project, groupId: string, to: 'up' | 'down'): Project`
  - `wholeGroup(p: Project, ids: string[]): Group | undefined`: the group whose members are exactly `ids`, in any order.

- [ ] **Step 1: Write the failing tests.** Build each project from layers `a b c d e` (bottom to top) through `addLayer`, or from a literal.
  - **`groupLayers`:**
    - `grouping makes the members a block where the topmost was, in their order`. With `groupLayers(p, ['e', 'b'])`, the layers become `a c d b e`. The group is `{ id: 'group-1', name: 'Group 1', layers: ['b', 'e'] }` (members listed bottom to top).
    - `grouping needs two layers`. Gives `{ error: 'Select two or more layers to group' }`.
    - `groups don't nest`. Grouping a member of `group-1` with another layer gives `{ error: "A layer in a group can't be grouped again: groups don't nest" }`.
    - `ids keep counting`. After `group-1` is ungrouped, the next group is `group-2`, named `Group 2`.
  - **`ungroup` and `renameGroup`:**
    - `ungroup leaves the layers where they are`. The layer order is unchanged and `groups` is `[]`.
    - `renameGroup`. The name is changed; an empty or whitespace-only name returns `p` unchanged.
  - **`reorderGroup`:**
    - `a group moves past its neighbour, layer or block`. With group `{c, d}` in `a b c d e`: `'up'` gives `a b e c d`, and `'down'` gives `a c d b e`. With a second group `{a, b}`, `'down'` from `a b c d e` gives `c d a b e`. At either end it returns `p`.
  - **Selection helpers:**
    - `pressSelection` gives the members of the group, or the layer alone.
    - `wholeGroup` matches exactly; a subset or a superset gives `undefined`.
  - **Layer actions** (`actions.test.ts`):
    - `a layer moving past a group jumps the whole block`. With group `{b, c}` in `a b c d`: `reorder(p, 'a', 'up')` gives `b c a d`, and `reorder(p, 'd', 'down')` gives `a d b c`.
    - `a member moves only inside its group`. With group `{b, c}`: `reorder(p, 'c', 'up')` returns `p`, `reorder(p, 'b', 'up')` gives `a c b d`, and `'top'`/`'bottom'` on a member go to the block's top or bottom.
    - `a copy joins its source's group, even above the top member`. With group `{b, c}`, `duplicateLayers(p, ['c'])` puts the copy right above `c` and in the group.
    - `deleting some members keeps the group with the rest`.
    - `deleting the last member removes the group`.

- [ ] **Step 2: Run** `npm test -- src/editor/groups.test.ts src/editor/actions.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Imports:** `groups.ts` imports from `actions.ts`, never the reverse. `actions.ts` reads `p.groups` directly.
  - **`groupLayers`:** the topmost selected layer keeps its index. The other selected layers move directly below it, in their old relative order. For example, `a b c d e` grouping `e, b` gives `a c d b e`.
  - **`reorder`:** for a grouped layer, clamp `up`/`down`/`top`/`bottom` to the block's indexes. For an ungrouped layer, `up`/`down` skip over an adjacent block as one step, and `top`/`bottom` are unchanged, since an end never splits a block.
  - **`deleteLayers`:** prune deleted ids from `groups` and drop groups left empty.
  - **`duplicateLayers`:** add each copy's id to its source's group.

- [ ] **Step 4: Run** `npm test`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(editor): group, ungroup and reorder groups; layer actions keep groups whole`.

### Task 3: The layers panel as a tree

**Files:**
- Modify: `src/editor/layers-panel.ts`, `src/editor/editor.css`, and the existing panel tests (`src/editor/panels.test.ts` or wherever `layersPanel` is tested)

**Interfaces:**
- Consumes: `groupOf`, `groupLayers`, `ungroup`, `renameGroup`, `reorderGroup`, `wholeGroup` (Task 2).
- Produces: `PanelEvents.refuse?(message: string): void`, so a refused Group reaches the banner. The app passes its existing refusal handler.

- [ ] **Step 1: Write the failing tests:**
  - `a group shows as a row with its layers under it`. With group `{b, c}` named `Logo lockup` in `a b c d`, the rows top first are:
    - `d`;
    - `[data-group="group-1"]` showing `Logo lockup`;
    - `c` and `b` with class `in-group`;
    - `a`.
  - `clicking a group row selects its layers; shift adds or removes them`. Expect `select` to be called with `['c', 'b']`. A group row is `aria-selected="true"` when `wholeGroup` matches the selection.
  - `clicking a member row selects that layer alone`.
  - `Group groups the selection`. `[data-action="group"]` above the list is disabled when fewer than 2 layers are selected. Clicked with `b` and `d` selected, it commits `groupLayers` and selects the members. With a refusal, `refuse` gets the message and nothing is committed.
  - `the group row's buttons`. `[data-action="ungroup"]` ungroups. `up` and `down` call `reorderGroup` and are disabled at the ends. Double-click renames like a layer row, committing `renameGroup` on change.
  - `a member's up and down stop at the block's edges`. The disabled state follows Task 2's clamp.
  - `group names are text`. A group named `<b>x</b>` shows literally, and the panel has no `b` element.

- [ ] **Step 2: Run** the panel tests. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Walk `layers` top first. When a layer's group differs from the previous row's, emit the group row before it.
  - Member rows get `class="in-group"`, indented 16 px in `editor.css`.
  - Group rows use the same row markup and rename behaviour as layer rows, with `data-group`, the glyph `G`, and the actions `up`, `down`, `ungroup` (glyph `⇲`, label `Ungroup`).

- [ ] **Step 4: Run** `npm test`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(editor): the layers panel shows groups as a tree`.

### Task 4: Canvas, shortcuts, properties

**Files:**
- Modify: `src/editor/canvas.ts` (the press in `onDown`, around the `// Pressing an unselected layer selects it` branch), `src/editor/app.ts` (`onKey`), `src/editor/properties.ts` (`properties`), and the tests `src/editor/canvas.test.ts`, `src/editor/app.test.ts`

**Interfaces:**
- Consumes: `pressSelection`, `groupOf`, `groupLayers`, `ungroup`, `wholeGroup` (Task 2).

- [ ] **Step 1: Write the failing tests:**
  - **Canvas** (`canvas.test.ts`, using the file's existing pointer helpers):
    - `pressing a grouped layer drags its group, one undo step`. With group `{b, c}`, nothing selected: press `b`, then move by 20, 10 and release. The selection is `['c', 'b']`, both boxes moved by 20, 10, and one `store.undo()` puts both back.
    - `a member picked in the panel drags alone`. With selection `['b']`, a press and drag on `b` moves only `b`.
    - `shift-pressing a grouped layer adds or removes its whole group`.
  - **Shortcuts** (`app.test.ts`):
    - `Cmd+G groups the selection`. Ctrl works too. The default is prevented, and a refusal goes to the banner.
    - `Shift+Cmd+G ungroups every group the selection touches`.
    - `Delete with a group selected removes its layers and the group`.
  - **Properties:**
    - `a selected group is named in the properties`. With `wholeGroup` matching, the panel reads `Logo lockup · 2 layers`. Any other multi-selection reads `N layers selected`, as today.
  - **Export:**
    - `groups never reach the export`. Export a grouped project through the app. `overlay.html` does not contain the group's name or `"groups"`, and is byte-identical to the export of the same project with `groups: []`.

- [ ] **Step 2: Run** the tests. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Canvas:** pressing an unselected layer selects `pressSelection(p, hit.id)` instead of `[hit.id]`, and Shift toggles that whole list. A hit already in the selection keeps the selection, as today.
  - **Shortcuts:** `Cmd/Ctrl+G` runs `groupLayers(store.state, ui.selection)`, and `Shift+Cmd/Ctrl+G` commits `ungroup` for each group with a selected member, in one step.
  - **Timeline:** unchanged. A bar is one layer's timing. `ponytail:` add group rows to the timeline if designers want to move a group in time.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass, clean.

- [ ] **Step 5: Commit** `feat(editor): select, move and group from the canvas and the keyboard`.

### Task 5: Chrome end to end

**Files:**
- Modify: `docs/editor-e2e.md` (add a section "7")

Run on the dev server, in a fresh tab, with real clicks, drags and key presses. Start no step that would raise the discard `confirm`.

- [ ] **Step 1: Group from the canvas.** Add text, a box and an image. Shift-click the text and the box on the canvas, then press Cmd+G. The panel shows `Group 1` with the two layers indented under it.
- [ ] **Step 2: Drag the group.** Press the box on the canvas: both are selected and the properties read `Group 1 · 2 layers`. Drag it by about 50 px: both move by the same amount, and one Cmd+Z puts both back.
- [ ] **Step 3: Work on one member.** Click the text's row in the panel and drag the text on the canvas: only the text moves.
- [ ] **Step 4: Rename, duplicate, reorder.**
  - Rename the group to `Logo lockup` by double-clicking its row.
  - Cmd+D on the top member: the copy appears in the group.
  - Move the image up past the group with its ↑ button: it jumps over the whole group.
- [ ] **Step 5: Save, reload, open.**
  - Save, then reload the tab, with no unsaved changes so no prompt appears. Open the saved file. If the picker can't be driven, stand in for it as in §6, and mark the step ⚠️.
  - The group, its name and its members are back, and the file opens without the review because this browser saved it.
- [ ] **Step 6: Ungroup and export.**
  - Shift+Cmd+G ungroups: the layers stay where they are.
  - Export with a tag, as in §5. The zip's `overlay.html` has no `Logo lockup`.
- [ ] **Step 7: Record and commit.** Record each step ✅ or ⚠️ with what was seen in `docs/editor-e2e.md` §7. Commit `docs(editor): groups end to end`.

## Calls made without the owner

- **Groups are project data, not creative data.** The export and the runtime never see them, so a group can't change what viewers get.
- **Groups don't nest** in v1. Grouping a member is refused with a message. `ponytail:` add nesting by giving a group a `parent`, if designers ask for it.
- **A group's layers stay next to each other in the z-order.** That is what makes the panel a tree. Grouping pulls the selection together where its topmost layer was.
- **Pressing a grouped layer on the canvas selects the group.** To work on one member, pick it in the layers panel. There is no double-click to enter a group in v1.
- **A group has no position, size, timing or pins of its own.** Its layers keep theirs, so a group can't change how a layer pins to a resized player.
- **A group of one is kept.** Only a group whose last layer is deleted goes away.
- **The timeline is unchanged:** one bar per layer.

## Not in this plan

- Nested groups, group-level timing on the timeline, collapsing a group's rows.
- Brand-lift destination (§8): deferred by the owner.
