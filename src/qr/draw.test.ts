// @vitest-environment happy-dom
import { drawQr, qrFor, renderQr } from './draw';

test('qrFor names what is wrong, in order', () => {
  expect(qrFor(undefined)).toEqual({ problem: 'no-url' });
  expect(qrFor('')).toEqual({ problem: 'no-url' });
  expect(qrFor('ftp://x')).toEqual({ problem: 'not-http' });
  expect(qrFor('https://x/' + 'a'.repeat(2400))).toEqual({ problem: 'too-long' });
});

test('macros in the URL are encoded as they are', () => {
  expect(qrFor('https://ad.example/c?cb=[CACHEBUSTING]&x=%%CACHEBUSTER%%')).toHaveProperty('modules');
});

test('the same URL is not encoded twice in a row', () => {
  const a = qrFor('https://a.example/') as { modules: boolean[][] };
  expect((qrFor('https://a.example/') as { modules: boolean[][] }).modules).toBe(a.modules);
  const b = qrFor('https://b.example/') as { modules: boolean[][] };
  expect(b.modules).not.toBe(a.modules);
  expect(b.modules).not.toEqual(a.modules);
});

test('drawQr: attributes and the path of dark runs', () => {
  const m = (qrFor('https://x/') as { modules: boolean[][] }).modules;
  const n = m.length;
  const parent = document.createElement('div');
  const svg = drawQr(parent, m, '#123456', '#fedcba', 'Offer code');
  expect(svg.parentNode).toBe(parent);
  expect(svg.getAttribute('viewBox')).toBe(`-4 -4 ${n + 8} ${n + 8}`);
  expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
  expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');
  expect(svg.getAttribute('width')).toBe('100%');
  expect(svg.getAttribute('height')).toBe('100%');
  expect(svg.getAttribute('role')).toBe('img');
  expect(svg.getAttribute('aria-label')).toBe('Offer code');
  expect(svg.getAttribute('style')).toBe('display:block');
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

test('renderQr draws the code, or returns the problem and draws nothing', () => {
  const parent = document.createElement('div');
  expect(renderQr(parent, 'https://x/', '#000000', '#ffffff', 'Offer code')).toBeUndefined();
  expect(parent.querySelector('svg')!.getAttribute('aria-label')).toBe('Offer code');
  expect(renderQr(parent, 'ftp://x', '#000000', '#ffffff', 'Offer code')).toBe('not-http');
  expect(renderQr(parent, 'https://x/' + 'a'.repeat(2400), '#000000', '#ffffff', 'Offer code')).toBe('too-long');
  expect(parent.querySelectorAll('svg').length).toBe(1);
});
