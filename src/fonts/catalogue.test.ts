import { CURATED, curatedByStack, fontFile, licenceFile } from './catalogue';
import { read, unicodes, wght } from './fixture';

const fonts = CURATED.map(f => [f.id, f] as const);

test('the catalogue lists the curated fonts in order', () => {
  expect(CURATED.map(f => f.id)).toEqual(['inter', 'montserrat', 'oswald', 'jetbrains-mono', 'noto-sans-jp']);
});

test.each(fonts)('%s: the file matches its sha256', async (_id, f) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', read(fontFile(f)) as BufferSource));
  expect([...digest].map(b => b.toString(16).padStart(2, '0')).join('')).toBe(f.sha256);
});

test.each(fonts)("%s: the font's wght axis is its catalogue range", (_id, f) => {
  expect(wght(read(fontFile(f)))).toEqual([...f.weights]);
});

test.each(fonts)('%s: the font covers printable ASCII', (id, f) => {
  const has = unicodes(read(fontFile(f)));
  for (let c = 0x20; c <= 0x7e; c++) expect(has.has(c), `U+${c.toString(16)}`).toBe(true);
  if (id === 'noto-sans-jp') for (const ch of '渋谷¥') expect(has.has(ch.codePointAt(0)!), ch).toBe(true);
});

test.each(fonts)('%s: the font has its licence and no reserved name', (_id, f) => {
  const licence = new TextDecoder().decode(read(licenceFile(f)));
  expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
  const header = licence.slice(0, licence.indexOf('This Font Software is licensed'));
  const reserved = [...header.matchAll(/with Reserved Font Name\s+(?:"([^"]+)"|'([^']+)')/g)].map(m => m[1] ?? m[2]);
  for (const name of reserved) expect(f.family.toLowerCase()).not.toContain(name.toLowerCase());
});

test('the reserved-name rule reads both quote styles', () => {
  // Noto Sans JP's licence reserves 'Source'; the rule above must see it, or it checks nothing.
  const licence = new TextDecoder().decode(read(licenceFile(curatedByStack('"Noto Sans JP", "Hiragino Sans", sans-serif')!)));
  expect(licence).toMatch(/with Reserved Font Name\s+'Source'/);
});

test.each(fonts)('%s: the stack starts with the family and ends in a generic family', (_id, f) => {
  expect(f.stack.startsWith(JSON.stringify(f.family) + ', ')).toBe(true);
  expect(['sans-serif', 'serif', 'monospace']).toContain(f.stack.split(', ').at(-1));
  expect(f.label).toBe(f.family);
});

test('ids are unique and file-safe', () => {
  for (const f of CURATED) expect(f.id).toMatch(/^[a-z0-9-]+$/);
  expect(new Set(CURATED.map(f => f.id)).size).toBe(CURATED.length);
});

test('curatedByStack finds a font by its exact stack', () => {
  expect(curatedByStack('"Inter", system-ui, sans-serif')?.id).toBe('inter');
  expect(curatedByStack('Inter')).toBeUndefined();
  expect(curatedByStack('system-ui, sans-serif')).toBeUndefined();
});
