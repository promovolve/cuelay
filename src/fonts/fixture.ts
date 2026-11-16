// Test helper: reads the curated font files from disk and inspects font bytes with harfbuzzjs's main API.
import { readFileSync } from 'node:fs';
import * as hb from 'harfbuzzjs';

export const read = (url: URL): Uint8Array => new Uint8Array(readFileSync(url));
export const subsetWasm = (): Uint8Array => new Uint8Array(readFileSync('node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'));

const face = (font: Uint8Array) => new hb.Face(new hb.Blob(font));
/** The code points the font has a glyph for. */
export const unicodes = (font: Uint8Array): Set<number> => new Set(face(font).collectUnicodes());
/** The font's wght axis as [min, max]. */
export const wght = (font: Uint8Array): [number, number] => {
  const { min, max } = face(font).getAxisInfos().wght;
  return [min, max];
};
