import { clearFrame, offFrame, parseCreative, CreativeError, type Creative, type Layer, type PlayerEvent } from './creative';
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

test('colours and gradients are still colours', () => {
  for (const fill of ['#ff000080', 'rgba(0, 0, 0, 0.5)', 'hsl(120 50% 50%)', 'transparent', 'linear-gradient(90deg, #000, #fff)']) {
    const c = fixture();
    c.layers[0].style.fill = fill;
    expect(parseCreative(c).layers[0].style.fill).toBe(fill);
  }
});

test('off the frame, a turned box counts as drawn', () => {
  // A 40×400 strip turned 90 is drawn 400 wide about its centre (20,300): 60 to the left, it still shows.
  const b = { x: 0, y: 100, width: 40, height: 400, h: 'start', v: 'start' } as const, f = { width: 640, height: 360 };
  expect(offFrame(b, { x: -60, y: 0 }, f)).toBe(true);
  expect(offFrame(b, { x: -60, y: 0 }, f, 90)).toBe(false);
  expect(offFrame(b, { x: -221, y: 0 }, f, 90)).toBe(true);
  expect(clearFrame(b, { x: -100, y: 0 }, f, 90).x).toBeLessThanOrEqual(-220); // stretched till it is clear as drawn
});

test('a layer may be turned', () => {
  const c = fixture();
  c.layers[0].rotate = 30;
  expect(parseCreative(c).layers[0].rotate).toBe(30);
});

test('a radius is a size or a pill', () => {
  const c = fixture();
  c.layers[0].style.radius = 'pill';
  expect(parseCreative(c).layers[0].style.radius).toBe('pill');
});

const cases: [string, (c: Creative) => void, RegExp][] = [
  ['a turn past 180', c => { c.layers[0].rotate = 200; }, /^layers\[0\]\.rotate/],
  ['a turn that is not a number', c => { (c.layers[0] as { rotate: unknown }).rotate = 'x'; }, /^layers\[0\]\.rotate/],
  ['a radius that is neither a size nor a pill', c => { (c.layers[0].style as { radius: unknown }).radius = 'round'; }, /^layers\[0\]\.style\.radius/],
  ['version 2', c => { (c as { version: number }).version = 2; }, /version/],
  // Colours become CSS background/color: a value that loads something would be a host the review never lists.
  ['a fill that loads a URL', c => { c.layers[0].style.fill = 'url(https://t.example/p.gif)'; }, /^layers\[0\]\.style\.fill: must be a colour/],
  ['a fill that loads an image-set', c => { c.layers[0].style.fill = '-webkit-image-set("https://t.example/p.gif" 1x)'; }, /^layers\[0\]\.style\.fill/],
  ['a fill hiding url() behind an escape', c => { c.layers[0].style.fill = 'u\\72l(https://t.example/p.gif)'; }, /^layers\[0\]\.style\.fill/],
  ['a border colour with url()', c => { c.layers[0].style.borderColor = 'url(https://t.example/p.gif)'; }, /^layers\[0\]\.style\.borderColor/],
  ['a text colour with url()', c => { (c.layers[0].content as { style: { color: string } }).style.color = 'url(https://t.example/p.gif)'; }, /^layers\[0\]\.content\.style\.color/],
  ['a choice fill with url()', c => { c.layers = [card()]; (c.layers[0].content as { choice: { fill: string } }).choice.fill = 'url(https://t.example/p.gif)'; }, /^layers\[0\]\.content\.choice\.fill/],
  ['frame width 0', c => { c.frame.width = 0; }, /frame/],
  ['out <= in', c => { c.layers[0].timing = { in: 2, out: 2 }; }, /layers\[0\]\.timing/],
  ['negative in', c => { c.layers[0].timing = { in: -1, out: 2 }; }, /layers\[0\]\.timing/],
  ['duplicate layer ids', c => { c.layers.push({ ...c.layers[0] }); }, /layers\[1\]\.id/],
  ['unknown event binding', c => { c.layers[0].timing = { event: 'nope' }; }, /layers\[0\]\.timing/],
  ['shrink scale 0', c => { c.events = [{ ...shrink('s', 5, 6), scale: 0 }]; }, /events\[0\]\.scale/],
  ['shrink scale 1', c => { c.events = [{ ...shrink('s', 5, 6), scale: 1 }]; }, /events\[0\]\.scale/],
  ['shrink transition below 0', c => { c.events = [{ ...shrink('s', 5, 6), transition: -0.5 } as PlayerEvent]; }, /events\[0\]\.transition/],
  ['shrink transition over 2 s', c => { c.events = [{ ...shrink('s', 5, 6), transition: 2.5 } as PlayerEvent]; }, /events\[0\]\.transition/],
  ['shrink transition not a number', c => { c.events = [{ ...shrink('s', 5, 6), transition: '1' } as unknown as PlayerEvent]; }, /events\[0\]\.transition/],
  ['overlapping shrinks', c => { c.events = [shrink('a', 5, 6), shrink('b', 10, 2)]; }, /events\[1\]/],
  ['two extends', c => {
    c.events = [{ id: 'a', type: 'extend', by: 5, fallback: 'skip' }, { id: 'b', type: 'extend', by: 5, fallback: 'skip' }];
  }, /events\[1\]/],
  ['javascript: click url', c => { c.layers[0].click = { url: 'javascript:alert(1)' }; }, /click/],
  ['card with one choice', c => {
    const l = card(); if (l.content.kind === 'card') l.content.choices = ['A']; c.layers = [l];
  }, /choices/],
  ['card with an empty thank-you', c => { const l = card(); if (l.content.kind === 'card') l.content.thanks = ''; c.layers = [l]; }, /content\.thanks/],
  ['clickable card', c => { c.layers = [card({ click: {} })]; }, /click/],
  ['unknown content kind', c => { (c.layers[0].content as { kind: string }).kind = 'video'; }, /content/],
  ['unknown preset', c => { (c.layers[0] as { enter: string }).enter = 'spin'; }, /enter/],
  ['NaN in box', c => { c.layers[0].box.x = NaN; }, /box/],
  ['Infinity in box', c => { c.layers[0].box.width = Infinity; }, /box/],
  ...([[900, 100], [0, 400], [100], [100, NaN], ['100', '900']] as [number, number][]).map((weights): [string, (c: Creative) => void, RegExp] =>
    [`font weights ${weights}`, c => { c.fonts = [{ family: 'F', src: 'f.ttf', weights }]; }, /^fonts\[0\]\.weights: must be \[min, max\] with 1 ≤ min ≤ max ≤ 1000$/]),
];

describe('parseCreative bands', () => {
  const withBand = (timing: Layer['timing'], band: string, events: PlayerEvent[]) => {
    const c = fixture({ events });
    c.layers[0] = { ...c.layers[0], timing, band } as Layer;
    return c;
  };
  const pause: PlayerEvent = { id: 's', type: 'pause', at: 5, duration: 2, fallback: 'skip' };

  test('refuses a band that is not on a shrink', () => {
    const msg = 'layers[0].band: must be bound to a shrink';
    expect(() => parseCreative(withBand({ in: 1, out: 2 }, 'vertical', [shrink('s', 5, 6)]))).toThrow(msg);
    expect(() => parseCreative(withBand({ event: 's' }, 'vertical', [pause]))).toThrow(msg);
  });
  test('refuses a turned band: it fills its L', () => {
    const c = withBand({ event: 's' }, 'vertical', [shrink('s', 5, 6)]);
    c.layers[0].rotate = 10;
    expect(() => parseCreative(c)).toThrow(/rotate/);
  });
  test('accepts a corner band under any layout (it has no size unless the layout is corner)', () => {
    expect(() => parseCreative(withBand({ event: 's' }, 'corner', [shrink('s', 5, 6)]))).not.toThrow();
  });
  test('refuses an unknown band or layout', () => {
    expect(() => parseCreative(withBand({ event: 's' }, 'diagonal', [shrink('s', 5, 6)])))
      .toThrow('layers[0].band: must be one of vertical, horizontal, corner');
    expect(() => parseCreative(fixture({ events: [{ ...shrink('s', 5, 6), layout: 'x' } as unknown as PlayerEvent] })))
      .toThrow('events[0].layout: must be one of vertical, horizontal, corner');
  });
  test('accepts bands on a shrink', () => {
    const c = withBand({ event: 's' }, 'corner', [{ ...shrink('s', 5, 6), layout: 'corner' }]);
    expect(parseCreative(c)).toEqual(c);
  });
  test('accepts a layer in a band of its shrink', () => {
    const c = fixture({ events: [{ ...shrink('s', 5, 6), layout: 'corner' }] });
    c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', inBand: 'b', timing: { event: 's' } }];
    expect(() => parseCreative(c)).not.toThrow();
  });
  test.each([
    ['no such layer', (c: Creative) => { c.layers[1].inBand = 'zz'; }],
    ['not a band', (c: Creative) => { delete c.layers[0].band; }],
    ['another shrink', (c: Creative) => { c.layers[1].timing = { event: 't' }; }],
    ['on the timeline', (c: Creative) => { c.layers[1].timing = { in: 0, out: 1 }; }],
  ])('refuses inBand: %s', (_, f) => {
    const c = fixture({ events: [shrink('s', 5, 1), shrink('t', 8, 1)] });
    c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', inBand: 'b', timing: { event: 's' } }];
    f(c);
    expect(() => parseCreative(c)).toThrow('layers[1].inBand: must name a band bound to the same shrink');
  });
  test('refuses a band in a band', () => {
    const c = fixture({ events: [shrink('s', 5, 6)] });
    c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...c.layers[0], id: 'k', band: 'horizontal', inBand: 'b', timing: { event: 's' } }];
    expect(() => parseCreative(c)).toThrow('layers[1].inBand: a band cannot be in a band');
  });
  test('refuses a marquee in a band', () => {
    const c = fixture({ events: [shrink('s', 5, 6)] });
    c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...marquee({ id: 'm' }), inBand: 'b' }];
    expect(() => parseCreative(c)).toThrow('layers[1].inBand: a marquee cannot be in a band');
  });
});

test('a font may carry its weight range', () => {
  const c = fixture({ fonts: [{ family: 'F', src: 'f.ttf', weights: [100, 900] }] });
  expect(parseCreative(c)).toEqual(c);
});

test.each(cases)('rejects %s', (_name, mutate, path) => {
  const c = fixture();
  mutate(c);
  expect(() => parseCreative(c)).toThrow(CreativeError);
  expect(() => parseCreative(c)).toThrow(path);
});

test('rejects non-objects', () => {
  for (const v of [undefined, null, 'x', 1, []]) expect(() => parseCreative(v)).toThrow(CreativeError);
});

test('a shrink may carry a transition of 0 to 2 s; without one it jumps, as before', () => {
  for (const transition of [0, 0.5, 2]) {
    const c = fixture({ events: [{ ...shrink('s', 5, 6), transition } as PlayerEvent] });
    expect(parseCreative(JSON.parse(JSON.stringify(c))).events[0]).toMatchObject({ transition });
  }
  expect(parseCreative(fixture({ events: [shrink('s', 5, 6)] })).events[0]).not.toHaveProperty('transition');
});

test('events of different types may overlap', () => {
  const c = fixture({ events: [shrink('s', 5, 6), { id: 'p', type: 'pause', at: 6, duration: 3, fallback: 'skip' }] });
  expect(parseCreative(c)).toEqual(c);
});

test('a card with a skip label and a bound layer parse', () => {
  const c = fixture({ events: [{ id: 'p', type: 'pause', at: 6, duration: 3, fallback: 'skip' }] });
  const l = card({ timing: { event: 'p' } });
  if (l.content.kind === 'card') Object.assign(l.content, { skip: 'Skip', thanks: 'Thank you!' });
  c.layers.push(l);
  expect(parseCreative(c)).toEqual(c);
});

const marquee = (over: Partial<Layer> = {}): Layer => ({
  ...fixture().layers[0],
  id: 'm1',
  timing: { in: 0, out: 10 },
  content: { kind: 'marquee', text: 'Sale now on', style: { family: 'sans-serif', size: 16, weight: 400, color: '#000', align: 'left', lineHeight: 1.2 } },
  ...over,
});

test('a marquee parses', () => {
  const c = fixture();
  c.layers.push(marquee());
  expect(parseCreative(c)).toEqual(c);
});

test('rejects a marquee bound to an event', () => {
  const c = fixture({ events: [{ id: 'p', type: 'pause', at: 6, duration: 3, fallback: 'skip' }] });
  c.layers = [marquee({ timing: { event: 'p' } })];
  expect(() => parseCreative(c)).toThrow(CreativeError);
  expect(() => parseCreative(c)).toThrow(/^layers\[0\]\.timing: a marquee needs in\/out timing/);
});

test('rejects a marquee without a text style', () => {
  const c = fixture();
  c.layers = [marquee()];
  delete (c.layers[0].content as { style?: unknown }).style;
  expect(() => parseCreative(c)).toThrow(/content\.style/);
});

describe('a QR layer', () => {
  const qr = (content: Record<string, unknown> = {}, over: Partial<Layer> = {}): Creative => {
    const c = fixture();
    c.layers = [{ ...fixture().layers[0], content: { kind: 'qr', color: '#000000', background: '#ffffff', ...content } as Layer['content'], ...over }];
    return c;
  };
  test('parses, with or without its own click', () => {
    expect(parseCreative(qr())).toEqual(qr());
    expect(parseCreative(qr({}, { click: { url: 'https://brand.example/' } }))).toEqual(qr({}, { click: { url: 'https://brand.example/' } }));
  });
  test('needs a background', () => {
    const c = qr();
    delete (c.layers[0].content as { background?: unknown }).background;
    expect(() => parseCreative(c)).toThrow('layers[0].content.background: must be a string');
  });
  test('its colours are colours, not images', () => {
    expect(() => parseCreative(qr({ color: 'url(https://evil.example/x)' }))).toThrow('layers[0].content.color: must be a colour, not an image or a URL');
  });
});

describe('a scanned event', () => {
  const scanned = (duration: number, qr = 'q1') => ({ id: 'scan', type: 'scanned', duration, qr }) as PlayerEvent;
  const qr: Layer = { ...fixture().layers[0], id: 'q1', content: { kind: 'qr', color: '#000000', background: '#ffffff' } };
  const withQr = (...events: PlayerEvent[]) => fixture({ events, layers: [fixture().layers[0], qr] });

  test('parses, and a layer may be timed to it', () => {
    const c = withQr(scanned(5));
    c.layers[0] = { ...c.layers[0], timing: { event: 'scan' } };
    expect(parseCreative(c)).toEqual(c);
  });
  test('needs a positive duration', () => {
    expect(() => parseCreative(withQr(scanned(0)))).toThrow('events[0].duration');
  });
  test('belongs to a QR code: a member scan with nothing to scan never happens', () => {
    expect(() => parseCreative(withQr({ id: 'scan', type: 'scanned', duration: 5 } as PlayerEvent))).toThrow('events[0].qr');
    expect(() => parseCreative(withQr(scanned(5, 't1')))).toThrow('events[0].qr: must name a QR layer');
  });
  test('one per ad: a scan does not tell the screen which code was scanned', () => {
    expect(() => parseCreative(withQr(scanned(5), { ...scanned(5), id: 'scan2' }))).toThrow('events[1]: an ad has one member scan');
  });
  test('cannot own a band', () => {
    const c = withQr(scanned(5));
    c.layers[0] = { ...c.layers[0], timing: { event: 'scan' }, band: 'vertical' };
    expect(() => parseCreative(c)).toThrow('layers[0].band: must be bound to a shrink');
  });
});

describe('parseCreative orientation', () => {
  const qr = (id: string, over: Partial<Layer> = {}): Layer =>
    ({ ...fixture().layers[0], id, content: { kind: 'qr', color: '#000', background: '#fff' }, ...over });
  const scan = (id: string, q: string): PlayerEvent => ({ id, type: 'scanned', duration: 5, qr: q });

  test('refuses an unknown shape', () => {
    const c = fixture();
    (c.layers[0] as { orientation?: string }).orientation = 'sideways';
    expect(() => parseCreative(c)).toThrow('layers[0].orientation: must be one of landscape, portrait');
  });
  test('refuses a shape on what follows something', () => {
    const bound = fixture({ events: [shrink('s', 5, 6)] });
    bound.layers[0] = { ...bound.layers[0], timing: { event: 's' }, orientation: 'portrait' };
    expect(() => parseCreative(bound)).toThrow('layers[0].orientation: follows its event');
    const inBand = fixture({ events: [shrink('s', 5, 6)] });
    inBand.layers = [{ ...inBand.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...inBand.layers[0], id: 'k', inBand: 'b', timing: { in: 1, out: 2 }, orientation: 'portrait' }];
    expect(() => parseCreative(inBand)).toThrow('layers[1].orientation: follows its band');
    const scanned = fixture({ layers: [qr('q')], events: [{ ...scan('sc', 'q'), orientation: 'portrait' } as unknown as PlayerEvent] });
    expect(() => parseCreative(scanned)).toThrow('events[0].orientation: follows its QR code');
  });
  test('the same type may overlap when the two can never play together', () => {
    expect(() => parseCreative(fixture({ events: [{ ...shrink('a', 5, 6), orientation: 'landscape' }, { ...shrink('b', 6, 2), orientation: 'portrait' }] }))).not.toThrow();
    expect(() => parseCreative(fixture({ events: [{ ...shrink('a', 5, 6), orientation: 'landscape' }, shrink('b', 6, 2)] }))).toThrow('events[1]: overlaps events[0] of the same type');
  });
  test('one extend per shape', () => {
    const extend = (id: string, orientation?: 'landscape' | 'portrait'): PlayerEvent => ({ id, type: 'extend', by: 5, fallback: 'skip', ...(orientation && { orientation }) });
    expect(() => parseCreative(fixture({ events: [extend('a', 'landscape'), extend('b', 'portrait')] }))).not.toThrow();
    expect(() => parseCreative(fixture({ events: [extend('a'), extend('b', 'portrait')] }))).toThrow('only one extend event is allowed');
  });
  test('one member scan per shape', () => {
    const two = (a?: 'landscape' | 'portrait', b?: 'landscape' | 'portrait') =>
      fixture({ layers: [qr('q1', a && { orientation: a }), qr('q2', b && { orientation: b })], events: [scan('s1', 'q1'), scan('s2', 'q2')] });
    expect(() => parseCreative(two('landscape', 'portrait'))).not.toThrow();
    expect(() => parseCreative(two())).toThrow('an ad has one member scan');
  });
});

describe('parseCreative placement', () => {
  const qr = (id: string, over: Partial<Layer> = {}): Layer =>
    ({ ...fixture().layers[0], id, content: { kind: 'qr', color: '#000', background: '#fff' }, ...over });
  const scan = (id: string, q: string): PlayerEvent => ({ id, type: 'scanned', duration: 5, qr: q });
  const extend = (id: string, placement?: 'screen' | 'web'): PlayerEvent => ({ id, type: 'extend', by: 5, fallback: 'skip', ...(placement && { placement }) });

  test('refuses an unknown placement, and one on what follows something', () => {
    const c = fixture();
    (c.layers[0] as { placement?: string }).placement = 'kiosk';
    expect(() => parseCreative(c)).toThrow('layers[0].placement: must be one of screen, web');
    const bound = fixture({ events: [shrink('s', 5, 6)] });
    bound.layers[0] = { ...bound.layers[0], timing: { event: 's' }, placement: 'web' };
    expect(() => parseCreative(bound)).toThrow('layers[0].placement: follows its event');
    const inBand = fixture({ events: [shrink('s', 5, 6)] });
    inBand.layers = [{ ...inBand.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }, { ...inBand.layers[0], id: 'k', inBand: 'b', timing: { in: 1, out: 2 }, placement: 'web' }];
    expect(() => parseCreative(inBand)).toThrow('layers[1].placement: follows its band');
    const scanned = fixture({ layers: [qr('q')], events: [{ ...scan('sc', 'q'), placement: 'web' } as unknown as PlayerEvent] });
    expect(() => parseCreative(scanned)).toThrow('events[0].placement: follows its QR code');
  });
  test('one extend per placement', () => {
    expect(() => parseCreative(fixture({ events: [extend('a', 'screen'), extend('b', 'web')] }))).not.toThrow();
    expect(() => parseCreative(fixture({ events: [extend('a'), extend('b')] }))).toThrow('only one extend event is allowed');
  });
  test('overlapping pauses may be one per placement', () => {
    const pause = (id: string, at: number, placement: 'screen' | 'web'): PlayerEvent => ({ id, type: 'pause', at, duration: 4, fallback: 'skip', placement });
    expect(() => parseCreative(fixture({ events: [pause('a', 5, 'screen'), pause('b', 6, 'web')] }))).not.toThrow();
  });
  test('one member scan per placement', () => {
    const two = (a: 'screen' | 'web', b: 'screen' | 'web') =>
      fixture({ layers: [qr('q1', { placement: a }), qr('q2', { placement: b })], events: [scan('s1', 'q1'), scan('s2', 'q2')] });
    expect(() => parseCreative(two('screen', 'web'))).not.toThrow();
    expect(() => parseCreative(two('web', 'web'))).toThrow('an ad has one member scan');
  });
});

test('a slide or rise comes from a point and leaves toward one, each an offset in design px', () => {
  const at = (k: 'from' | 'to', v: unknown) => { const c = fixture(); (c.layers[0] as Record<string, unknown>)[k] = v; return () => parseCreative(c); };
  expect(at('from', { x: -300, y: 0 })).not.toThrow();
  for (const bad of [5, { x: 'far', y: 0 }, { x: 0 }]) expect(at('to', bad)).toThrow('layers[0].to');
});

test('a point dragged off the frame is pushed out until the layer is wholly hidden there', () => {
  const box = { x: 40, y: 20, width: 160, height: 40, h: 'start', v: 'start' } as const, f = { width: 640, height: 360 };
  expect(clearFrame(box, { x: 0, y: 20 }, f)).toEqual({ x: 0, y: 20 }); // in the frame: as dragged
  expect(clearFrame(box, { x: -130, y: 0 }, f)).toEqual({ x: -200, y: 0 }); // its center at -10: the right edge (200) must reach 0
  expect(clearFrame(box, { x: 600, y: 0 }, f)).toEqual({ x: 600, y: 0 }); // already wholly out
  expect(offFrame(box, { x: -200, y: 0 }, f)).toBe(true);
  expect(offFrame(box, { x: -199, y: 0 }, f)).toBe(false); // one px still shows
});

test('a layer’s enter and exit take its transition, 0.1–3 s; absent is 0.3 s', () => {
  const at = (transition: unknown) => { const c = fixture(); (c.layers[0] as Record<string, unknown>).transition = transition; return () => parseCreative(c); };
  expect(at(1.2)).not.toThrow();
  for (const bad of [0, 3.5, 'slow']) expect(at(bad)).toThrow('layers[0].transition');
});

describe('inBox', () => {
  /** Box `b`, and a text `t` in it. */
  const card = (over: Partial<Layer> = {}): Creative => {
    const c = fixture(), t = c.layers[0];
    c.layers = [{ ...t, id: 'b', content: { kind: 'box' } }, { ...t, id: 't', inBox: 'b', ...over }];
    return c;
  };
  const qr = { kind: 'qr' as const, color: '#000000', background: '#ffffff' };

  test('a text, image or QR code may be in a box', () => {
    expect(parseCreative(card()).layers[1].inBox).toBe('b');
    expect(parseCreative(card({ content: { kind: 'image', src: 'assets/a.png', fit: 'contain' } })).layers[1].inBox).toBe('b');
    expect(parseCreative(card({ content: qr, click: { url: 'https://q.example/' } })).layers[1].click).toEqual({ url: 'https://q.example/' });
  });

  test.each([
    ['no such layer', card({ inBox: 'nope' }), /^layers\[1\]\.inBox: must name a box/],
    ['not a box', (() => { const c = card(); c.layers[0] = { ...c.layers[0], content: fixture().layers[0].content }; return c; })(), /^layers\[1\]\.inBox: must name a box/],
    ['itself', card({ inBox: 't' }), /^layers\[1\]\.inBox: must name a box/],
    ['a box', card({ content: { kind: 'box' } }), /inBox: only text, an image, a QR code or a shape can be in a box/],
    ['a marquee', card({ content: { kind: 'marquee', text: 'x', style: (fixture().layers[0].content as Extract<Layer['content'], { kind: 'text' }>).style } }), /inBox: only text, an image, a QR code or a shape can be in a box/],
    ['in a band too', card({ inBand: 'b' }), /^layers\[1\]\.in(Band|Box): /],
    ['its own orientation', card({ orientation: 'portrait' }), /orientation: follows its box/],
    ['its own placement', card({ placement: 'web' }), /placement: follows its box/],
    ['a text with a click', card({ click: { url: 'https://x.example/' } }), /click: .*box/],
  ])('refused: %s', (_, c, message) => {
    expect(() => parseCreative(c)).toThrow(message);
  });

  test('refused: a box holding layers that is in a box itself', () => {
    const c = card(), t = c.layers[0];
    c.layers.push({ ...t, id: 'outer' });
    c.layers[0] = { ...c.layers[0], inBox: 'outer' };
    expect(() => parseCreative(c)).toThrow(/^layers\[0\]\.inBox: /);
  });

  test('no inBox anywhere: unchanged', () => {
    expect(parseCreative(fixture())).toEqual(fixture());
    expect('inBox' in parseCreative(fixture()).layers[0]).toBe(false);
  });
});

describe('throughL', () => {
  /** A shrink `s`, a pause `p`, and a text `t` seen through the shrink's L. */
  const seen = (over: Partial<Layer> = {}): Creative => {
    const c = fixture({ events: [shrink('s', 5, 6), { id: 'p', type: 'pause', at: 12, duration: 3, fallback: 'skip' }] });
    c.layers = [{ ...c.layers[0], id: 't', timing: { event: 's' }, throughL: true, ...over }];
    return c;
  };
  const text = fixture().layers[0];

  test('a layer bound to a shrink can be seen through its L', () => {
    expect(parseCreative(seen()).layers[0].throughL).toBe(true);
    expect(parseCreative(seen({ content: { kind: 'image', src: 'assets/a.png', fit: 'cover' } })).layers[0].throughL).toBe(true);
    const { throughL: _, ...plain } = parseCreative(seen()).layers[0];
    expect(parseCreative({ ...seen(), layers: [plain] }).layers[0]).toEqual(plain);
  });

  test.each([
    ['not true', seen({ throughL: false as unknown as true })],
    ['on the timeline', seen({ timing: { in: 0, out: 2 } })],
    ['bound to a pause', seen({ timing: { event: 'p' } })],
    ['a band', seen({ band: 'vertical' })],
    ['in a band', seen({ inBand: 'nope' })],
    ['in a box', { ...seen(), layers: [{ ...text, id: 'b', content: { kind: 'box' } }, { ...seen().layers[0], inBox: 'b' }] }],
    ['a marquee', seen({ content: { kind: 'marquee', text: 'x', style: (text.content as Extract<Layer['content'], { kind: 'text' }>).style } })],
    ['a question card', seen({ content: card().content })],
  ])('refused: %s', (_, c) => {
    expect(() => parseCreative(c as Creative)).toThrow(/throughL|inBand|inBox/);
  });
});

test('a shape: one of the five, dashed or not', () => {
  const c = (content: object) => ({ ...fixture(), events: [], layers: [{ ...fixture().layers[0], timing: { in: 0, out: 1 }, content }] });
  expect(() => parseCreative(c({ kind: 'shape', shape: 'star', dashed: true }))).not.toThrow();
  expect(() => parseCreative(c({ kind: 'shape', shape: 'heart' }))).toThrow(/content\.shape/);
  expect(() => parseCreative(c({ kind: 'shape', shape: 'line', dashed: false }))).toThrow(/content\.dashed: must be true/);
});

test('a text outline: a width of 0 or more and a colour, both optional', () => {
  const c = (over: object) => { const f = fixture(), l = f.layers[0]; return { ...f, layers: [{ ...l, content: { ...l.content, style: { ...(l.content as Extract<Layer['content'], { kind: 'text' }>).style, ...over } } }] }; };
  expect(() => parseCreative(c({ outlineWidth: 3, outlineColor: '#000000' }))).not.toThrow();
  expect(() => parseCreative(c({ outlineWidth: -1 }))).toThrow(/outlineWidth/);
  expect(() => parseCreative(c({ outlineColor: 'url(https://t.example/p.gif)' }))).toThrow(/outlineColor/);
});

test('a shadow: a size of 0 or more and a colour, both optional', () => {
  const c = (shadow: unknown, shadowColor = '#ffffff') => { const f = fixture(); return { ...f, layers: [{ ...f.layers[0], style: { shadow, shadowColor } }] }; };
  expect(() => parseCreative(c(8))).not.toThrow();
  expect(() => parseCreative(c(8, 'url(https://t.example/p.gif)'))).toThrow(/shadowColor/);
  expect(() => parseCreative(c(-1))).toThrow(/style\.shadow/);
  expect(() => parseCreative(c('8px'))).toThrow(/style\.shadow/);
});
