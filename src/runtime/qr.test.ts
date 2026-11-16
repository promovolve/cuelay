// @vitest-environment happy-dom
import { clickUrl, renderQrLayer } from './qr';
import { renderQr } from '../qr/draw';
import { QR_GLOBAL } from '../qr/main';
import { fixture } from '../creative/fixture';

const g = globalThis as unknown as Record<string, unknown>;
beforeEach(() => { g.cuelayQr = renderQr; });
afterEach(() => { delete g.cuelayQr; });

test('the runtime and the QR script agree on the global', () => { expect(QR_GLOBAL).toBe('cuelayQr'); });

test('clickUrl prefers the layer URL, else the click-through', () => {
  const l = fixture().layers[0];
  expect(clickUrl({ ...l, click: { url: 'https://a.example/' } }, 'https://b.example/')).toBe('https://a.example/');
  expect(clickUrl({ ...l, click: {} }, 'https://b.example/')).toBe('https://b.example/');
  expect(clickUrl(l, undefined)).toBeUndefined();
});

test('renderQrLayer draws with the QR script, or names what is wrong', () => {
  const parent = document.createElement('div');
  expect(renderQrLayer(parent, 'https://x/', '#000000', '#ffffff', 'Offer')).toBeUndefined();
  expect(parent.querySelector('svg')!.getAttribute('aria-label')).toBe('Offer');
  expect(renderQrLayer(parent, undefined, '#000000', '#ffffff', 'Offer')).toBe('no-url');
  expect(renderQrLayer(parent, '', '#000000', '#ffffff', 'Offer')).toBe('no-url');
  expect(renderQrLayer(parent, 'ftp://x', '#000000', '#ffffff', 'Offer')).toBe('not-http');
  delete g.cuelayQr;
  expect(renderQrLayer(parent, 'https://x/', '#000000', '#ffffff', 'Offer')).toBe('no-encoder');
  expect(renderQrLayer(parent, undefined, '#000000', '#ffffff', 'Offer')).toBe('no-url');
  expect(parent.querySelectorAll('svg').length).toBe(1);
});
