// Node environment: CompressionStream and Response are Node globals (no @types/node needed).
import qrJs from 'virtual:cuelay-qr';

const gzipSize = async (s: string) =>
  (await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).byteLength;

const QR_LIMIT_KB = 4; // measured 3,266 bytes gzipped (encoder and drawing)

test('the QR script is one small file with its licence', async () => {
  expect(qrJs).toContain('Copyright (c) Project Nayuki');
  expect(qrJs).toContain('Permission is hereby granted');
  expect(qrJs).not.toMatch(/\bimport\s*\(/);
  expect(qrJs).not.toMatch(/^\s*import\s/m);
  expect(await gzipSize(qrJs)).toBeLessThanOrEqual(QR_LIMIT_KB * 1024);
});

test('evaluating it sets the global renderer', () => {
  // Only the built script runs here (nothing imports src/qr/main.ts), so the global can only come from it.
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.cuelayQr;
  try {
    new Function(qrJs)();
    expect(typeof g.cuelayQr).toBe('function');
    // Node has no DOM: just enough of one to see what is drawn.
    type El = { attrs: Record<string, string>; kids: El[]; setAttribute(k: string, v: string): void; appendChild(c: El): El };
    const el = (): El => ({ attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); return c; } });
    vi.stubGlobal('document', { createElementNS: el });
    try {
      const render = g.cuelayQr as (parent: El, url: string, color: string, background: string, label: string) => string | undefined;
      const parent = el();
      expect(render(parent, 'https://example.com/', '#000000', '#ffffff', 'Offer')).toBeUndefined();
      expect(parent.kids[0].attrs.viewBox).toBe('-4 -4 33 33'); // version 1: 25 modules and the quiet zone
      expect(render(parent, 'ftp://x', '#000000', '#ffffff', 'Offer')).toBe('not-http');
      expect(parent.kids).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  } finally {
    delete g.cuelayQr;
  }
});
