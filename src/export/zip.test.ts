import { crc32, zip } from './zip';
import { readZip } from './zip-fixture';

test('crc32', () => {
  expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
  expect(crc32(new Uint8Array())).toBe(0);
});

test('a zip holds every file, in order, byte for byte', () => {
  const files = new Map<string, string | Uint8Array>([['overlay.html', '<p>é</p>'], ['vast/a.xml', '<VAST/>'], ['assets/x.png', new Uint8Array([0, 255, 7])], ['README.txt', '']]);
  const back = readZip(zip(files, new Date(2026, 10, 15, 12, 30, 10)));
  expect([...back.keys()]).toEqual(['overlay.html', 'vast/a.xml', 'assets/x.png', 'README.txt']);
  expect(new TextDecoder().decode(back.get('overlay.html'))).toBe('<p>é</p>');
  expect(new TextDecoder().decode(back.get('vast/a.xml'))).toBe('<VAST/>');
  expect([...back.get('assets/x.png')!]).toEqual([0, 255, 7]);
  expect(back.get('README.txt')).toHaveLength(0);
});

test('headers: stored, UTF-8 names, the local DOS time', () => {
  const b = zip(new Map([['é.txt', 'x']]), new Date(2026, 10, 15, 12, 30, 10));
  const v = new DataView(b.buffer);
  expect(v.getUint32(0, true)).toBe(0x04034b50);
  expect(v.getUint16(6, true)).toBe(0x0800); // bit 11: the name is UTF-8; bit 3 (data descriptor) is off
  expect(v.getUint16(8, true)).toBe(0); // stored
  expect(v.getUint16(10, true)).toBe((12 << 11) | (30 << 5) | 5);
  expect(v.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (11 << 5) | 15);
  expect(v.getUint16(26, true)).toBe(6); // "é.txt" in UTF-8: é is 2 bytes
});

test('a corrupted byte fails the CRC', () => {
  const b = zip(new Map([['a.txt', 'hello']]));
  b[30 + 5] ^= 1; // the first data byte
  expect(() => readZip(b)).toThrow(/CRC/);
});

test('too many entries for one zip', () => {
  const files = new Map(Array.from({ length: 65_536 }, (_, i) => [`f${i}`, ''] as const));
  expect(() => zip(files)).toThrow('the export is too large for one zip');
});
