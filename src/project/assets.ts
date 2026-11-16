// The asset rules (§6.4): a project's assets are images or WOFF2 fonts whose bytes match their name.
// Checked where assets enter: Open (parseProject) and image import.
import type { Project } from './project';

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

const XHTML_NS = 'http://www.w3.org/1999/xhtml', XMLNS_NS = 'http://www.w3.org/2000/xmlns/';
// Drawing and structure only: no script, no animation (it can rewrite href), no foreignObject.
const SVG_ELEMENTS = new Set('svg g defs symbol use title desc metadata path rect circle ellipse line polyline polygon text tspan textPath linearGradient radialGradient stop pattern clipPath mask marker image filter switch view style'.split(' '));
const SAFE_HREF = /^(#|data:image\/(png|jpeg|webp|gif);base64,)/i;
/**
 * CSS that can load something: @import, a url() that is not a `#fragment`, image-set() (it takes a bare string),
 * or a backslash (CSS reads `u\72l(` as `url(`).
 */
const cssLoads = (s: string): boolean =>
  /@import|\\|image-set\(/i.test(s) || [...s.matchAll(/url\(\s*['"]?\s*([^)]?)/gi)].some(m => m[1] !== '#');

/**
 * `text` without scripts, event handlers and external references. `removed` names each kind once, in order of
 * first appearance. When nothing is removed `svg` is `text` itself, so the bytes and the asset name stay stable.
 */
export function cleanSvg(text: string): { svg: string; removed: string[] } {
  const doc = parseSvg(text);
  const removed: string[] = [];
  if (!doc) return { svg: text, removed };
  const note = (what: string): void => { if (!removed.includes(what)) removed.push(what); };
  const walk = (parent: Node): void => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 7) { note(`<?${node.nodeName}?>`); node.remove(); continue; } // processing instruction
      if (node.nodeType !== 1) continue;
      const el = node as Element, name = el.localName, svg = el.namespaceURI === SVG_NS;
      const unwrap = svg && name === 'a';
      const drop = el.namespaceURI === XHTML_NS || (svg && !unwrap && !SVG_ELEMENTS.has(name) && !/^fe[A-Z]/.test(name))
        || (svg && name === 'style' && cssLoads(el.textContent ?? ''));
      if (drop || unwrap) note(`<${name}>`);
      if (drop) { el.remove(); continue; }
      for (const a of unwrap ? [] : [...el.attributes]) {
        if (a.namespaceURI === XMLNS_NS) continue;
        const what = /^on/i.test(a.localName) ? a.name
          : (a.localName === 'href' ? !SAFE_HREF.test(a.value.trim()) : cssLoads(a.value)) ? `${a.name}="${a.value}"` : undefined;
        if (what) { note(what); el.removeAttributeNode(a); }
      }
      walk(el);
      if (unwrap) el.replaceWith(...el.childNodes);
    }
  };
  // What the cleaner parsed must be what every reader parses. A DOCTYPE's internal subset can give elements
  // attribute defaults (an onload, an xmlns) that some parsers apply and others don't, and a declared encoding
  // other than UTF-8 makes a browser opening the file decode other characters than the ones checked here.
  // Serializing drops both: the XML declaration is not written back, and entities are already text.
  const encoding = /^﻿?\s*<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']*)["']/i.exec(text)?.[1];
  if (encoding !== undefined && !/^utf-?8$/i.test(encoding)) note(`encoding="${encoding}"`);
  if (doc.doctype) { note('<!DOCTYPE>'); doc.doctype.remove(); }
  walk(doc);
  return { svg: removed.length ? new XMLSerializer().serializeToString(doc) : text, removed };
}

/** `p` with its SVG assets cleaned, under the same keys. A project with nothing removed comes back as the same object. */
export function cleanProject(p: Project): { project: Project; cleaned: { asset: string; removed: string[] }[] } {
  const cleaned: { asset: string; removed: string[] }[] = [];
  const assets = { ...p.assets };
  for (const [asset, bytes] of Object.entries(p.assets)) {
    if (!/\.svg$/i.test(asset)) continue;
    const { svg, removed } = cleanSvg(new TextDecoder().decode(bytes));
    if (!removed.length) continue;
    assets[asset] = new TextEncoder().encode(svg);
    cleaned.push({ asset, removed });
  }
  return { project: cleaned.length ? { ...p, assets } : p, cleaned };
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
