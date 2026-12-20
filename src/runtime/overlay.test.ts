// @vitest-environment happy-dom
import { mountOverlay, type OverlayOptions } from './overlay';
import { pair, type FakePlayerOptions } from '../protocol/fake-player';
import { fixture } from '../creative/fixture';
import type { Creative, Layer } from '../creative/creative';

beforeEach(() => {
  vi.useFakeTimers();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});
afterEach(() => vi.useRealTimers());
const flush = () => vi.advanceTimersByTimeAsync(0);

async function setup(creative: unknown, playerOpts: Partial<FakePlayerOptions> = {}, opts: Partial<OverlayOptions> = {}) {
  let p!: ReturnType<typeof pair>;
  const root = document.body.appendChild(document.createElement('div'));
  const overlay = mountOverlay({
    root,
    read: () => creative,
    connect: h => { p = pair({}, h, playerOpts); void p.session.start(); return p.session; },
    now: () => Date.now(),
    ...opts,
  });
  await flush();
  const sent = (type: string) => p.player.received.filter(m => m.type === `SIMID:${type}`);
  const layer = (id: string) => root.querySelector<HTMLElement>(`[data-layer="${id}"]`)!;
  return { player: p.player, root, overlay, sent, layer };
}

async function started(creative: Creative, playerOpts: Partial<FakePlayerOptions> = {}, opts: Partial<OverlayOptions> = {}, clickThruUrl?: string, adParameters = '{}') {
  const s = await setup(creative, playerOpts, opts);
  expect((await s.player.init(adParameters, clickThruUrl)).type).toBe('resolve');
  expect((await s.player.startCreative()).type).toBe('resolve');
  return s;
}

const card = (over: Partial<Layer> = {}): Layer => ({
  ...fixture().layers[0],
  id: 'c1',
  timing: { event: 'p' },
  content: {
    kind: 'card', question: 'Q?', choices: ['A', 'B'],
    text: { family: 'sans-serif', size: 16, weight: 400, color: '#000', align: 'left', lineHeight: 1.2 },
    choice: { fill: '#eee', color: '#000', radius: 4 },
  },
  ...over,
});
const withPause = () => fixture({ events: [{ id: 'p', type: 'pause', at: 1, duration: 8, fallback: 'showAnyway' }], layers: [card()] });

test('scanned() shows the scanned layers for their duration', async () => {
  const c = fixture({ events: [{ id: 's', type: 'scanned', duration: 5, qr: 'q1' }] });
  c.layers.push({ ...fixture().layers[0], id: 'q1', content: { kind: 'qr', color: '#000000', background: '#ffffff' } });
  c.layers[0] = { ...c.layers[0], timing: { event: 's' } };
  const { overlay, layer } = await started(c);
  await vi.advanceTimersByTimeAsync(100);
  expect(layer('t1').dataset.phase).toBe('before');
  overlay.scanned();
  await vi.advanceTimersByTimeAsync(100);
  expect(layer('t1').dataset.phase).toBe('on');
  await vi.advanceTimersByTimeAsync(5000);
  expect(layer('t1').dataset.phase).toBe('after');
});

test('invalid creative rejects init and renders nothing', async () => {
  const { player, root } = await setup({});
  expect((await player.init('{}')).type).toBe('reject');
  expect(root.innerHTML).toBe('');
});

test('bad JSON rejects init', async () => {
  const { player, root } = await setup(undefined, {}, { read: () => JSON.parse('{oops') });
  expect((await player.init('{}')).type).toBe('reject');
  expect(root.innerHTML).toBe('');
});

test('time updates drive visibility', async () => {
  const { player, layer } = await started(fixture());
  expect(layer('t1').dataset.phase).toBe('before');
  player.notify('Media:timeupdate', { currentTime: 1.5 });
  await flush();
  expect(layer('t1').dataset.phase).toBe('on');
  player.notify('Media:timeupdate', { currentTime: 2.1 });
  await flush();
  expect(layer('t1').dataset.phase).toBe('after');
});

test('refusing player: skip-fallback layers never show', async () => {
  const c = fixture({ events: [{ id: 's', type: 'shrink', at: 1, duration: 3, scale: 0.6, corner: 'top-right', fallback: 'skip' }] });
  c.layers.push({ ...c.layers[0], id: 'side', timing: { event: 's' } });
  const { player, layer } = await started(c);
  player.refuseAll = true;
  const seen = new Set<string>();
  for (let t = 0; t <= 6; t += 0.25) {
    player.notify('Media:timeupdate', { currentTime: t });
    await vi.advanceTimersByTimeAsync(250);
    seen.add(layer('side').dataset.phase!);
  }
  expect(seen.has('on')).toBe(false);
  expect(seen.has('after')).toBe(true);
});

describe('placement', () => {
  const both = () => {
    const c = fixture();
    c.layers = [{ ...c.layers[0], id: 'w', placement: 'web' }, { ...c.layers[0], id: 's', placement: 'screen' }];
    return c;
  };
  const drawn = async (navigationSupport: 'adHandles' | 'notSupported') => {
    const { layer } = await started(both(), { env: { navigationSupport } });
    return ['w', 's'].filter(id => layer(id));
  };
  test('a player that cannot open links gets the screen layers', async () => expect(await drawn('notSupported')).toEqual(['s']));
  test('a player that can gets the web layers', async () => expect(await drawn('adHandles')).toEqual(['w']));
});

describe('click', () => {
  const clickable = (url?: string) => {
    const c = fixture();
    c.layers[0].click = url ? { url } : {};
    return c;
  };
  async function clickAt(c: Creative, navigationSupport: 'playerHandles' | 'adHandles' | 'notSupported', clickThruUrl?: string, adParameters?: string) {
    const opened: string[] = [];
    const s = await started(c, { env: { navigationSupport } }, { openWindow: u => opened.push(u) }, clickThruUrl, adParameters);
    s.player.notify('Media:timeupdate', { currentTime: 1.5 });
    await flush();
    s.layer('t1').click();
    await flush();
    return { opened, clicks: s.sent('Creative:clickThru').map(m => m.args) };
  }

  test('playerHandles: the player navigates', async () => {
    const r = await clickAt(clickable(), 'playerHandles', 'https://vast.example/');
    expect(r.opened).toEqual([]);
    expect(r.clicks).toEqual([expect.objectContaining({ playerHandles: true, url: 'https://vast.example/' })]);
  });

  test('adHandles: open once, then tell the player', async () => {
    const r = await clickAt(clickable(), 'adHandles', 'https://vast.example/');
    expect(r.opened).toEqual(['https://vast.example/']);
    expect(r.clicks).toEqual([expect.objectContaining({ playerHandles: false, url: 'https://vast.example/' })]);
  });

  test('notSupported: nothing', async () => {
    const r = await clickAt(clickable(), 'notSupported', 'https://vast.example/');
    expect(r).toEqual({ opened: [], clicks: [] });
  });

  test('a QR layer with no click sends the click-through; its own url wins', async () => {
    const qr = (click?: { url: string }) => {
      const c = fixture();
      c.layers[0].content = { kind: 'qr', color: '#000000', background: '#ffffff' };
      if (click) c.layers[0].click = click;
      return c;
    };
    const a = await clickAt(qr(), 'playerHandles', 'https://brand.example/?c=osaka');
    expect(a.clicks).toEqual([expect.objectContaining({ url: 'https://brand.example/?c=osaka' })]);
    const b = await clickAt(qr({ url: 'https://layer.example/' }), 'playerHandles', 'https://brand.example/?c=osaka');
    expect(b.clicks).toEqual([expect.objectContaining({ url: 'https://layer.example/' })]);
  });

  test("AdParameters' qr wins on a QR layer, and only there", async () => {
    const params = '{"qr":"https://shop.example/scan"}';
    const qr = fixture();
    qr.layers[0] = { ...qr.layers[0], content: { kind: 'qr', color: '#000000', background: '#ffffff' }, click: { url: 'https://layer.example/' } };
    const a = await clickAt(qr, 'playerHandles', 'https://brand.example/', params);
    expect(a.clicks).toEqual([expect.objectContaining({ url: 'https://shop.example/scan' })]);
    const b = await clickAt(clickable('https://layer.example/'), 'playerHandles', 'https://brand.example/', params);
    expect(b.clicks).toEqual([expect.objectContaining({ url: 'https://layer.example/' })]);
  });

  test("AdParameters' click wins on any other clickable layer", async () => {
    const r = await clickAt(clickable('https://layer.example/'), 'playerHandles', 'https://brand.example/', '{"click":"https://shop.example/tap"}');
    expect(r.clicks).toEqual([expect.objectContaining({ url: 'https://shop.example/tap' })]);
  });

  test("a layer's own url wins", async () => {
    const r = await clickAt(clickable('https://layer.example/'), 'playerHandles', 'https://vast.example/');
    expect(r.clicks).toEqual([expect.objectContaining({ url: 'https://layer.example/' })]);
  });

  test('no url anywhere: nothing', async () => {
    const r = await clickAt(clickable(), 'playerHandles');
    expect(r.clicks).toEqual([]);
  });
});

test('answering a pause-bound card resumes and logs only ids', async () => {
  const { player, layer, sent } = await started(withPause());
  player.notify('Media:timeupdate', { currentTime: 1 });
  await flush();
  expect(sent('Creative:requestPause')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(100);
  expect(layer('c1').dataset.phase).toBe('on');
  layer('c1').querySelector('button')!.click();
  await flush();
  expect(sent('Creative:requestPlay')).toHaveLength(1);
  expect(sent('Creative:log').map(m => m.args.message)).toEqual(['answer c1 0']);
  expect(layer('c1').dataset.phase).toBe('after');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent('Creative:requestPlay')).toHaveLength(1);
});

describe('a card with a thank-you', () => {
  const thanked = () => {
    const c = withPause();
    Object.assign(c.layers[0].content, { thanks: 'Thank you!', skip: 'Skip' });
    return c;
  };

  test('an answer shows it for 2 s, the video still paused; then the card goes and the video plays', async () => {
    const { player, layer, sent } = await started(thanked());
    player.notify('Media:timeupdate', { currentTime: 1 });
    await vi.advanceTimersByTimeAsync(100);
    layer('c1').querySelector('button')!.click();
    await flush();
    expect(sent('Creative:log').map(m => m.args.message)).toEqual(['answer c1 0']); // recorded at once
    expect(layer('c1').dataset.phase).toBe('on');
    expect(layer('c1').querySelector('[data-thanks]')).not.toBeNull();
    expect(sent('Creative:requestPlay')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1900);
    expect(sent('Creative:requestPlay')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(layer('c1').dataset.phase).toBe('after');
    expect(sent('Creative:requestPlay')).toHaveLength(1);
    expect(sent('Creative:log')).toHaveLength(1);
  });

  test('skip goes at once, without the thank-you', async () => {
    const { player, layer, sent } = await started(thanked());
    player.notify('Media:timeupdate', { currentTime: 1 });
    await vi.advanceTimersByTimeAsync(100);
    [...layer('c1').querySelectorAll('button')].at(-1)!.click();
    await flush();
    expect(layer('c1').dataset.phase).toBe('after');
    expect(layer('c1').querySelector('[data-thanks]')).toBeNull();
    expect(sent('Creative:requestPlay')).toHaveLength(1);
  });

  test('the ad ending during the thank-you sends nothing after', async () => {
    const { player, sent } = await started(thanked());
    player.notify('Media:timeupdate', { currentTime: 1 });
    await vi.advanceTimersByTimeAsync(100);
    document.querySelector<HTMLElement>('[data-layer="c1"] button')!.click();
    await flush();
    await player.stop();
    const n = player.received.length;
    await vi.advanceTimersByTimeAsync(3000);
    expect(player.received.slice(n).filter(m => m.type === 'SIMID:Creative:requestPlay')).toHaveLength(0);
    expect(sent('Creative:requestPlay')).toHaveLength(0);
  });
});

test('durationchange feeds extend', async () => {
  const c = fixture({ events: [{ id: 'x', type: 'extend', by: 5, fallback: 'skip' }] });
  const { player, sent } = await started(c);
  player.notify('Media:durationchange', { duration: 115.3 });
  player.notify('Media:timeupdate', { currentTime: 0.1 });
  await flush();
  expect(sent('Creative:requestChangeAdDuration').map(m => m.args.duration)).toEqual([120.3]);
});

test('extend fired before durationchange re-requests with the real duration', async () => {
  const c = fixture({ events: [{ id: 'x', type: 'extend', by: 5, fallback: 'skip' }] });
  const { player, sent } = await started(c);
  player.notify('Media:timeupdate', { currentTime: 0.1 });
  await flush();
  player.notify('Media:durationchange', { duration: 0 });
  player.notify('Media:durationchange', { duration: 37 });
  await flush();
  expect(sent('Creative:requestChangeAdDuration').map(m => m.args.duration)).toEqual([35, 42]);
});

test('ad stopped mid-pause', async () => {
  const { player, root } = await started(withPause());
  player.notify('Media:timeupdate', { currentTime: 1 });
  await vi.advanceTimersByTimeAsync(100);
  expect((await player.stop()).type).toBe('resolve');
  expect(root.innerHTML).toBe('');
  const count = player.received.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(player.received).toHaveLength(count);
});

describe('skip button', () => {
  async function skippable(skippableState: 'adHandles' | 'playerHandles' | 'notSkippable', adParameters = '{"skipOffset":5}') {
    const s = await setup(fixture(), { env: { skippableState } });
    expect((await s.player.init(adParameters)).type).toBe('resolve');
    expect((await s.player.startCreative()).type).toBe('resolve');
    const at = async (t: number) => { s.player.notify('Media:timeupdate', { currentTime: t }); await flush(); };
    const button = () => s.root.querySelector<HTMLButtonElement>('[data-cuelay-skip]');
    return { ...s, at, button };
  }

  test('adHandles: counts down, then skips', async () => {
    const { at, button, sent, player, root } = await skippable('adHandles');
    await at(3.2);
    expect(button()!.textContent).toBe('Skip in 2');
    expect(button()!.disabled).toBe(true);
    button()!.click();
    await flush();
    expect(sent('Creative:requestSkip')).toHaveLength(0);
    await at(5);
    expect(button()!.textContent).toBe('Skip ›');
    expect(button()!.disabled).toBe(false);
    button()!.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(sent('Creative:requestSkip')).toHaveLength(1);
    expect(player.received.some(m => m.type === 'resolve')).toBe(true);
    expect(root.innerHTML).toBe(''); // the fake player follows a granted skip with Player:adSkipped
  });

  test('default offset is 5 s', async () => {
    const { at, button } = await skippable('adHandles', 'not json');
    await at(4.9);
    expect(button()!.disabled).toBe(true);
    await at(5);
    expect(button()!.disabled).toBe(false);
  });

  test.each(['playerHandles', 'notSkippable'] as const)('no skip button when %s', async state => {
    const { at, button } = await skippable(state);
    await at(10);
    expect(button()).toBeNull();
  });
});

test('a band follows the granted resize', async () => {
  const c = fixture({ events: [{ id: 's', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' }] });
  c.layers = [{ ...c.layers[0], id: 'b', band: 'vertical', timing: { event: 's' } }];
  const { player, layer } = await started(c);
  expect(layer('b').style.width).toBe('0%');
  player.notify('Media:timeupdate', { currentTime: 1.5 });
  await flush();
  expect(layer('b').style.width).not.toBe('0%');
});

test("the tag's variables fill the overlay's text", async () => {
  const base = fixture().layers[0];
  const c = fixture({ layers: [{ ...base, timing: { in: 0, out: 5 }, content: { ...base.content, text: 'Now {price}' } as Layer['content'] }] });
  const s = await setup(c);
  expect((await s.player.init('{"vars":{"price":"<i>¥980</i>"}}')).type).toBe('resolve');
  expect(s.root.textContent).toContain('Now <i>¥980</i>');
  expect(s.root.querySelector('i')).toBeNull();
  const plain = await setup(c);
  expect((await plain.player.init('{}')).type).toBe('resolve');
  expect(plain.root.textContent).toContain('Now {price}');
});

describe('the player shape, at start', () => {
  const twoShapes = () => {
    const c = fixture();
    c.layers = [{ ...c.layers[0], id: 'wide', timing: { in: 0, out: 30 }, orientation: 'landscape' }, { ...c.layers[0], id: 'tall', timing: { in: 0, out: 30 }, orientation: 'portrait' }];
    return c;
  };
  const drawn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-layer]')].map(e => e.dataset.layer);
  const env = (width: number, height: number) => ({ env: { videoDimensions: { x: 0, y: 0, width, height } } }) as Partial<FakePlayerOptions>;

  test('a portrait player gets the portrait ad', async () => {
    expect(drawn((await started(twoShapes(), env(360, 640))).root)).toEqual(['tall']);
  });
  test('a landscape player gets the landscape ad', async () => {
    expect(drawn((await started(twoShapes())).root)).toEqual(['wide']);
  });
  test('a player that reports no size is landscape', async () => {
    expect(drawn((await started(twoShapes(), env(0, 0))).root)).toEqual(['wide']);
  });
});

describe('the answer link', () => {
  const LINK = 'https://x/a?card={card}&choice={choice}';
  const thanked = () => {
    const c = withPause();
    Object.assign(c.layers[0].content, { thanks: 'Thank you!', skip: 'Skip' });
    return c;
  };
  /** Started with `adParameters`, the card showing; `sent` are the links loaded. */
  async function showing(adParameters: string, opts: Partial<OverlayOptions> = {}) {
    const links: string[] = [];
    const s = await setup(thanked(), {}, { send: url => { links.push(url); }, ...opts });
    expect((await s.player.init(adParameters)).type).toBe('resolve');
    expect((await s.player.startCreative()).type).toBe('resolve');
    s.player.notify('Media:timeupdate', { currentTime: 1 });
    await vi.advanceTimersByTimeAsync(100);
    const buttons = () => [...s.layer('c1').querySelectorAll('button')];
    const logs = () => s.sent('Creative:log').map(m => m.args.message);
    return { ...s, links, buttons, logs };
  }

  test('an answer loads the filled link once, whatever is clicked after; the log line stays', async () => {
    const { links, buttons, logs } = await showing(JSON.stringify({ answers: LINK }));
    const [first, , skip] = buttons();
    first.click();
    first.click();
    skip.click();
    await flush();
    expect(links).toEqual(['https://x/a?card=c1&choice=1']);
    expect(logs()).toEqual(['answer c1 0']);
  });

  test('a skip loads the link with skip', async () => {
    const { links, buttons } = await showing(JSON.stringify({ answers: LINK }));
    buttons().at(-1)!.click();
    await flush();
    expect(links).toEqual(['https://x/a?card=c1&choice=skip']);
  });

  test('a link the ad cannot use is logged at init, and nothing is loaded', async () => {
    const { links, buttons, logs } = await showing(JSON.stringify({ answers: 'http://192.168.1.5:8141/a/b?choice={choice}' }));
    expect(logs()).toEqual(['answer link ignored: must be https (http only for localhost)']);
    buttons()[0].click();
    await flush();
    expect(links).toEqual([]);
  });

  test('no answer link: nothing is loaded', async () => {
    const { links, buttons } = await showing('{}');
    buttons()[0].click();
    await flush();
    expect(links).toEqual([]);
  });

  test('an unanswered card sends nothing', async () => {
    const { links } = await showing(JSON.stringify({ answers: LINK }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(links).toEqual([]);
  });

  test('a failed request is logged, and the thank-you and the pause carry on', async () => {
    const { buttons, logs, sent, layer } = await showing(JSON.stringify({ answers: LINK }), { send: () => Promise.reject(new Error('offline')) });
    buttons()[0].click();
    await flush();
    expect(logs()).toContain('answer link failed: offline');
    expect(layer('c1').querySelector('[data-thanks]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(layer('c1').dataset.phase).toBe('after');
    expect(sent('Creative:requestPlay')).toHaveLength(1);
  });

  test('a send that throws at once is logged too', async () => {
    const { buttons, logs, sent } = await showing(JSON.stringify({ answers: LINK }), { send: () => { throw new Error('blocked'); } });
    buttons()[0].click();
    await flush();
    expect(logs()).toContain('answer link failed: blocked');
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent('Creative:requestPlay')).toHaveLength(1);
  });

  test('the answer link is a cors GET without cookies', async () => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(null)));
    vi.stubGlobal('fetch', fetch);
    try {
      const { buttons } = await showing(JSON.stringify({ answers: LINK }), { send: undefined });
      buttons()[0].click();
      await flush();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[0][0]).toBe('https://x/a?card=c1&choice=1');
      expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', keepalive: true, cache: 'no-store' });
      expect(fetch.mock.calls[0][1]?.mode ?? 'cors').toBe('cors');
      expect(fetch.mock.calls[0][1]?.method ?? 'GET').toBe('GET');
    } finally { vi.unstubAllGlobals(); }
  });
});

test('a layer on from the first frame waits in its enter pose until the ad starts, so its entrance is seen', async () => {
  const c = fixture();
  c.layers[0] = { ...c.layers[0], timing: { in: 0, out: c.duration } };
  const { player, layer } = await setup(c);
  expect((await player.init('{}')).type).toBe('resolve');
  expect(layer('t1').dataset.phase).toBe('before');
  expect((await player.startCreative()).type).toBe('resolve');
  await vi.advanceTimersByTimeAsync(100);
  expect(layer('t1').dataset.phase).toBe('on');
});
