// @vitest-environment jsdom
import { emptyProject, parseProject, ProjectError, serializeProject, type Project } from './project';
import { fromBase64, toBase64 } from './base64';
import { PNG_BYTES } from './fixture';
import { fixture } from '../creative/fixture';
import { snapshotFixture } from '../vast/fixtures';
import type { Tag } from '../vast/tag';

const tag = (): Tag => ({ id: 'site-a', name: 'Site A', snapshot: snapshotFixture(), extraImpressions: ['https://extra.example/imp'] });
const project = (): Project => ({
  version: 1, name: 'Spring', baseUrl: 'https://cdn.example/spring/',
  reference: { name: 'spring.mp4', width: 640, height: 360, duration: 30, url: 'https://cdn.example/spring.mp4' },
  creative: fixture({ layers: ['a', 'b', 'c'].map(id => ({ ...fixture().layers[0], id })) }),
  tags: [tag()], assets: { 'assets/a.png': PNG_BYTES }, groups: [],
});
/** The file as JSON, changed by `f`, back to text. */
const file = (f: (o: any) => void): string => { const o = JSON.parse(serializeProject(project())); f(o); return JSON.stringify(o); };

test("a tag's variables survive save and open", () => {
  const p = { ...project(), tags: [{ ...tag(), variables: { price: '¥980', store_location: '<b>Shibuya</b>' } }] };
  expect(parseProject(serializeProject(p))).toEqual(p);
  const bad = JSON.stringify({ ...JSON.parse(serializeProject(p)), tags: [{ ...JSON.parse(JSON.stringify(tag())), variables: { 'a b': 'x' } }] });
  expect(() => parseProject(bad)).toThrow('tags[0].variables: "a b" is not a variable name');
});

test('a band on a shrink of scale 0.9995 saves to a file that reopens', () => {
  const text = file(o => {
    o.creative.events = [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 3, scale: 0.9995, corner: 'top-left', fallback: 'skip' }];
    o.creative.layers[0] = { ...o.creative.layers[0], band: 'horizontal', timing: { event: 'shrink-1' } };
  });
  expect(() => parseProject(serializeProject(parseProject(text)))).not.toThrow();
});

test('a file without groups opens', () => {
  expect(parseProject(file(o => { delete o.groups; })).groups).toEqual([]);
});

test('groups survive save and open', () => {
  const p = { ...project(), groups: [{ id: 'group-1', name: 'Logo lockup', layers: ['a', 'b'] }] };
  expect(parseProject(serializeProject(p))).toEqual(p);
});

test('hidden and locked layers survive save and open; a file without them has none', () => {
  const p = { ...project(), hidden: ['b'], locked: ['a', 'c'] };
  expect(parseProject(serializeProject(p))).toEqual(p);
  const plain = parseProject(serializeProject(project()));
  expect('hidden' in plain || 'locked' in plain).toBe(false); // nothing added to a file that had none
  expect(() => parseProject(file(o => { o.hidden = 'b'; }))).toThrow(new ProjectError('hidden: must be an array'));
  expect(() => parseProject(file(o => { o.hidden = ['zz']; }))).toThrow(new ProjectError('hidden[0]: no layer "zz"'));
  expect(() => parseProject(file(o => { o.locked = ['a', 'a']; }))).toThrow(new ProjectError('locked[1]: duplicate "a"'));
  expect(() => parseProject(file(o => { o.locked = [1]; }))).toThrow(new ProjectError('locked[0]: must be a string'));
});

test('a layer listed twice in one group is refused', () => {
  expect(() => parseProject(file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a', 'a'] }]; })))
    .toThrow(new ProjectError('groups[0].layers[1]: duplicate "a"'));
});

test('round trip', () => {
  const back = parseProject(serializeProject(project()));
  expect(back).toEqual(project());
  expect(back.assets['assets/a.png']).toBeInstanceOf(Uint8Array);
});

test('emptyProject parses', () => {
  const p = emptyProject();
  expect(p).toMatchObject({ name: 'Untitled', reference: null, tags: [], assets: {}, creative: { frame: { width: 640, height: 360 }, duration: 30, layers: [], events: [] } });
  expect(parseProject(serializeProject(p))).toEqual(p);
});

test('base64 round trips every byte and rejects junk', () => {
  const all = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
  expect(fromBase64(toBase64(all))).toEqual(all);
  expect(toBase64(new Uint8Array([0, 255, 7]))).toBe('AP8H');
  for (const bad of ['!!', 'AP8', 'A===', 'AP8H\n']) expect(() => fromBase64(bad), bad).toThrow();
});

describe('rejects', () => {
  const two = '<Verification vendor="a"/><Verification vendor="b"/>';
  const cases: [string, string, RegExp][] = [
    ['not JSON', '{', /JSON/],
    ['not an object', '[]', /^project: must be an object/],
    ['version 2', file(o => { o.version = 2; }), /^version/],
    ['an invalid creative', file(o => { o.creative.layers = [{}]; }), /^creative\.layers\[0\]/],
    ['a creative that is not an object', file(o => { o.creative = 3; }), /^creative: /],
    ['a verification that is not a Verification', file(o => { o.tags[0].snapshot.m.verifications = ['<script>x</script>']; }), /^tags\[0\]\.snapshot\.m\.verifications\[0\]/],
    ['two root elements', file(o => { o.tags[0].snapshot.m.verifications = [two]; }), /^tags\[0\]\.snapshot\.m\.verifications\[0\]/],
    ['a duplicate tag id', file(o => { o.tags.push(o.tags[0]); }), /^tags\[1\]\.id: duplicate/],
    ['an asset key outside assets/', file(o => { o.assets = { 'x.png': 'AA==' }; }), /^assets\["x\.png"\]/],
    ['an asset key that climbs out', file(o => { o.assets = { 'assets/../x.png': 'AA==' }; }), /^assets/],
    ['an asset that is not base64', file(o => { o.assets['assets/a.png'] = '!!'; }), /^assets\["assets\/a\.png"\]/],
    ['an asset that is not a string', file(o => { o.assets['assets/a.png'] = [1]; }), /^assets\["assets\/a\.png"\]/],
    ['a javascript: reference url', file(o => { o.reference.url = 'javascript:x'; }), /^reference\.url/],
    ['a reference without a size', file(o => { delete o.reference.width; }), /^reference\.width/],
    ['a javascript: base url', file(o => { o.baseUrl = 'javascript:x'; }), /^baseUrl/],
    ['a name that is not a string', file(o => { o.name = 1; }), /^name/],
    ['groups that are not an array', file(o => { o.groups = {}; }), /^groups: must be an array/],
    ['a group without a name', file(o => { o.groups = [{ id: 'g', name: '', layers: ['a'] }]; }), /^groups\[0\]\.name: must not be empty/],
    ['a group of a missing layer', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['zz'] }]; }), /^groups\[0\]\.layers\[0\]: no layer "zz"/],
    ['an empty group', file(o => { o.groups = [{ id: 'g', name: 'G', layers: [] }]; }), /^groups\[0\]\.layers: must not be empty/],
    ['a layer in two groups', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a'] }, { id: 'h', name: 'H', layers: ['a'] }]; }), /^groups\[1\]\.layers\[0\]: "a" is already in group "g"/],
    ['a duplicate group id', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a'] }, { id: 'g', name: 'H', layers: ['b'] }]; }), /^groups\[1\]\.id: duplicate "g"/],
    ['members that are not next to each other', file(o => { o.groups = [{ id: 'g', name: 'G', layers: ['a', 'c'] }]; }), /^groups\[0\]\.layers: must be next to each other in the layer order/],
  ];
  test.each(cases)('%s', (_, text, pattern) => {
    let thrown: unknown;
    try { parseProject(text); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(ProjectError);
    expect((thrown as Error).message).toMatch(pattern);
  });
});

test('an asset that is not what its name says is refused', () => {
  expect(() => parseProject(file(o => { o.assets = { 'assets/a.png': btoa('<html>') }; })))
    .toThrow(new ProjectError('assets["assets/a.png"]: is not a PNG, JPEG or WebP image'));
});

test('an empty base url and no reference are allowed', () => {
  const p = parseProject(file(o => { o.baseUrl = ''; o.reference = null; }));
  expect(p.baseUrl).toBe('');
  expect(p.reference).toBeNull();
});

test('a local reference has no url', () => {
  expect(parseProject(file(o => { delete o.reference.url; })).reference).toEqual({ name: 'spring.mp4', width: 640, height: 360, duration: 30 });
});

describe('the ad settings', () => {
  test('old project round-trips without new keys', () => {
    const back = JSON.parse(serializeProject(parseProject(serializeProject(emptyProject()))));
    for (const k of ['clickThrough', 'variables', 'answers', 'qr', 'click']) expect(k in back).toBe(false);
  });
  test('parse and round-trip', () => {
    const p = { ...emptyProject(), clickThrough: 'https://brand.example/', variables: { price: '¥980' }, answers: 'https://a.example/?c={card}&x={choice}', qr: 'https://shop.example/scan', click: 'https://shop.example/tap' };
    expect(parseProject(serializeProject(p))).toEqual(p);
  });
  test('an empty variables object is dropped on parse', () => {
    const back = parseProject(JSON.stringify({ ...JSON.parse(serializeProject(emptyProject())), variables: {} }));
    expect('variables' in back).toBe(false);
  });
  test('bad ones are refused by name', () => {
    const bad = (extra: object) => () => parseProject(JSON.stringify({ ...JSON.parse(serializeProject(emptyProject())), ...extra }));
    expect(bad({ clickThrough: 'javascript:x' })).toThrow(/^clickThrough: /);
    expect(bad({ answers: 'https://a.example/' })).toThrow(/^answers: .*\{choice\}/);
    expect(bad({ variables: { 'no-dash': 'x' } })).toThrow(/^variables/);
    expect(bad({ qr: 'ftp://x.example/' })).toThrow(/^qr: /);
    expect(bad({ click: 'ftp://x.example/' })).toThrow(/^click: /);
  });
});

test('slides survive save and open; bad ones are refused with their path', () => {
  const slides = { frame: { width: 1080, height: 1920 }, items: [{ src: 'https://x.example/a.png', seconds: 8 }], rendered: 'k' };
  expect(parseProject(serializeProject({ ...project(), slides })).slides).toEqual(slides);
  const bad = (f: (s: any) => void) => () => parseProject(file(o => { o.slides = JSON.parse(JSON.stringify(slides)); f(o.slides); }));
  for (const n of [0, 31, 2.5]) expect(bad(s => { s.items[0].seconds = n; })).toThrow('slides.items[0].seconds');
  expect(bad(s => { s.items = Array.from({ length: 51 }, () => s.items[0]); })).toThrow('slides.items');
  expect(bad(s => { s.items[0].src = 'file:///a.png'; })).toThrow('slides.items[0].src');
  expect(bad(s => { s.frame = { width: 640, height: 360 }; })).toThrow('slides.frame');
  const blank = { ...slides, items: [{ color: '#ffffff', seconds: 8 }, { src: 'https://x.example/a.png', color: '#123abc', seconds: 3 }] };
  expect(parseProject(serializeProject({ ...project(), slides: blank })).slides).toEqual(blank);
  expect(bad(s => { s.items[0].color = 'red'; })).toThrow('slides.items[0].color');
  expect(bad(s => { s.items[0].color = '#fff'; })).toThrow('slides.items[0].color');
});

test("a hand-edited card is made whole on open: what is in a box takes its timing and comes right after it", () => {
  const text = file(o => {
    const [a, b, c] = o.creative.layers;
    o.creative.layers = [{ ...c, inBox: 'a', timing: { in: 3, out: 4 }, enter: 'pop', transition: 2 }, { ...a, content: { kind: 'box' }, timing: { in: 1, out: 5 }, enter: 'none' }, b];
  });
  const p = parseProject(text), c = p.creative.layers.find(l => l.id === 'c')!;
  expect(p.creative.layers.map(l => l.id)).toEqual(['a', 'c', 'b']);
  expect([c.timing, c.enter, 'transition' in c]).toEqual([{ in: 1, out: 5 }, 'none', false]);
  expect(parseProject(serializeProject(p))).toEqual(p);
});
