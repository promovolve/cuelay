// Which curated fonts a creative uses, and their subsets for the export (§9). Editor only.
import type { Creative } from '../creative/creative';
import type { Tag } from '../vast/tag';
import { CURATED, fontFile, licenceFile, type CuratedFont } from './catalogue';
import { FontError, type Subset } from './subset';

/** One subset font for the bundle: `bytes` is the TTF, `licence` its OFL text. */
export type ExportFont = { id: string; family: string; weights: readonly [number, number]; bytes: Uint8Array; licence: string };

const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('');

/** Per text-bearing layer: the family that styles it and the strings a viewer reads. */
function styled(c: Creative): [family: string, strings: string[]][] {
  return c.layers.flatMap((l): [string, string[]][] => {
    const k = l.content;
    switch (k.kind) {
      case 'text':
      case 'marquee':
        return [[k.style.family, [k.text]]];
      case 'card':
        return [[k.text.family, [k.question, ...k.choices, k.skip ?? '', k.thanks ?? '']]];
      default:
        return [];
    }
  });
}

/** The curated fonts the creative's text styles name, in catalogue order. */
export function usedFonts(c: Creative): CuratedFont[] {
  const families = new Set(styled(c).map(([family]) => family));
  return CURATED.filter(f => families.has(f.stack));
}

/**
 * Every character the font may have to show: its layers' strings, the ad's and every tag's variable values (overlay.html is
 * shared by all tags, and a value can land in any layer), and printable ASCII for later edits.
 */
export function fontText(c: Creative, f: CuratedFont, tags: Tag[], adVariables: Record<string, string> = {}): string {
  return [
    ...styled(c).flatMap(([family, strings]) => (family === f.stack ? strings : [])),
    ...Object.values(adVariables),
    ...tags.flatMap(t => Object.values(t.variables ?? {})),
    ASCII,
  ].join('');
}

/** Loads and subsets each used font. Throws FontError naming the font that failed. */
export async function prepareFonts(c: Creative, tags: Tag[], deps: { load: (url: URL) => Promise<Uint8Array>; subset: Subset }, adVariables?: Record<string, string>): Promise<ExportFont[]> {
  const out: ExportFont[] = [];
  for (const f of usedFonts(c)) {
    try {
      const [font, bytes] = await Promise.all([deps.load(fontFile(f)), deps.load(licenceFile(f))]);
      const licence = new TextDecoder().decode(bytes);
      // A static host may answer a missing file with its index page and HTTP 200: never ship that as the licence.
      if (!licence.includes('SIL OPEN FONT LICENSE')) throw new Error('its licence file is not the SIL Open Font License');
      out.push({ id: f.id, family: f.family, weights: f.weights, bytes: deps.subset(font, fontText(c, f, tags, adVariables)), licence });
    } catch (e) {
      throw new FontError(`font ${f.label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}
