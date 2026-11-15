// The export as one file: a zip written in the browser, with no dependency.
// ponytail: store only (no compression): images are already compressed and the text is small.
// Use CompressionStream('deflate-raw') if sizes ever matter.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLE[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const LOCAL = 30, CENTRAL = 46, END = 22;
const TOO_LARGE = 'the export is too large for one zip';

/** A store-only zip of `files`, in the map's order. No zip64: it throws past 65,535 entries or 4 GiB. */
export function zip(files: Map<string, string | Uint8Array>, date = new Date()): Uint8Array {
  if (files.size > 0xffff) throw new Error(TOO_LARGE);
  const enc = new TextEncoder();
  const entries = [...files].map(([name, data]) => ({ name: enc.encode(name), data: typeof data === 'string' ? enc.encode(data) : data }));
  const total = entries.reduce((n, e) => n + LOCAL + CENTRAL + 2 * e.name.length + e.data.length, END);
  if (total > 0xffffffff) throw new Error(TOO_LARGE);

  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  let at = 0;
  const u16 = (n: number) => { v.setUint16(at, n, true); at += 2; };
  const u32 = (n: number) => { v.setUint32(at, n, true); at += 4; };
  const bytes = (b: Uint8Array) => { out.set(b, at); at += b.length; };
  /** The fields the local and the central header share. */
  const common = (e: { name: Uint8Array; data: Uint8Array }, crc: number) => {
    u16(20); // version needed: 2.0
    u16(0x0800); // the name is UTF-8
    u16(0); // stored
    u16(time); u16(day);
    u32(crc); u32(e.data.length); u32(e.data.length);
    u16(e.name.length); u16(0);
  };

  const placed = entries.map(e => {
    const offset = at, crc = crc32(e.data);
    u32(0x04034b50); common(e, crc); bytes(e.name); bytes(e.data);
    return { e, offset, crc };
  });
  const directory = at;
  for (const { e, offset, crc } of placed) {
    u32(0x02014b50); u16(20); common(e, crc);
    u16(0); u16(0); u16(0); u32(0); // comment, disk, internal and external attributes
    u32(offset); bytes(e.name);
  }
  const size = at - directory;
  u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length); u32(size); u32(directory); u16(0);
  return out;
}
