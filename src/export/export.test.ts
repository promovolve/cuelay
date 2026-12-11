// @vitest-environment jsdom
import { baseUrlProblem, exportBundle, ExportError, type ExportInput } from './export';
import { snapshotFixture } from '../vast/fixtures';
import { fixture } from '../creative/fixture';
import type { Tag } from '../vast/tag';
import type { ExportFont } from '../fonts/export-fonts';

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
  test('no video and no tags', () => bad({ tags: [] }, /^video: pick the ad's video, or add a tag$|video: pick the ad's video, or add a tag/));
  test('duplicate id', () => bad({ tags: [tag('a'), tag('a')] }, /tags\[1\]\.id/));
  test('bad id', () => bad({ tags: [tag('A b')] }, /tags\[0\]\.id/));
  test('no trailing slash', () => bad({ baseUrl: 'https://cdn.example/c' }, /baseUrl/));
  test('plain http', () => bad({ baseUrl: 'http://cdn.example/' }, /baseUrl/));
  test('query in base', () => bad({ baseUrl: 'https://cdn.example/c/?x=1' }, /baseUrl/));
  test('missing asset', () => bad({ assets: new Map() }, /assets\/logo\.png/));
  test('javascript click-through', () => bad({ tags: [tag('a', { clickThrough: 'javascript:alert(1)' })] }, /tags\[0\]\.clickThrough/));
  test('answer link without {choice}', () => bad({ tags: [tag('a', { answers: 'https://x/a' })] }, /tags\[0\]\.answers: must contain \{choice\}/));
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
  expect(baseUrlProblem('http://[::1]:5173/export/')).toBeUndefined();
  expect(baseUrlProblem('nope')).toBe('not a URL');
  expect(baseUrlProblem('http://cdn.example/c/')).toBe('must be https (http only for localhost)');
  expect(baseUrlProblem('https://cdn.example/c')).toBe('must end with "/" and have no query or hash');
  expect(() => exportBundle(input({ baseUrl: 'nope' }), 'js')).toThrow('baseUrl: not a URL');
});

describe('QR layers', () => {
  const NAYUKI = 'Project Nayuki';
  const withQr = (click?: { url?: string }) => {
    const i = input({ tags: [tag('a', { name: 'Spring – Osaka' })] });
    i.tags[0].snapshot.linear.clickThrough = undefined;
    i.creative.layers.push({ ...i.creative.layers[0], id: 'qr', name: 'Offer code', content: { kind: 'qr', color: '#000000', background: '#ffffff' }, ...(click ? { click } : {}) });
    return i;
  };
  const html = (i: ExportInput) => exportBundle(i, 'RUNTIME', '/*Project Nayuki*/').get('overlay.html') as string;

  test('no QR layer: no encoder', () => {
    expect(html(input())).not.toContain(NAYUKI);
  });
  test('a QR layer brings the encoder, before the runtime', () => {
    const h = html(withQr({ url: 'https://x.example/' }));
    expect(h).toContain(NAYUKI);
    expect(h.indexOf(NAYUKI)).toBeLessThan(h.indexOf('RUNTIME'));
  });
  test('no URL anywhere is refused', () => {
    expect(() => exportBundle(withQr(), 'js')).toThrow(new ExportError('tags[0] "Spring – Osaka": QR "Offer code" has no URL: give the layer a click URL or the tag a click-through'));
    expect(() => exportBundle(withQr({}), 'js')).toThrow(/has no URL/);
  });
  test('the README tells ad ops what a code shows, only when there is one', () => {
    const LINE = "QR codes: a code shows \"qr\" in the tag's AdParameters when there is one (edit it to send every code elsewhere), else the layer's own click URL, else the click-through the player passes the ad (the VAST ClickThrough); with none of these, no code shows.";
    const readme = (i: ExportInput) => exportBundle(i, 'js', 'qr').get('README.txt') as string;
    expect(readme(withQr({ url: 'https://x.example/' })).split('\n')).toContain(LINE);
    expect(readme(input())).not.toContain('QR');
  });
  test('the tag click-through is enough', () => {
    const i = withQr();
    i.tags[0].clickThrough = 'https://t.example/';
    expect(() => exportBundle(i, 'js')).not.toThrow();
  });
  test("the tag's or the ad's QR URL is enough; the tag's is checked first", () => {
    const i = withQr();
    i.tags[0].qr = 'https://t.example/scan';
    expect(() => exportBundle(i, 'js')).not.toThrow();
    const j = withQr();
    j.ad = { qr: 'https://ad.example/scan' };
    expect(() => exportBundle(j, 'js')).not.toThrow();
    i.tags[0].qr = `https://x.example/${'a'.repeat(2400)}`;
    expect(() => exportBundle(i, 'js')).toThrow(new ExportError('tags[0] "Spring – Osaka": QR "Offer code" URL is too long for a QR code'));
  });
  test('a QR URL the ad can\'t load is refused', () => {
    const i = withQr({ url: 'https://x.example/' });
    i.ad = { qr: 'http://x.example/' };
    expect(() => exportBundle(i, 'js')).toThrow(new ExportError('qr: must be https (http only for localhost)'));
  });
  test("a click URL the ad can't load is refused", () => {
    const i = withQr({ url: 'https://x.example/' });
    i.ad = { click: 'http://x.example/' };
    expect(() => exportBundle(i, 'js')).toThrow(new ExportError('click: must be https (http only for localhost)'));
  });
  test('a URL too long for a code is refused', () => {
    const i = withQr({ url: `https://x.example/${'a'.repeat(2400)}` });
    expect(() => exportBundle(i, 'js')).toThrow(new ExportError('tags[0] "Spring – Osaka": QR "Offer code" URL is too long for a QR code'));
  });
});

describe('fonts', () => {
  const inter = (bytes: Uint8Array): ExportFont => ({ id: 'inter', family: 'Inter', weights: [100, 900], bytes, licence: 'OFL text' });
  const name = (b: Map<string, unknown>) => [...b.keys()].find(k => k.endsWith('.ttf'))!;
  const inlined = (b: Map<string, string | Uint8Array>) => {
    const doc = new DOMParser().parseFromString(b.get('overlay.html') as string, 'text/html');
    return JSON.parse(doc.getElementById('cuelay-creative')!.textContent!);
  };

  test('exportBundle writes the subset, its licence and its face', () => {
    const bytes = new Uint8Array([7, 7, 7]);
    const i = input({ fonts: [inter(bytes)] });
    const b = exportBundle(i, 'js');
    const file = name(b);
    expect(file).toMatch(/^assets\/font-inter-[0-9a-f]{8}\.ttf$/);
    expect(b.get(file)).toBe(bytes);
    expect(b.get('assets/font-inter.OFL.txt')).toBe('OFL text');
    expect(inlined(b).fonts).toEqual([
      { family: 'Brand', src: 'https://fonts.example/brand.woff2' },
      { family: 'Inter', src: file, weights: [100, 900] },
    ]);
    expect(i.creative.fonts).toEqual([{ family: 'Brand', src: 'https://fonts.example/brand.woff2' }]);
    const readme = b.get('README.txt') as string;
    expect(readme).toContain(`Fonts (SIL Open Font License 1.1, each licence is next to its font):\n- Inter: ${file}\nServe .ttf as font/ttf.`);
  });

  test("the file name follows the subset's bytes", () => {
    const of = (bytes: number[]) => name(exportBundle(input({ fonts: [inter(new Uint8Array(bytes))] }), 'js'));
    expect(of([1, 2, 3])).toBe(of([1, 2, 3]));
    expect(of([1, 2, 3])).not.toBe(of([1, 2, 4]));
  });

  test('without fonts the README says nothing about them', () => {
    for (const fonts of [undefined, []]) {
      const b = exportBundle(input({ fonts }), 'js');
      expect(b.get('README.txt')).not.toMatch(/font/i);
      expect([...b.keys()].filter(k => /font/.test(k))).toEqual([]);
    }
  });

  test('a font id that is not file-safe is refused', () => {
    expect(() => exportBundle(input({ fonts: [{ ...inter(new Uint8Array([1])), id: '../x' }] }), 'js')).toThrow(/fonts\[0\]\.id/);
  });
});

test('an image src that is not an image file name is refused', () => {
  const creative = fixture();
  creative.layers = [{ ...creative.layers[0], content: { kind: 'image', src: 'assets/x.html', fit: 'contain' } }];
  expect(() => exportBundle(input({ creative, assets: new Map([['assets/x.html', LOGO]]) }), 'js'))
    .toThrow(new ExportError('creative.layers[0].content.src: must be an http(s) URL or assets/<name>'));
});

test('http localhost is allowed', () => {
  expect(() => exportBundle(input({ baseUrl: 'http://127.0.0.1:5173/export/' }), 'js')).not.toThrow();
  expect(() => exportBundle(input({ baseUrl: 'http://localhost:5173/' }), 'js')).not.toThrow();
});

describe('ad.json', () => {
  const files = (b: Map<string, unknown>) => [...b.keys()].sort();
  test('without tags', () => {
    const b = exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'https://cdn.example/a.mp4', clickThrough: 'https://b.example/', variables: { price: '¥980' } } }), 'js');
    expect(files(b)).toEqual(['README.txt', 'ad.json', 'assets/logo.png']);
    const j = JSON.parse(b.get('ad.json') as string);
    expect(j.video).toBe('https://cdn.example/a.mp4');
    expect(j.clickThrough).toBe('https://b.example/');
    expect(JSON.parse(j.adParameters).vars.price).toBe('¥980');
    expect(j.creative.layers.length).toBeGreaterThan(0);
  });
  test('tags without a video export as today', () => {
    expect(files(exportBundle(input(), 'js'))).toEqual(['README.txt', 'assets/logo.png', 'overlay.html', 'vast/a.xml', 'vast/b.xml']);
  });
  test('both', () => {
    expect(files(exportBundle(input({ ad: { video: 'https://cdn.example/a.mp4' } }), 'js'))).toEqual(['README.txt', 'ad.json', 'assets/logo.png', 'overlay.html', 'vast/a.xml', 'vast/b.xml']);
  });
  test('a local video is named by file', () => {
    const b = exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'cafe.mp4' } }), 'js');
    expect(JSON.parse(b.get('ad.json') as string).video).toBe('cafe.mp4');
    expect(b.get('README.txt') as string).toContain('Copy cafe.mp4 next to ad.json.');
    expect(b.get('README.txt') as string).toContain('<cuelay-video src="<where ad.json is served>"></cuelay-video>');
  });
  test('tags and a video: a QR with no URL leaves ad.json out, with a README line; the VAST is written', () => {
    const i = input({ ad: { video: 'https://cdn.example/a.mp4' }, tags: [tag('a', { clickThrough: 'https://t.example/' })] });
    i.creative.layers.push({ ...i.creative.layers[0], id: 'qr', name: 'Code', content: { kind: 'qr', color: '#000000', background: '#ffffff' } } as never);
    const b = exportBundle(i, 'js', 'qr');
    expect(files(b)).toEqual(['README.txt', 'assets/logo.png', 'overlay.html', 'vast/a.xml']);
    const readme = b.get('README.txt') as string;
    expect(readme).toContain('ad.json was not written: QR "Code" has no URL. Give the layer a click URL or the ad a click-through.');
    expect(readme).not.toContain('cuelay-video.js');
    i.ad = { video: 'https://cdn.example/a.mp4', clickThrough: 'https://b.example/' };
    const ok = exportBundle(i, 'js', 'qr');
    expect(files(ok)).toContain('ad.json');
    expect(ok.get('README.txt') as string).not.toContain('was not written');
  });
  test('README says how to host ad.json', () => {
    const b = exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'a.mp4' } }), 'js');
    expect(b.get('README.txt') as string).toContain('Upload every file keeping paths. A page on another origin needs CORS allowing GET on ad.json, the assets and the fonts.');
  });
  test('a local video name is URL-encoded in ad.json; README keeps it plain', () => {
    const b = exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'ad#2.mp4' } }), 'js');
    expect(JSON.parse(b.get('ad.json') as string).video).toBe('ad%232.mp4');
    expect(b.get('README.txt') as string).toContain('Copy ad#2.mp4 next to ad.json.');
  });
  test('a QR layer takes the ad click-through when there are no tags', () => {
    const i = input({ tags: [], baseUrl: '', ad: { video: 'a.mp4' } });
    i.creative.layers.push({ ...i.creative.layers[0], id: 'qr', name: 'Code', content: { kind: 'qr', color: '#000000', background: '#ffffff' } } as never);
    expect(() => exportBundle(i, 'js')).toThrow('QR "Code" has no URL: give it one, or give the ad a click-through');
    i.ad = { video: 'a.mp4', clickThrough: 'https://b.example/' };
    expect(files(exportBundle(i, 'js'))).toContain('ad.json');
    i.ad = { video: 'a.mp4', qr: 'https://q.example/' };
    const b = exportBundle(i, 'js');
    expect(JSON.parse(JSON.parse(b.get('ad.json') as string).adParameters)).toEqual({ qr: 'https://q.example/' });
  });
  test('a bad click-through or answer link', () => {
    expect(() => exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'a.mp4', clickThrough: 'javascript:1' } }), 'js')).toThrow(/^clickThrough: /);
    expect(() => exportBundle(input({ tags: [], baseUrl: '', ad: { video: 'a.mp4', answers: 'https://x/a' } }), 'js')).toThrow(/^answers: /);
  });
});
