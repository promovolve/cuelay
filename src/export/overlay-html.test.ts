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
