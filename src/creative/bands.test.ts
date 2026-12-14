import { bandRect, syncBands, videoFrac, type Frac } from './bands';
import type { BandLayout, BandPiece, Layer, PlayerEvent } from './creative';
import { fixture } from './fixture';

const near = (a: Frac, b: Frac) => {
  for (const k of ['x', 'y', 'w', 'h'] as const) expect(a[k]).toBeCloseTo(b[k]);
};

test('bandRect: the three layouts, video top-left at 0.6', () => {
  near(bandRect('vertical', 'vertical', 'top-left', 0.6), { x: 0.6, y: 0, w: 0.4, h: 1 });
  near(bandRect('horizontal', 'horizontal', 'top-left', 0.6), { x: 0, y: 0.6, w: 1, h: 0.4 });
  near(bandRect('corner', 'corner', 'top-left', 0.6), { x: 0.6, y: 0.6, w: 0.4, h: 0.4 });
});

test('bandRect mirrors for the other corners', () => {
  near(bandRect('vertical', 'corner', 'bottom-right', 0.6), { x: 0, y: 0.4, w: 0.4, h: 0.6 });
  near(bandRect('horizontal', 'corner', 'bottom-right', 0.6), { x: 0.4, y: 0, w: 0.6, h: 0.4 });
});

test('the corner piece has no size unless the layout gives it the corner', () => {
  for (const layout of ['vertical', 'horizontal'] as const) {
    const r = bandRect('corner', layout, 'bottom-right', 0.6);
    expect(r.w * r.h).toBe(0);
  }
});

test('bandRect at scale 1 is empty', () => {
  const layouts: BandLayout[] = ['vertical', 'horizontal', 'corner'];
  for (const layout of layouts) for (const piece of layouts as BandPiece[]) {
    if (piece === 'corner' && layout !== 'corner') continue;
    const r = bandRect(piece, layout, 'top-left', 1);
    expect(r.w * r.h).toBe(0);
  }
});

test('syncBands never yields a 0 px width or height', () => {
  const base = fixture().layers[0];
  const ev: PlayerEvent = { id: 's', type: 'shrink', at: 1, duration: 5, scale: 0.9995, corner: 'top-left', layout: 'corner', fallback: 'skip' };
  const layers = (['vertical', 'horizontal', 'corner'] as BandPiece[]).map((band): Layer => ({ ...base, id: band, timing: { event: 's' }, band }));
  for (const l of syncBands(fixture({ events: [ev], layers })).layers) {
    expect(l.box.width).toBeGreaterThanOrEqual(1);
    expect(l.box.height).toBeGreaterThanOrEqual(1);
  }
});

test('syncBands sets boxes in frame px', () => {
  const base = fixture().layers[0];
  const band = (id: string, piece: BandPiece): Layer => ({ ...base, id, timing: { event: 's' }, band: piece });
  const ev: PlayerEvent = { id: 's', type: 'shrink', at: 1, duration: 5, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' };
  const c = fixture({ frame: { width: 1000, height: 500 }, events: [ev], layers: [band('v', 'vertical'), band('h', 'horizontal'), band('c', 'corner'), base] });
  const out = syncBands(c);
  const pin = { h: 'scale', v: 'scale' };
  expect(out.layers[0].box).toEqual({ x: 600, y: 0, width: 400, height: 300, ...pin });
  expect(out.layers[1].box).toEqual({ x: 0, y: 300, width: 600, height: 200, ...pin });
  expect(out.layers[2].box).toEqual({ x: 600, y: 300, width: 400, height: 200, ...pin });
  expect(out.layers[3]).toBe(base);
});

test('syncBands moves what is in a band with it, size kept', () => {
  const base = fixture().layers[0];
  const ev = (scale: number): PlayerEvent => ({ id: 's', type: 'shrink', at: 1, duration: 5, scale, corner: 'top-left', layout: 'corner', fallback: 'skip' });
  const band: Layer = { ...base, id: 'b', timing: { event: 's' }, band: 'vertical' };
  const kid: Layer = { ...base, id: 'k', timing: { event: 's' }, inBand: 'b', box: { x: 700, y: 50, width: 100, height: 40, h: 'scale', v: 'scale' } };
  const at6 = syncBands(fixture({ frame: { width: 1000, height: 500 }, events: [ev(0.6)], layers: [band, kid] }));
  // the first sync moved kid from the fixture's band box; put it back so only the 0.6 -> 0.8 change is measured
  const at8 = syncBands({ ...at6, events: [ev(0.8)], layers: [at6.layers[0], kid] });
  expect(at8.layers[0].box.x).toBe(800);
  expect(at8.layers[1].box).toEqual({ ...kid.box, x: 900 });
});

test('syncBands keeps what is in a band inside it when the band narrows', () => {
  const base = fixture().layers[0];
  const ev = (scale: number): PlayerEvent => ({ id: 's', type: 'shrink', at: 1, duration: 5, scale, corner: 'top-left', layout: 'vertical', fallback: 'skip' });
  const band: Layer = { ...base, id: 'b', timing: { event: 's' }, band: 'vertical' };
  const kid: Layer = { ...base, id: 'k', timing: { event: 's' }, inBand: 'b', box: { x: 650, y: 50, width: 300, height: 40, h: 'scale', v: 'scale' } };
  const at6 = syncBands(fixture({ frame: { width: 1000, height: 500 }, events: [ev(0.6)], layers: [band, kid] }));
  const at7 = syncBands({ ...at6, events: [ev(0.7)], layers: [at6.layers[0], kid] });
  expect(at7.layers[0].box).toMatchObject({ x: 700, width: 300 });
  const k = at7.layers[1].box;
  expect([k.x >= 700, k.x + k.width <= 1000, k.width]).toEqual([true, true, 300]);
});

test('syncBands takes a layer out of a band that is gone or no longer a band', () => {
  const base = fixture().layers[0];
  const ev: PlayerEvent = { id: 's', type: 'shrink', at: 1, duration: 5, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' };
  const kid: Layer = { ...base, id: 'k', timing: { event: 's' }, inBand: 'b' };
  const gone = syncBands(fixture({ events: [ev], layers: [kid] }));
  expect('inBand' in gone.layers[0]).toBe(false);
  expect(gone.layers[0].box).toEqual(kid.box);
  const plain = syncBands(fixture({ events: [ev], layers: [{ ...base, id: 'b', timing: { event: 's' } }, kid] }));
  expect('inBand' in plain.layers[1]).toBe(false);
});

test("videoFrac: the shrunk video's rectangle, anchored at its corner", () => {
  expect(videoFrac('top-left', 0.6)).toEqual({ x: 0, y: 0, w: 0.6, h: 0.6 });
  const r = videoFrac('bottom-right', 0.6);
  expect([r.x, r.y, r.w, r.h].map(v => Math.round(v * 100) / 100)).toEqual([0.4, 0.4, 0.6, 0.6]);
});
