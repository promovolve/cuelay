// @vitest-environment jsdom
import { baseUrlProblem, exportBundle, ExportError, type ExportInput } from './export';
import { snapshotFixture } from '../vast/fixtures';
import { fixture } from '../creative/fixture';
import type { Tag } from '../vast/tag';

const BASE = 'https://cdn.example/c/';
const LOGO = new Uint8Array([137, 80, 78, 71]);
const tag = (id: string, over: Partial<Tag> = {}): Tag => ({ id, name: `Site ${id}`, snapshot: snapshotFixture(), extraImpressions: [], ...over });
function input(over: Partial<ExportInput> = {}): ExportInput {
  const creative = fixture();
  creative.layers.push({ ...creative.layers[0], id: 'img', content: { kind: 'image', src: 'assets/logo.png', fit: 'contain' } });
  creative.fonts = [{ family: 'Brand', src: 'https://fonts.example/brand.woff2' }];
  return { baseUrl: BASE, creative, tags: [tag('a'), tag('b')], assets: new Map([['assets/logo.png', LOGO], ['assets/unused.png', LOGO]]), ...over };
}
const simid = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('InteractiveCreativeFile')[0].textContent;

test('writes the bundle', () => {
  const b = exportBundle(input());
  expect([...b.keys()].sort()).toEqual(['README.txt', 'assets/logo.png', 'overlay.html', 'vast/a.xml', 'vast/b.xml']);
  expect(b.get('assets/logo.png')).toBe(LOGO);
  expect(simid(b.get('vast/a.xml') as string)).toBe('https://cdn.example/c/overlay.html');
  expect(b.get('overlay.html')).toMatch(/id="cuelay-creative"/);
  const readme = b.get('README.txt') as string;
  expect(readme).toContain('Site a: https://cdn.example/c/vast/a.xml');
  expect(readme).toContain('Site b: https://cdn.example/c/vast/b.xml');
  expect(readme).toContain('allow CORS from both https://imasdk.googleapis.com and http://imasdk.googleapis.com with credentials');
});

describe('rejects', () => {
  const bad = (over: Partial<ExportInput>, msg: RegExp) => {
    expect(() => exportBundle(input(over), 'js')).toThrow(ExportError);
    expect(() => exportBundle(input(over), 'js')).toThrow(msg);
  };
  test('no tags', () => bad({ tags: [] }, /tag/));
  test('duplicate id', () => bad({ tags: [tag('a'), tag('a')] }, /tags\[1\]\.id/));
  test('bad id', () => bad({ tags: [tag('A b')] }, /tags\[0\]\.id/));
  test('no trailing slash', () => bad({ baseUrl: 'https://cdn.example/c' }, /baseUrl/));
  test('plain http', () => bad({ baseUrl: 'http://cdn.example/' }, /baseUrl/));
  test('query in base', () => bad({ baseUrl: 'https://cdn.example/c/?x=1' }, /baseUrl/));
  test('missing asset', () => bad({ assets: new Map() }, /assets\/logo\.png/));
  test('javascript click-through', () => bad({ tags: [tag('a', { clickThrough: 'javascript:alert(1)' })] }, /tags\[0\]\.clickThrough/));
  test('bad extra impression', () => bad({ tags: [tag('a', { extraImpressions: ['//x'] })] }, /tags\[0\]\.extraImpressions\[0\]/));
  test('invalid creative', () => bad({ creative: { ...fixture(), version: 2 } as never }, /version/));
  test('relative src outside assets/', () => {
    const i = input();
    i.creative.fonts = [{ family: 'X', src: '../x.woff2' }];
    expect(() => exportBundle(i, 'js')).toThrow(/fonts\[0\]\.src/);
  });
});

test('baseUrlProblem says why, without the field name', () => {
  expect(baseUrlProblem('https://cdn.example/c/')).toBeUndefined();
  expect(baseUrlProblem('http://127.0.0.1:5173/export/')).toBeUndefined();
  expect(baseUrlProblem('nope')).toBe('not a URL');
  expect(baseUrlProblem('http://cdn.example/c/')).toBe('must be https (http only for localhost)');
  expect(baseUrlProblem('https://cdn.example/c')).toBe('must end with "/" and have no query or hash');
  expect(() => exportBundle(input({ baseUrl: 'nope' }), 'js')).toThrow('baseUrl: not a URL');
});

test('http localhost is allowed', () => {
  expect(() => exportBundle(input({ baseUrl: 'http://127.0.0.1:5173/export/' }), 'js')).not.toThrow();
  expect(() => exportBundle(input({ baseUrl: 'http://localhost:5173/' }), 'js')).not.toThrow();
});
