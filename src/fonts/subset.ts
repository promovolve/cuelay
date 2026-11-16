// Font subsetting with HarfBuzz's standalone subset wasm (harfbuzzjs/dist/harfbuzz-subset.wasm), through its C API.
// Editor only: runs on Export, never in the overlay runtime.

export class FontError extends Error {
  override name = 'FontError';
}

/** The font cut down to the glyphs `text` needs; characters the font lacks are skipped. Variable axes are kept. */
export type Subset = (font: Uint8Array, text: string) => Uint8Array;

type Hb = Record<string, (...args: number[]) => number> & { memory: WebAssembly.Memory };

export async function createSubset(wasm: BufferSource): Promise<Subset> {
  const { instance } = await WebAssembly.instantiate(wasm);
  const hb = instance.exports as unknown as Hb;
  hb._initialize();
  // A new view each time: growing the memory detaches the old buffer.
  const heap = () => new Uint8Array(hb.memory.buffer);

  return (font, text) => {
    let ptr = 0, blob = 0, face = 0, input = 0, sub = 0, out = 0;
    try {
      ptr = hb.malloc(font.length);
      if (!ptr) throw new FontError('out of memory');
      heap().set(font, ptr);
      blob = hb.hb_blob_create(ptr, font.length, 2 /* HB_MEMORY_MODE_WRITABLE */, 0, 0);
      face = hb.hb_face_create(blob, 0);
      input = hb.hb_subset_input_create_or_fail();
      if (!input) throw new FontError('out of memory');
      const set = hb.hb_subset_input_unicode_set(input);
      for (const ch of text) hb.hb_set_add(set, ch.codePointAt(0)!);
      sub = hb.hb_subset_or_fail(face, input);
      if (!sub) throw new FontError('not a font HarfBuzz can subset');
      out = hb.hb_face_reference_blob(sub);
      const length = hb.hb_blob_get_length(out);
      if (!length) throw new FontError('not a font HarfBuzz can subset');
      const data = hb.hb_blob_get_data(out, 0);
      return heap().slice(data, data + length);
    } finally {
      if (out) hb.hb_blob_destroy(out);
      if (sub) hb.hb_face_destroy(sub);
      if (input) hb.hb_subset_input_destroy(input);
      if (face) hb.hb_face_destroy(face);
      if (blob) hb.hb_blob_destroy(blob);
      if (ptr) hb.free(ptr);
    }
  };
}
