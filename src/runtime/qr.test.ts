// @vitest-environment happy-dom
import { clickUrl, drawQr, qrFor } from './qr';
import { encodeQr } from '../qr/qrcodegen';
import { QR_GLOBAL } from '../qr/main';
import { fixture } from '../creative/fixture';

const g = globalThis as unknown as Record<string, unknown>;
beforeEach(() => { g.cuelayQr = encodeQr; });
afterEach(() => { delete g.cuelayQr; });

test('the runtime and the QR script agree on the global', () => { expect(QR_GLOBAL).toBe('cuelayQr'); });

test('clickUrl prefers the layer URL, else the click-through', () => {
  const l = fixture().layers[0];
  expect(clickUrl({ ...l, click: { url: 'https://a.example/' } }, 'https://b.example/')).toBe('https://a.example/');
  expect(clickUrl({ ...l, click: {} }, 'https://b.example/')).toBe('https://b.example/');
  expect(clickUrl(l, undefined)).toBeUndefined();
});

test('qrFor names what is wrong, in order', () => {
  expect(qrFor(undefined)).toEqual({ problem: 'no-url' });
  expect(qrFor('ftp://x')).toEqual({ problem: 'not-http' });
  expect(qrFor('https://x/' + 'a'.repeat(2400))).toEqual({ problem: 'too-long' });
  delete g.cuelayQr;
  expect(qrFor('https://x/')).toEqual({ problem: 'no-encoder' });
});

test('macros in the URL are encoded as they are', () => {
  expect(qrFor('https://ad.example/c?cb=[CACHEBUSTING]&x=%%CACHEBUSTER%%')).toHaveProperty('modules');
});

test('drawQr: attributes and the path of dark runs', () => {
  const m = (qrFor('https://x/') as { modules: boolean[][] }).modules;
  const n = m.length;
  const parent = document.createElement('div');
  const svg = drawQr(parent, m, '#123456', '#fedcba');
  expect(svg.parentNode).toBe(parent);
  expect(svg.getAttribute('viewBox')).toBe(`-4 -4 ${n + 8} ${n + 8}`);
  expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
  expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');
  expect(svg.getAttribute('width')).toBe('100%');
  expect(svg.getAttribute('height')).toBe('100%');
  expect(svg.children.length).toBe(2);
  const [rect, path] = Array.from(svg.children);
  expect(rect.tagName).toBe('rect');
  expect(['x', 'y', 'width', 'height', 'fill'].map(a => rect.getAttribute(a))).toEqual(['-4', '-4', `${n + 8}`, `${n + 8}`, '#fedcba']);
  expect(path.tagName).toBe('path');
  expect(path.getAttribute('fill')).toBe('#123456');
  const d = path.getAttribute('d')!;
  const dark = new Set<string>();
  for (const [, x, y, len] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) for (let i = 0; i < +len; i++) dark.add(`${+x + i},${y}`);
  const want = new Set<string>();
  m.forEach((row, y) => row.forEach((on, x) => { if (on) want.add(`${x},${y}`); }));
  expect(dark).toEqual(want);
  expect(d.replace(/M\d+ \d+h\d+v1h-\d+z/g, '')).toBe('');
});
