// Node environment: CompressionStream and Response are Node globals (no @types/node needed).
import qrJs from 'virtual:cuelay-qr';

const gzipSize = async (s: string) =>
  (await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).byteLength;

const QR_LIMIT_KB = 3; // measured 2,701 bytes gzipped

test('the QR script is one small file with its licence', async () => {
  expect(qrJs).toContain('Copyright (c) Project Nayuki');
  expect(qrJs).toContain('Permission is hereby granted');
  expect(qrJs).not.toMatch(/\bimport\s*\(/);
  expect(qrJs).not.toMatch(/^\s*import\s/m);
  expect(await gzipSize(qrJs)).toBeLessThanOrEqual(QR_LIMIT_KB * 1024);
});

test('evaluating it sets the global encoder', () => {
  // Only the built script runs here (nothing imports src/qr/main.ts), so the global can only come from it.
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.cuelayQr;
  try {
    new Function(qrJs)();
    expect(typeof g.cuelayQr).toBe('function');
    expect((g.cuelayQr as (t: string) => boolean[][])('https://example.com/')).toHaveLength(25);
  } finally {
    delete g.cuelayQr;
  }
});
