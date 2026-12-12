import type { Creative, Layer, PlayerEvent } from './creative';
import { fixture } from './fixture';
import { forOrientation, forPlayer, playerPlacement, playerShape, shapeOf, together, whereOf } from './orientation';

const text = (id: string, over: Partial<Layer> = {}): Layer => ({ ...fixture().layers[0], id, ...over });
const shrink = (over: Partial<PlayerEvent> = {}): PlayerEvent =>
  ({ id: 's1', type: 'shrink', at: 5, duration: 3, scale: 0.6, corner: 'top-left', layout: 'vertical', fallback: 'skip', ...over }) as PlayerEvent;
const ids = (c: Creative) => [...c.layers.map(l => l.id), ...c.events.map(e => e.id)];

test('a player taller than wide is portrait; anything else, or no size, is landscape', () => {
  expect(playerShape({ width: 360, height: 640 })).toBe('portrait');
  for (const d of [{ width: 640, height: 360 }, { width: 500, height: 500 }, { width: 0, height: 0 }, undefined]) expect(playerShape(d)).toBe('landscape');
});

test('an ad that marks nothing is itself in either shape', () => {
  const c = fixture({ events: [shrink()], layers: [text('t1'), text('b1', { band: 'vertical', timing: { event: 's1' } })] });
  expect(forOrientation(c, 'portrait')).toBe(c);
  expect(forOrientation(c, 'landscape')).toBe(c);
});

test('a landscape-only squeezeback takes its panels and what is in them along', () => {
  const c = fixture({
    events: [shrink({ orientation: 'landscape' })],
    layers: [text('t1'), text('b1', { band: 'vertical', timing: { event: 's1' } }), text('in', { timing: { event: 's1' }, inBand: 'b1' })],
  });
  expect(ids(forOrientation(c, 'portrait'))).toEqual(['t1']);
  expect(ids(forOrientation(c, 'landscape'))).toEqual(['t1', 'b1', 'in', 's1']);
});

test('a member scan follows its QR code, which follows its event, and the reply follows the scan', () => {
  const qr: Layer = { ...text('qr'), timing: { event: 'p1' }, content: { kind: 'qr', color: '#000', background: '#fff' } };
  const c = fixture({
    events: [{ id: 'p1', type: 'pause', at: 2, duration: 3, fallback: 'skip', orientation: 'portrait' }, { id: 'sc', type: 'scanned', duration: 5, qr: 'qr' }],
    layers: [text('t1'), qr, text('reply', { timing: { event: 'sc' } })],
  });
  expect(shapeOf(c, c.layers[2])).toBe('portrait');
  expect(ids(forOrientation(c, 'landscape'))).toEqual(['t1']);
  expect(ids(forOrientation(c, 'portrait'))).toEqual(['t1', 'qr', 'reply', 'p1', 'sc']);
});

test('two shapes play together unless they are the two different ones', () => {
  expect(together(undefined, 'portrait')).toBe(true);
  expect(together('landscape', 'landscape')).toBe(true);
  expect(together('landscape', 'portrait')).toBe(false);
});

test('placement: a screen gets screen and unmarked layers, a web player web and unmarked', () => {
  const c = fixture({ layers: [text('a', { placement: 'screen' }), text('b', { placement: 'web' }), text('c')], events: [] });
  expect(forPlayer(c, { placement: 'screen' }).layers.map(l => l.id)).toEqual(['a', 'c']);
  expect(forPlayer(c, { placement: 'web' }).layers.map(l => l.id)).toEqual(['b', 'c']);
  expect(forPlayer(c, {})).toBe(c);
});
test('both axes: a landscape-only web-only layer is dropped by a portrait player and by a screen', () => {
  const c = fixture({ layers: [text('a', { orientation: 'landscape', placement: 'web' })], events: [] });
  expect(forPlayer(c, { orientation: 'landscape', placement: 'web' }).layers).toHaveLength(1);
  expect(forPlayer(c, { orientation: 'portrait', placement: 'web' }).layers).toHaveLength(0);
  expect(forPlayer(c, { orientation: 'landscape', placement: 'screen' }).layers).toHaveLength(0);
});
test("a bound layer takes its event's placement", () => {
  const bound = text('b1', { timing: { event: 's1' } });
  const c = fixture({ events: [shrink({ placement: 'screen' })], layers: [bound] });
  expect(whereOf(c, bound)).toEqual({ placement: 'screen' });
});
test('playerPlacement', () => {
  expect(playerPlacement('notSupported')).toBe('screen');
  expect(playerPlacement(undefined)).toBe('screen');
  expect(playerPlacement('adHandles')).toBe('web');
  expect(playerPlacement('playerHandles')).toBe('web');
});

test("forPlayer drops a card's contents with it", () => {
  const c = fixture({ layers: [text('b', { content: { kind: 'box' }, placement: 'screen' }), text('t', { inBox: 'b' }), text('x')] });
  expect(forPlayer(c, { placement: 'web' }).layers.map(l => l.id)).toEqual(['x']);
  expect(forPlayer(c, { placement: 'screen' }).layers.map(l => l.id)).toEqual(['b', 't', 'x']);
});
