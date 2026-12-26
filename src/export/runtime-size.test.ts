// Node environment: CompressionStream and Response are Node globals (no @types/node needed).
import runtimeJs from 'virtual:cuelay-runtime';
import qrJs from 'virtual:cuelay-qr';

const gzipSize = async (s: string) =>
  (await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).byteLength;

test('runtime is one small file', async () => {
  expect(runtimeJs.length).toBeGreaterThan(1000);
  expect(await gzipSize(runtimeJs)).toBeLessThanOrEqual(15 * 1024); // 12 KB until cards (2026-12-11), 13 KB until shapes (2026-12-25), 14 KB until shadows (2026-12-26)
  expect(runtimeJs).not.toContain('Project Nayuki');
  expect(runtimeJs).not.toMatch(/\bimport\s*\(/);
  expect(runtimeJs).not.toMatch(/^\s*import\s/m);
});

test("both bundles start with Cuelay's licence notice; the QR one keeps Nayuki's too", () => {
  expect(runtimeJs).toMatch(/^\/\*! Cuelay overlay runtime \| Apache License 2\.0 /);
  expect(qrJs).toMatch(/^\/\*! Cuelay QR code drawing \| Apache License 2\.0 /);
  expect(qrJs).toContain('Project Nayuki');
});
