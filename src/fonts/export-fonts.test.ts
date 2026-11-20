import type { Content, Creative, Layer, TextStyle } from '../creative/creative';
import { fixture } from '../creative/fixture';
import { plainSnapshot } from '../vast/fixtures';
import type { Tag } from '../vast/tag';
import { CURATED, fontFile, licenceFile, type CuratedFont } from './catalogue';
import { fontText, prepareFonts, usedFonts } from './export-fonts';
import { read, subsetWasm, unicodes } from './fixture';
import { createSubset, FontError } from './subset';

const byId = (id: string): CuratedFont => CURATED.find(f => f.id === id)!;
const inter = byId('inter'), oswald = byId('oswald'), noto = byId('noto-sans-jp');
const SYSTEM = 'system-ui, sans-serif';
const style = (family: string): TextStyle => ({ family, size: 24, weight: 400, color: '#fff', align: 'left', lineHeight: 1.2 });
const layer = (id: string, content: Content): Layer => ({ ...fixture().layers[0], id, content });
const text = (id: string, family: string, s = 'Hello'): Layer => layer(id, { kind: 'text', text: s, style: style(family) });
const marquee = (id: string, family: string, s = 'News'): Layer => layer(id, { kind: 'marquee', text: s, style: style(family) });
const creative = (...layers: Layer[]): Creative => fixture({ layers });
const tag = (variables?: Record<string, string>): Tag => ({ id: 'a', name: 'A', snapshot: plainSnapshot(), extraImpressions: [], variables });

describe('usedFonts', () => {
  test('system stacks use no curated font', () => {
    expect(usedFonts(creative(text('a', SYSTEM), marquee('b', 'Inter')))).toEqual([]);
  });

  test('each curated font once, in catalogue order', () => {
    expect(usedFonts(creative(marquee('m', oswald.stack), text('a', inter.stack), text('b', inter.stack)))).toEqual([inter, oswald]);
  });

  test("a card's text style counts; an image or box never does", () => {
    const card = layer('c', { kind: 'card', question: 'Q?', choices: ['A', 'B'], text: style(noto.stack), choice: { fill: '#eee', color: '#000', radius: 4 } });
    const image = layer('i', { kind: 'image', src: inter.stack, fit: 'contain' });
    expect(usedFonts(creative(layer('b', { kind: 'box' }), image))).toEqual([]);
    expect(usedFonts(creative(card, image))).toEqual([noto]);
  });
});

test('fontText is what the font styles, every tag value, and printable ASCII', () => {
  const c = creative(
    text('t', inter.stack, '今だけ {price}'),
    layer('c', { kind: 'card', question: 'Q?', choices: ['はい', 'いいえ'], skip: 'Skip→', thanks: '感謝', text: style(inter.stack), choice: { fill: '#eee', color: '#000', radius: 4 } }),
    marquee('m', SYSTEM, 'ü'),
    marquee('n', inter.stack, '流れる'),
  );
  const s = fontText(c, inter, [tag({ price: '¥980', store: '渋谷' }), tag({ price: '€9' }), tag()]);
  for (const ch of '今だけ¥渋谷はいえ→流€感謝') expect(s, ch).toContain(ch);
  for (let cp = 0x20; cp <= 0x7e; cp++) expect(s).toContain(String.fromCharCode(cp));
  expect(s).not.toContain('ü');
  expect(fontText(c, oswald, [])).not.toContain('今');
});

test("the ad's own variable values are in the subset text", () => {
  const c = creative(text('t', inter.stack, '{shop}'));
  expect(fontText(c, inter, [], { shop: '渋谷' })).toContain('渋谷');
  expect(fontText(c, inter, [])).not.toContain('渋');
});

describe('prepareFonts', () => {
  const c = creative(text('a', inter.stack, 'Hi {store}'), marquee('m', oswald.stack, 'News'), text('s', SYSTEM, 'ü'));
  const tags = [tag({ store: '渋谷' })];
  const load = async (url: URL) => new TextEncoder().encode(url.href.endsWith('.ttf') ? `font ${url.href}` : `SIL OPEN FONT LICENSE ${url.href}`);

  test('one subset per used font, with its licence', async () => {
    const calls: [number, string][] = [];
    const fonts = await prepareFonts(c, tags, { load, subset: (font, s) => { calls.push([font.length, s]); return new Uint8Array([calls.length]); } });
    expect(calls).toEqual([
      [`font ${fontFile(inter).href}`.length, fontText(c, inter, tags)],
      [`font ${fontFile(oswald).href}`.length, fontText(c, oswald, tags)],
    ]);
    expect(fonts).toEqual([
      { id: 'inter', family: 'Inter', weights: [100, 900], bytes: new Uint8Array([1]), licence: `SIL OPEN FONT LICENSE ${licenceFile(inter).href}` },
      { id: 'oswald', family: 'Oswald', weights: [200, 700], bytes: new Uint8Array([2]), licence: `SIL OPEN FONT LICENSE ${licenceFile(oswald).href}` },
    ]);
  });

  test("prepareFonts passes the ad's variables to the subset", async () => {
    let text = '';
    await prepareFonts(c, [], { load, subset: (_, s) => { text += s; return new Uint8Array(); } }, { shop: '渋谷' });
    expect(text).toContain('渋谷');
  });

  test('no curated font loads nothing', async () => {
    const never = () => { throw new Error('called'); };
    expect(await prepareFonts(creative(text('s', SYSTEM)), tags, { load: never, subset: never })).toEqual([]);
  });

  test('a failed load names the font', async () => {
    const p = prepareFonts(c, tags, { load: () => Promise.reject(new Error('HTTP 404')), subset: () => new Uint8Array() });
    await expect(p).rejects.toThrow(FontError);
    await expect(p).rejects.toThrow(/^font Inter: HTTP 404$/);
  });

  test('a failed subset names the font', async () => {
    const p = prepareFonts(c, tags, { load, subset: () => { throw new FontError('not a font HarfBuzz can subset'); } });
    await expect(p).rejects.toThrow(/^font Inter: not a font HarfBuzz can subset$/);
  });

  test('a licence that is not the OFL (a host answering 200 with its index page) fails the export', async () => {
    const page = async (url: URL) => new TextEncoder().encode(url.href.endsWith('.ttf') ? 'font' : '<!doctype html><title>Cuelay</title>');
    const p = prepareFonts(c, tags, { load: page, subset: () => new Uint8Array([1]) });
    await expect(p).rejects.toThrow(FontError);
    await expect(p).rejects.toThrow(/^font Inter: its licence file is not the SIL Open Font License$/);
  });
});

test("a tag's variable value is in the real subset", async () => {
  const subset = await createSubset(subsetWasm() as BufferSource);
  const c = creative(text('t', noto.stack, '今だけ {store}'));
  const [font] = await prepareFonts(c, [tag({ store: '渋谷' })], { load: async url => read(url), subset });
  const has = unicodes(font.bytes);
  for (const ch of '今だけ渋谷A9') expect(has.has(ch.codePointAt(0)!), ch).toBe(true);
  expect(has.has('語'.codePointAt(0)!)).toBe(false);
  expect(font.bytes.length).toBeLessThan(200_000);
  expect(font.licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
});
