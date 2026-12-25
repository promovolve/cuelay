# Remove background: implementation plan

> **For agentic workers:** executed natively (superpowers:executing-plans), one fresh review of the whole branch at the end.

**Goal:** an image layer's background is removed inside the editor, with brushes to fix it.
**Architecture:** pure matte code ported from Promovolve under `src/editor/cutout/`; the model and engine load on the first
press; a native `<dialog>` owns the brushes; `app.ts` fetches the image and stores the result.
**Tech stack:** TypeScript, lit-html, onnxruntime-web 1.31.1 (CPU build), vitest.
**Spec:** docs/superpowers/specs/2026-12-25-remove-background-design.md

## Global constraints
- Nothing from a CDN. The engine and model are not in the editor's first load.
- Long edge at most 2000 px; preview at 1000 px. One undo step. The layer is unchanged on any failure.
- Every word goes through `w('…')`; Promoreel's `ja.ts` has each.

## Review focus
- Safari cannot encode WebP: the file is then a PNG and must be named so.
- Cancel while the model is still loading: closes, changes nothing.
- Storing fails: said in the dialog, Apply works again.
- A failed model download is tried again on the next press.
- Editor shortcuts (Delete, undo, arrows) must not reach the layer behind the dialog.

## Tasks
1. **Matte code.** `cutout/refine.ts` (`refineMatte`), `cutout/hints.ts` (`paintStroke`, `applyHints`, `resampleHints`, `hasHints`,
   `KEEP`, `DROP`), `cutout/mask.ts` (`maskToAlpha`, `opaqueFraction`, `outputSize`, `cutoutFile`, `findSubject(bitmap)`,
   `compose(bitmap, matte, hints, maxEdge)`), with Promovolve's tests. `u2netp.onnx` and NOTICE.
2. **Dialog.** `cutout/dialog.ts`: `openCutout(parent, { bitmap, find, compose, encode, store }): Promise<void>`. Tests: applies,
   cancel while finding, store failure then retry, find failure, keys kept in, brush then undo.
3. **Editor.** `removeBackground(id)` in `app.ts`, button in `properties.ts` (not for an SVG, not where the host can't store).
   Tests: an asset, a host's image, one undo step.
4. **Promoreel.** Words in `ja.ts`; build; try it on the running app.
