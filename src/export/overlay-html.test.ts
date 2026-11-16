// @vitest-environment jsdom
import runtimeJs from 'virtual:cuelay-runtime';
import { overlayHtml } from './overlay-html';
import { fixture } from '../creative/fixture';
import { parseCreative } from '../creative/creative';

const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');

test('creative strings cannot break out', () => {
  const c = fixture();
  const evil = '</script><script>alert(1)</script><!--';
  if (c.layers[0].content.kind !== 'text') throw new Error('fixture layer must be text');
  c.layers[0].content.text = evil;
  c.layers[0].name = '</SCRIPT >';
  const d = page(overlayHtml(c, runtimeJs));
  expect(d.querySelectorAll('#cuelay-creative')).toHaveLength(1);
  expect(d.querySelectorAll('script')).toHaveLength(2);
  expect(parseCreative(JSON.parse(d.getElementById('cuelay-creative')!.textContent!))).toEqual(c);
});

test('runtime text with </script survives', () => {
  const d = page(overlayHtml(fixture(), 'var s = "</script>"; window.__ok = s.length;'));
  expect(d.querySelectorAll('script')).toHaveLength(2);
  expect(d.querySelectorAll('script')[1].textContent).toContain('<\\/script>');
});

test('no external loads before init', () => {
  const d = page(overlayHtml(fixture(), runtimeJs));
  expect(d.querySelectorAll('link, img, script[src]')).toHaveLength(0);
});

test('qrJs goes in its own script before the runtime, escaped like it', () => {
  const d = page(overlayHtml(fixture(), 'var r = 1;', 'var q = "</script>";'));
  const s = d.querySelectorAll('script');
  expect(s).toHaveLength(3);
  expect(s[1].textContent).toBe('var q = "<\\/script>";');
  expect(s[2].textContent).toBe('var r = 1;');
});

test('without qrJs the page is what it always was', () => {
  const c = fixture();
  const json = JSON.stringify(c).replaceAll('<', '\\u003c');
  expect(overlayHtml(c, 'var r = 1;')).toBe(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cuelay overlay</title>
<style>html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }</style>
</head>
<body>
<script type="application/json" id="cuelay-creative">${json}</script>
<script>var r = 1;</script>
</body>
</html>
`);
});
