// The asset rules (§6.4): a project's assets are images or WOFF2 fonts whose bytes match their name.
// Checked where assets enter: Open (parseProject) and image import.

export const SVG_NS = 'http://www.w3.org/2000/svg';

const starts = (b: Uint8Array, sig: number[], at = 0): boolean => sig.every((v, i) => b[at + i] === v);
const ascii = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const RIFF = ascii('RIFF'), WEBP = ascii('WEBP'), WOF2 = ascii('wOF2');

const isRaster = (b: Uint8Array): boolean =>
  starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) || starts(b, [0xff, 0xd8, 0xff]) || (starts(b, RIFF) && starts(b, WEBP, 8));

/** The parsed SVG, or null when the text is not well-formed XML with an `<svg>` root. */
export function parseSvg(text: string): XMLDocument | null {
  let doc: XMLDocument;
  try { doc = new DOMParser().parseFromString(text, 'image/svg+xml'); } catch { return null; }
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || !root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS) return null;
  return doc;
}

/** Why `bytes` can't be the asset `key`; undefined when they can. */
export function assetProblem(key: string, bytes: Uint8Array): string | undefined {
  const ext = /\.([a-z0-9]+)$/i.exec(key)?.[1].toLowerCase();
  switch (ext) {
    case 'png': case 'jpg': case 'jpeg': case 'webp':
      // Any raster under any raster extension: import names a file by its reported type, not its bytes.
      return isRaster(bytes) ? undefined : 'is not a PNG, JPEG or WebP image';
    case 'svg':
      return parseSvg(new TextDecoder().decode(bytes)) ? undefined : 'is not an SVG image';
    case 'woff2':
      return starts(bytes, WOF2) ? undefined : 'is not a WOFF2 font';
    default:
      return 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file';
  }
}
