import jsQR from 'jsqr';
import { encodeQr } from './qrcodegen';

/** Rasterise with a 4-module white quiet zone at 4 px per module, then read it back with jsQR. */
function decode(m: boolean[][]): string {
  const px = 4, n = m.length + 8, w = n * px;
  const data = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < m.length; y++)
    for (let x = 0; x < m.length; x++)
      if (m[y][x])
        for (let dy = 0; dy < px; dy++)
          for (let dx = 0; dx < px; dx++) {
            const i = (((y + 4) * px + dy) * w + (x + 4) * px + dx) * 4;
            data[i] = data[i + 1] = data[i + 2] = 0;
          }
  const result = jsQR(data, w, w);
  return new TextDecoder().decode(Uint8Array.from(result!.binaryData));
}

test.each([
  ['short', 'https://example.com/'],
  ['tracking', 'https://ad.example/click?' + 'k=v&'.repeat(123) + 'end=1'], // ~500 chars
  ['utf-8', 'https://例え.jp/オファー?q=日本語'],
  ['macros', 'https://ad.example/c?cb=[CACHEBUSTING]&x=%%CACHEBUSTER%%&g=${GDPR}'],
])('a %s URL decodes back exactly', (_, url) => {
  const m = encodeQr(url)!;
  expect(m.length).toBe(m[0].length);
  expect(decode(m)).toBe(url);
});
test('2,331 bytes fit; 2,332 do not', () => {
  expect(encodeQr('a'.repeat(2331))).toHaveLength(177); // version 40
  expect(encodeQr('a'.repeat(2332))).toBeUndefined();
});
test('the level is M', () => {
  expect(encodeQr('https://ex.com/a')).toHaveLength(25);         // 16 bytes: L would be version 1 (21)
  expect(encodeQr('https://example.com/abcd')).toHaveLength(25); // 24 bytes: Q or H would be version 3 (29)
});
