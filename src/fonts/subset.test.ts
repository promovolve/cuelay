import { CURATED, fontFile } from './catalogue';
import { read, subsetWasm, unicodes, wght } from './fixture';
import { createSubset, FontError, type Subset } from './subset';

const file = (id: string) => read(fontFile(CURATED.find(f => f.id === id)!));
const inter = file('inter'), noto = file('noto-sans-jp');
const cp = (ch: string) => ch.codePointAt(0)!;
const has = (font: Uint8Array, chars: string) => [...chars].map(ch => unicodes(font).has(cp(ch)));

let subset: Subset;
beforeAll(async () => { subset = await createSubset(subsetWasm() as BufferSource); });

test('keeps the characters asked for', () => {
  const out = subset(inter, 'Hello');
  expect(has(out, 'Helo')).toEqual([true, true, true, true]);
  expect(has(out, 'Z')).toEqual([false]);
  expect(out.length).toBeLessThan(inter.length / 10);
});

test('keeps the weight axis', () => {
  expect(wght(subset(inter, 'Hello'))).toEqual([100, 900]);
});

test('characters the font lacks are skipped', () => {
  expect(has(inter, '😀渋')).toEqual([false, false]);
  expect(has(subset(inter, 'A😀渋'), 'A😀渋')).toEqual([true, false, false]);
});

test('one instance subsets many fonts', () => {
  const a = subset(noto, '渋谷'), b = subset(inter, 'A'), c = subset(noto, '今だけ');
  expect(has(a, '渋谷今A')).toEqual([true, true, false, false]);
  expect(has(b, 'A渋')).toEqual([true, false]);
  expect(has(c, '今だけ渋')).toEqual([true, true, true, false]);
});

test('bytes that are not a font throw', () => {
  const bad = () => subset(new Uint8Array([1, 2, 3]), 'A');
  expect(bad).toThrow(FontError);
  expect(bad).toThrow('not a font HarfBuzz can subset');
  expect(has(subset(inter, 'A'), 'A')).toEqual([true]);
});

test('the input is not changed, and the same input gives the same bytes', () => {
  const before = inter.slice();
  const first = subset(inter, 'Hello');
  for (let i = 0; i < 20; i++) expect(subset(inter, 'Hello')).toEqual(first);
  expect(inter).toEqual(before);
}, 30_000); // 21 subsets of Inter: ~5.6 s on a GitHub runner
