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
  expect(result).not.toBeNull();
  return new TextDecoder().decode(Uint8Array.from(result!.binaryData));
}

// ISO 18004 Table 7: byte-mode capacity at level M, versions 1–40.
const CAPACITY_M = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331];
test.each(CAPACITY_M.map((max, i) => [i + 1, i ? CAPACITY_M[i - 1] + 1 : 1, max]))('version %i holds %i to %i bytes and decodes back', (v, min, max) => {
  for (const n of [min, max]) {
    const text = Array.from({ length: n }, (_, i) => String.fromCharCode(33 + (i % 94))).join('');
    const m = encodeQr(text)!;
    expect(m).toHaveLength(17 + 4 * v);
    expect(decode(m)).toBe(text);
  }
});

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
