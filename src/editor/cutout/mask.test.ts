// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { EDGE_HI, EDGE_LO, encode, maskToAlpha, opaqueFraction, outputSize } from './mask';

test('a flat mask keeps the whole image, never a blank one', () => {
  expect([...maskToAlpha(new Float32Array(4).fill(0.42))]).toEqual([255, 255, 255, 255]);
});
test('a low-contrast mask still spans the whole range', () => {
  const a = maskToAlpha(new Float32Array([0.2, 0.3, 0.4]));
  expect([a[0], a[2]]).toEqual([0, 255]);
});
test('the edge band is firmed: outside it all or nothing, half at its middle', () => {
  expect([...maskToAlpha(new Float32Array([0, EDGE_LO - 0.05, (EDGE_LO + EDGE_HI) / 2, EDGE_HI + 0.05, 1]))]).toEqual([0, 0, 128, 255, 255]);
});
test('how much is kept', () => {
  expect(opaqueFraction(new Uint8ClampedArray([0, 127, 128, 255]))).toBe(0.5);
});
test('the long edge is capped, and nothing is scaled up', () => {
  expect(outputSize(800, 600)).toEqual({ width: 800, height: 600 });
  expect(outputSize(4000, 1000)).toEqual({ width: 2000, height: 500 });
});
test.each([['image/webp', 'cutout.webp'], ['image/png', 'cutout.png']])('a browser that writes %s gives %s', async (type, name) => {
  const canvas = { toBlob: (done: (b: Blob) => void) => done(new Blob(['x'], { type })) } as unknown as HTMLCanvasElement;
  const file = await encode(canvas);
  expect([file.name, file.type]).toEqual([name, type]);
});
