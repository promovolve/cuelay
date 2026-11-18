# Landscape and portrait in one ad — design

Owner request, 2026-11-18. Extends the main spec `docs/superpowers/specs/2026-11-14-cuelay-design.md`.

## Intent

A squeezeback does not work in a portrait player (a phone held upright, a portrait store screen). The shrink resizes the player's whole video area, and a landscape video letterboxes inside it: the shrunk "video" is a small picture in a tall black box, and the panels wrap the box, not the picture. The owner wants the designer to be able to give portrait players something else for those moments, **without making two creatives**: one ad, edited once, with the parts that don't suit a tall screen marked for one shape.

## Goals

- Each layer and each Player event can be marked **Landscape only** or **Portrait only**. Unmarked (the default) shows in both.
- The runtime picks the player's shape **once, when the ad starts** (owner: a switch mid-ad isn't normally allowed), and drops what isn't for that shape. It keeps that choice to the end, even if the player later changes size (fullscreen, rotation).
- A new squeezeback starts as Landscape only.
- The editor shows the ad as one shape at a time, so the designer sees what a portrait or landscape viewer gets, and can mark things from the properties panel.
- Ads that mark nothing behave exactly as today.

## Non-goals

- Per-shape values of a layer's position, timing or style (approach B below). The layers' pins and Scale already adapt a layer to the player's size.
- A squeezeback that works in portrait (shrinking the picture rather than the player area). The upgrade path if advertisers ask for it.
- Switching shape mid-ad.
- Shapes other than these two (square counts as landscape).
- Editing on a portrait frame. Design stays the one place layers are placed (owner).
- Store screens. `<cuelay-video>` shapes its box to the ad's frame and reports that size, so a store screen always gets the shape the ad was designed in. Reporting the screen's real size is a follow-up, once Endcapt's screens are known to be portrait (owner).
- Changing projects saved before this: their squeezebacks stay unmarked, shown in both shapes. Nothing has shipped; one select marks an old one (my call).

## Anti-goals

- Two designs to keep in sync. Anything not marked is shared, so a text or colour change is made once.
- A portrait viewer getting a broken squeezeback by default.
- A file that says something impossible, like a layer that only shows during a landscape-only event being marked portrait only.

## Approaches (owner picked A)

- **A. Each layer and event says which shape it's for (picked).** One optional field; the runtime filters at start. Small, keeps "edit once", and covers the squeezeback case directly.
- **B. Portrait values per layer** (position, timing, style). Most flexible, but every field needs a "this shape / both" switch and it's hard to tell which value applies. Pins already handle most repositioning.
- **C. A second list of events for portrait.** Reads like an "alternative timeline", but layers tied to a landscape event need portrait twins, which drifts back to two designs.

## Design

### Data

- `Layer` and every `PlayerEvent` get an optional `orientation?: 'landscape' | 'portrait'`. Absent = both. `Creative.version` stays 1: the field is optional, and every export ships the runtime that reads it.
- **What follows what.** Some things can't be marked on their own; they take the shape of what they hang on:
  - a layer bound to an event (`timing: { event }`) follows that event, including a squeezeback's panels and the reply layers of a member scan;
  - a layer in a band (`inBand`) follows its band, so its shrink;
  - a `scanned` event follows its QR layer.
  Such a layer or event may carry no `orientation` of its own; the parser rejects one that does, and the editor doesn't offer the control (it says what it follows instead).
- Parser: `orientation`, when present, must be one of the two values, and only on things that can carry it.
- **Rules that limit events count per shape** (my call): two events of the same type may overlap in time when they can never play together (one Landscape only, the other Portrait only); one `extend` and one member scan per shape, not per ad. Something unmarked counts in both shapes. The editor's add and move checks (`eventProblem`, `addEvent`, `addSqueezeback`) follow the same rule.

### Choosing the shape (runtime)

- At `init`, `environmentData.videoDimensions`: taller than wide is **portrait**, otherwise **landscape** (a player that reports no size, 0×0, is landscape: today's behaviour).
- One pure function, `forOrientation(creative, shape): Creative` (in `src/creative/`), drops every layer and event not for that shape, and everything that follows them. The overlay calls it after `parseCreative` and `fillVariables`, before the Stage and the Player track are built. Nothing else in the runtime changes.
- The same function serves every host: IMA/SIMID players, the editor preview and `<cuelay-video>` (which, for now, always reports the design frame; see Non-goals).

### Editor

- **Design shows everything** (owner): it stays the one frame where layers are placed and edited, and draws every layer and event whatever its shape, as today. Layers and events marked for one shape carry a small badge (Landscape only / Portrait only) in the Layers panel, the timeline and the canvas's selection note, so the designer can tell them apart. Layers are placed once in the design frame; their pins adapt them to each player, as now.
- **The other frame sizes show one viewer's ad:** Vertical is portrait; Small, Large and Fullscreen are landscape. They are view-only already; the canvas draws them through `forOrientation`, so the designer sees exactly what that viewer gets.
- **Timeline and Layers panel** while one of those frame sizes is chosen: rows and Player events not for its shape stay listed but greyed, with the shape in their tooltip.
- **Properties:** a "Shown in" select, Both / Landscape only / Portrait only, on layers and events that can carry it (for a squeezeback, in the shared panels view, where it marks the shrink). For one that follows something, a line saying what it follows ("Follows Shrink 1: Landscape only").
- **Preview:** no change; it passes the player size it already passes, and the runtime picks the shape.
- **New squeezeback:** its shrink is created with `orientation: 'landscape'`, whatever the reference video's shape (Design shows it either way). A plain shrink, pause and the rest default to both.

### Export

No change: `orientation` is in the creative JSON the overlay reads.

## Left to the builder

- Exact wording of the select, the notes and tooltips (plain words, as elsewhere in the editor).
- How the greyed rows and the badges look (reuse the existing hidden and ghost styles where they fit).
- "Shown in" on a group or a multi-selection (set each that can carry it, or leave it out).
- Where `forOrientation` sits relative to `shippedCreative` in the editor (both are filters over the project's creative).
- Tests: the parser rules, `forOrientation` and its follow rules, the overlay picking the shape from `videoDimensions`, the editor's view per frame size, and the squeezeback default.
