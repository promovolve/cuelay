import { parseCreative, CreativeError, type Creative, type Layer, type PlayerEvent } from './creative';
import { fixture } from './fixture';

const shrink = (id: string, at: number, duration: number): Extract<PlayerEvent, { type: 'shrink' }> =>
  ({ id, type: 'shrink', at, duration, scale: 0.6, corner: 'top-right', fallback: 'showAnyway' });
const card = (over: Partial<Layer> = {}): Layer => ({
  ...fixture().layers[0],
  id: 'c1',
  content: {
    kind: 'card', question: 'Q?', choices: ['A', 'B'],
    text: { family: 'sans-serif', size: 16, weight: 400, color: '#000', align: 'left', lineHeight: 1.2 },
    choice: { fill: '#eee', color: '#000', radius: 4 },
  },
  ...over,
});

test('accepts the fixture', () => {
  expect(parseCreative(fixture())).toEqual(fixture());
});

const cases: [string, (c: Creative) => void, RegExp][] = [
  ['version 2', c => { (c as { version: number }).version = 2; }, /version/],
  ['frame width 0', c => { c.frame.width = 0; }, /frame/],
  ['out <= in', c => { c.layers[0].timing = { in: 2, out: 2 }; }, /layers\[0\]\.timing/],
  ['negative in', c => { c.layers[0].timing = { in: -1, out: 2 }; }, /layers\[0\]\.timing/],
  ['duplicate layer ids', c => { c.layers.push({ ...c.layers[0] }); }, /layers\[1\]\.id/],
  ['unknown event binding', c => { c.layers[0].timing = { event: 'nope' }; }, /layers\[0\]\.timing/],
  ['shrink scale 0', c => { c.events = [{ ...shrink('s', 5, 6), scale: 0 }]; }, /events\[0\]\.scale/],
  ['shrink scale 1', c => { c.events = [{ ...shrink('s', 5, 6), scale: 1 }]; }, /events\[0\]\.scale/],
  ['overlapping shrinks', c => { c.events = [shrink('a', 5, 6), shrink('b', 10, 2)]; }, /events\[1\]/],
  ['two extends', c => {
    c.events = [{ id: 'a', type: 'extend', by: 5, fallback: 'skip' }, { id: 'b', type: 'extend', by: 5, fallback: 'skip' }];
  }, /events\[1\]/],
  ['javascript: click url', c => { c.layers[0].click = { url: 'javascript:alert(1)' }; }, /click/],
  ['card with one choice', c => {
    const l = card(); if (l.content.kind === 'card') l.content.choices = ['A']; c.layers = [l];
  }, /choices/],
  ['clickable card', c => { c.layers = [card({ click: {} })]; }, /click/],
  ['unknown content kind', c => { (c.layers[0].content as { kind: string }).kind = 'video'; }, /content/],
  ['unknown preset', c => { (c.layers[0] as { enter: string }).enter = 'spin'; }, /enter/],
  ['NaN in box', c => { c.layers[0].box.x = NaN; }, /box/],
  ['Infinity in box', c => { c.layers[0].box.width = Infinity; }, /box/],
];

test.each(cases)('rejects %s', (_name, mutate, path) => {
  const c = fixture();
  mutate(c);
  expect(() => parseCreative(c)).toThrow(CreativeError);
  expect(() => parseCreative(c)).toThrow(path);
});

test('rejects non-objects', () => {
  for (const v of [undefined, null, 'x', 1, []]) expect(() => parseCreative(v)).toThrow(CreativeError);
});

test('events of different types may overlap', () => {
  const c = fixture({ events: [shrink('s', 5, 6), { id: 'p', type: 'pause', at: 6, duration: 3, fallback: 'skip' }] });
  expect(parseCreative(c)).toEqual(c);
});

test('a card with a skip label and a bound layer parse', () => {
  const c = fixture({ events: [{ id: 'p', type: 'pause', at: 6, duration: 3, fallback: 'skip' }] });
  const l = card({ timing: { event: 'p' } });
  if (l.content.kind === 'card') l.content.skip = 'Skip';
  c.layers.push(l);
  expect(parseCreative(c)).toEqual(c);
});
