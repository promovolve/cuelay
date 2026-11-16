// @vitest-environment jsdom
import { assetProblem, cleanProject, cleanSvg } from './assets';
import { PNG_BYTES } from './fixture';
import { emptyProject, type Project } from './project';

const sig = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
const PNG = sig(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), JPEG = sig(0xff, 0xd8, 0xff), WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
test.each([['assets/a.png', PNG], ['assets/a.jpg', JPEG], ['assets/a.JPEG', JPEG], ['assets/a.webp', WEBP], ['assets/a.svg', SVG], ['assets/f.woff2', new TextEncoder().encode('wOF2xxxx')]])('%s is accepted', (k, b) => expect(assetProblem(k, b)).toBeUndefined());
test('a raster under another raster extension opens', () => { expect(assetProblem('assets/a.png', JPEG)).toBeUndefined(); expect(assetProblem('assets/a.webp', PNG)).toBeUndefined(); });
test.each([
  ['assets/x.html', new TextEncoder().encode('<script>'), 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/x', PNG, 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/a.png', new TextEncoder().encode('<html>'), 'is not a PNG, JPEG or WebP image'],
  ['assets/a.svg', new TextEncoder().encode('<html><body/></html>'), 'is not an SVG image'],
  ['assets/a.svg', new TextEncoder().encode('<svg'), 'is not an SVG image'],
  ['assets/f.woff2', PNG, 'is not a WOFF2 font'],
])('%s is refused', (k, b, msg) => expect(assetProblem(k, b)).toBe(msg));

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
test('a clean SVG comes back unchanged, byte for byte', () => { const s = `<svg ${NS}><rect width="1" height="1" fill="url(#g)"/></svg>`; expect(cleanSvg(s)).toEqual({ svg: s, removed: [] }); });
test.each([
  [`<svg ${NS}><script>alert(1)</script><rect/></svg>`, ['<script>']],
  [`<svg ${NS} onload="x()"><rect onclick="y()"/></svg>`, ['onload', 'onclick']],
  [`<svg ${NS}><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>`, ['<foreignObject>']],
  [`<svg ${NS}><set attributeName="href" to="javascript:x()"/><animate/></svg>`, ['<set>', '<animate>']],
  [`<svg ${NS}><image href="https://t.example/p.png"/><use xlink:href="other.svg#a"/></svg>`, ['href="https://t.example/p.png"', 'xlink:href="other.svg#a"']],
  [`<svg ${NS}><style>@import url(https://t.example/a.css); rect{fill:red}</style><rect style="fill:url(https://t.example/b)"/></svg>`, ['<style>', 'style="fill:url(https://t.example/b)"']],
  [`<?xml-stylesheet href="https://t.example/s.css"?><svg ${NS}/>`, ['<?xml-stylesheet?>']],
])('removes the unsafe parts of %s', (s, removed) => {
  const r = cleanSvg(s);
  expect(r.removed).toEqual(removed);
  expect(r.svg).not.toMatch(/script|onload|onclick|foreignObject|<set|<animate|t\.example|other\.svg/);
});
test('an exporter\'s SVG keeps its drawing', () => {
  const s = `<svg ${NS} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata><defs><linearGradient id="g"/></defs><a href="https://brand.example/"><path d="M0 0h1v1z" fill="url(#g)" inkscape:label="logo"/></a><image href="data:image/png;base64,iVBORw0KGgo="/></svg>`;
  const r = cleanSvg(s);
  expect(r.removed).toEqual(['<a>']);
  const doc = new DOMParser().parseFromString(r.svg, 'image/svg+xml');
  expect(doc.querySelector('path')!.getAttribute('fill')).toBe('url(#g)');
  expect(doc.querySelector('path')!.parentElement!.localName).toBe('svg'); // unwrapped, not dropped
  expect(doc.querySelector('image')!.getAttribute('href')).toMatch(/^data:image\/png/);
  expect(doc.querySelector('metadata')).not.toBeNull();
});
test('a style that hides its url() or loads without one is removed', () => {
  // CSS reads `u\72l(` as url( and image-set() takes a bare string; a paint attribute can point at another document.
  const r = cleanSvg(`<svg ${NS}><style>rect{fill:u\\72l(https://t.example/a)}</style><rect style="background:image-set('https://t.example/b' 1x)" fill="url(https://t.example/c.svg#p)"/><circle style="fill: url( '#g' )"/></svg>`);
  expect(r.removed).toEqual(['<style>', `style="background:image-set('https://t.example/b' 1x)"`, 'fill="url(https://t.example/c.svg#p)"']);
  expect(r.svg).not.toMatch(/t\.example/);
  expect(r.svg).toContain(`url( '#g' )`);
});
test('cleanProject cleans only SVG assets and names what it removed', () => {
  const svg = (s: string) => new TextEncoder().encode(`<svg ${NS}>${s}<rect/></svg>`);
  const p: Project = { ...emptyProject(), assets: { 'assets/a.png': PNG_BYTES, 'assets/b.svg': svg('<script>x</script>'), 'assets/c.svg': svg('') } };
  const r = cleanProject(p);
  expect(r.cleaned).toEqual([{ asset: 'assets/b.svg', removed: ['<script>'] }]);
  expect(Object.keys(r.project.assets)).toEqual(Object.keys(p.assets));
  expect(r.project.assets['assets/a.png']).toBe(PNG_BYTES);
  expect(r.project.assets['assets/c.svg']).toBe(p.assets['assets/c.svg']);
  expect(new TextDecoder().decode(r.project.assets['assets/b.svg'])).not.toContain('script');
  expect(p.assets['assets/b.svg']).toEqual(svg('<script>x</script>')); // the input is not changed
  const clean = { ...p, assets: { 'assets/c.svg': svg('') } };
  expect(cleanProject(clean).project).toBe(clean);
  expect(cleanProject(clean).cleaned).toEqual([]);
});

test('a DOCTYPE is removed, so no browser can read defaults from it that the cleaner did not see', () => {
  // Some XML parsers apply ATTLIST defaults (e.g. an onload) when the file is opened directly; the cleaner's parser may not.
  const s = `<!DOCTYPE svg [<!ATTLIST svg onload CDATA "alert(1)"><!ENTITY w "40">]><svg xmlns="http://www.w3.org/2000/svg"><rect width="&w;" height="1"/></svg>`;
  const r = cleanSvg(s);
  expect(r.removed).toEqual(['<!DOCTYPE>']);
  expect(r.svg).not.toMatch(/DOCTYPE|ATTLIST|onload/);
  expect(new DOMParser().parseFromString(r.svg, 'image/svg+xml').querySelector('rect')!.getAttribute('width')).toBe('40'); // entities kept as text
});

test('an encoding other than UTF-8 is dropped, so every reader decodes what the cleaner checked', () => {
  const s = `<?xml version="1.0" encoding="ISO-2022-JP"?><svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>`;
  const r = cleanSvg(s);
  expect(r.removed).toEqual(['encoding="ISO-2022-JP"']);
  expect(r.svg).not.toMatch(/ISO-2022-JP/);
  const ok = `<?xml version="1.0" encoding="utf-8"?><svg xmlns="http://www.w3.org/2000/svg"/>`;
  expect(cleanSvg(ok)).toEqual({ svg: ok, removed: [] });
});
