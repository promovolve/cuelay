// @vitest-environment jsdom
import { assetProblem } from './assets';

const sig = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
const PNG = sig(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), JPEG = sig(0xff, 0xd8, 0xff), WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
test.each([['assets/a.png', PNG], ['assets/a.jpg', JPEG], ['assets/a.JPEG', JPEG], ['assets/a.webp', WEBP], ['assets/a.svg', SVG], ['assets/f.woff2', new TextEncoder().encode('wOF2xxxx')]])('%s is accepted', (k, b) => expect(assetProblem(k, b)).toBeUndefined());
test('a raster under another raster extension opens', () => { expect(assetProblem('assets/a.png', JPEG)).toBeUndefined(); expect(assetProblem('assets/a.webp', PNG)).toBeUndefined(); });
test.each([
  ['assets/x.html', new TextEncoder().encode('<script>'), 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/x', PNG, 'must be a .png, .jpg, .jpeg, .webp, .svg or .woff2 file'],
  ['assets/a.png', new TextEncoder().encode('<html>'), 'is not a PNG, JPEG or WebP image'],
  ['assets/a.svg', new TextEncoder().encode('<html><body/></html>'), 'is not an SVG image'],
  ['assets/a.svg', new TextEncoder().encode('<svg'), 'is not an SVG image'],
  ['assets/f.woff2', PNG, 'is not a WOFF2 font'],
])('%s is refused', (k, b, msg) => expect(assetProblem(k, b)).toBe(msg));
