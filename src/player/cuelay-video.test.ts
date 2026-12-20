// @vitest-environment happy-dom
import { fixture } from '../creative/fixture';
import type { Ad } from './slot';
import './cuelay-video';

// The player the element drives, with its grants capturable: a creative's own skip or stop is hard to provoke in the DOM.
const grants = vi.hoisted(() => ({ granted: undefined as undefined | ((type: string, args: Record<string, unknown>) => void) }));
vi.mock('../protocol/fake-player', async importOriginal => {
  const m = await importOriginal<typeof import('../protocol/fake-player')>();
  return { ...m, FakePlayer: class extends m.FakePlayer {
    constructor(o: ConstructorParameters<typeof m.FakePlayer>[0]) { super(o); grants.granted = o.onGranted as typeof grants.granted; }
  } };
});

/** IntersectionObserver as a screen sees it: everything observed is fully in view. `live` counts observers
 *  observing, so a leak shows. */
let live = 0;
class InView {
  private on = false;
  constructor(private cb: (e: { intersectionRatio: number }[]) => void) {}
  observe(): void { if (!this.on) { this.on = true; live++; } queueMicrotask(() => this.cb([{ intersectionRatio: 1 }])); }
  disconnect(): void { if (this.on) { this.on = false; live--; } }
}

const ad = (name: string): Ad => ({ booking: name, videoUrl: `https://cdn.example/${name}.mp4`, creative: fixture(), adParameters: '{}' });
type El = HTMLElement & { playlist: Ad[] | undefined };
const lines: string[] = [];
let el: El;
const video = () => el.shadowRoot!.querySelector('video')!;
const playing = () => video()?.getAttribute('src');
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IntersectionObserver', InView);
  vi.spyOn(navigator, 'sendBeacon').mockReturnValue(true); // happy-dom would send it
  live = 0;
  lines.length = 0;
  document.body.innerHTML = '';
  el = document.createElement('cuelay-video') as El;
  el.addEventListener('cuelay', e => lines.push((e as CustomEvent<string>).detail));
});
afterEach(() => { el.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test('a playlist plays each ad to its end, then the next, round and round', async () => {
  el.playlist = [ad('a'), ad('b')];
  document.body.append(el);
  await flush();
  const order = [playing()];
  for (let i = 0; i < 3; i++) {
    video().dispatchEvent(new Event('ended'));
    await flush();
    order.push(playing());
  }
  expect(order).toEqual(['a', 'b', 'a', 'b'].map(n => `https://cdn.example/${n}.mp4`));
  expect(live).toBe(1);
});

describe('a playlist asks the page for each ad’s files at its turn', () => {
  type Local = El & { localize: ((a: Ad) => Promise<Ad>) | undefined };
  test('it plays what the page gives', async () => {
    (el as Local).localize = async a => ({ ...a, videoUrl: `blob:${a.booking}` });
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    expect(playing()).toBe('blob:a');
  });
  test('when the page fails, the ad as it came', async () => {
    (el as Local).localize = async () => { throw new Error('no cache'); };
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    expect(playing()).toBe('https://cdn.example/a.mp4');
  });
  test('again on every turn, so a file saved mid-loop is used from its next turn', async () => {
    let n = 0;
    (el as Local).localize = async a => ({ ...a, videoUrl: `blob:${++n}` });
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    video().dispatchEvent(new Event('ended'));
    await flush();
    expect(n).toBe(2);
    expect(playing()).toBe('blob:2');
  });
});

test('a playlist is a store screen, which has no links: it draws the screen layers, a slot the web ones', async () => {
  const c = fixture();
  c.layers = [{ ...c.layers[0], id: 'w', placement: 'web' }, { ...c.layers[0], id: 's', placement: 'screen' }];
  const drawn = () => ['w', 's'].filter(id => el.shadowRoot!.querySelector(`[data-layer="${id}"]`));
  el.playlist = [{ ...ad('a'), creative: c }];
  document.body.append(el);
  await flush();
  expect(drawn()).toEqual(['s']);
  el.remove();
  el = document.createElement('cuelay-video') as El;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ slot: 's', ads: [{ booking: 'a', video: 'https://cdn.example/a.mp4', adParameters: '{}', creative: c }] }))));
  el.setAttribute('slot', 'https://slots.example/slot/s');
  document.body.append(el);
  await flush();
  expect(drawn()).toEqual(['w']);
});

test("a page slot's Replay plays the same ad again, not another of the slot's", async () => {
  const raw = (n: string) => ({ booking: n, video: `https://cdn.example/${n}.mp4`, adParameters: '{}', creative: fixture() });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ slot: 's', ads: [raw('a'), raw('b')] }))));
  vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.99);
  el.setAttribute('slot', 'https://slots.example/slot/s');
  document.body.append(el);
  await flush();
  expect(playing()).toBe('https://cdn.example/a.mp4');
  video().dispatchEvent(new Event('ended'));
  await flush();
  el.shadowRoot!.querySelector<HTMLButtonElement>('.replay')!.click();
  await flush();
  expect(playing()).toBe('https://cdn.example/a.mp4');
});

test("a page slot with nothing booked plays the owner's whole reel, round and round, with its web layers", async () => {
  const c = fixture();
  c.layers = [{ ...c.layers[0], id: 'w', placement: 'web' }, { ...c.layers[0], id: 's', placement: 'screen' }];
  const raw = (n: string) => ({ video: `https://cdn.example/${n}.mp4`, adParameters: '{}', creative: c });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ slot: 's', ads: [raw('a'), raw('b')] }))));
  el.setAttribute('slot', 'https://slots.example/slot/s');
  document.body.append(el);
  await flush();
  const order = [playing()];
  for (let i = 0; i < 3; i++) {
    video().dispatchEvent(new Event('ended'));
    await flush();
    order.push(playing());
  }
  expect(order).toEqual(['a', 'b', 'a', 'b'].map(n => `https://cdn.example/${n}.mp4`));
  expect(el.shadowRoot!.querySelector('.replay')).toBeNull();
  expect(['w', 's'].filter(id => el.shadowRoot!.querySelector(`[data-layer="${id}"]`))).toEqual(['w']);
  expect(live).toBe(1);
});

test('an ad skipped while it mounts leaves no observer behind', async () => {
  let once = true;
  el.addEventListener('cuelay', e => {
    // the video fails just as the ad finishes mounting
    if (once && (e as CustomEvent<string>).detail === 'loaded') { once = false; video().dispatchEvent(new Event('error')); }
  });
  el.playlist = [ad('a'), ad('b')];
  document.body.append(el);
  await flush();
  await vi.advanceTimersByTimeAsync(1000);
  expect(playing()).toBe('https://cdn.example/b.mp4');
  expect(lines.filter(l => l.startsWith('ad skipped'))).toEqual(['ad skipped: the video did not load']);
  expect(live).toBe(1);
});

test('a video that stops moving is skipped, so the loop goes on', async () => {
  el.playlist = [ad('a'), ad('b')];
  document.body.append(el);
  await flush();
  await vi.advanceTimersByTimeAsync(14_000);
  expect(playing()).toBe('https://cdn.example/a.mp4'); // a slow start is not a stall
  await vi.advanceTimersByTimeAsync(2_000);
  expect(lines).toContain('ad skipped: the video stalled');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(playing()).toBe('https://cdn.example/b.mp4');
});

describe("the view goes to the ad's views link", () => {
  const VIEWS = 'https://e.test/v/b1';
  /** fetch's calls to the views link: the slot JSON's own fetch is not one. */
  let viewCalls: (RequestInit | undefined)[] = [];
  const stubFetch = (slot?: unknown) => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) === VIEWS) { viewCalls.push(init); return new Response(null, { status: 204 }); }
    return new Response(JSON.stringify(slot));
  }));
  beforeEach(() => { viewCalls = []; });

  test('a page slot sends its view there once, without cookies', async () => {
    const raw = { booking: 'b1', video: 'https://cdn.example/a.mp4', adParameters: '{}', creative: fixture(), views: VIEWS };
    stubFetch({ slot: 's', ads: [raw] });
    el.setAttribute('slot', 'https://slots.example/slot/s');
    document.body.append(el);
    await flush();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(viewCalls).toEqual([]); // not yet a view
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lines).toContain('view');
    expect(viewCalls).toHaveLength(1);
    expect(viewCalls[0]).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true });
    expect(viewCalls[0]?.mode ?? 'cors').toBe('cors'); // cors, so the page's Origin always goes
  });

  test("a screen loop's view does not", async () => {
    stubFetch();
    el.playlist = [{ ...ad('b1'), views: VIEWS }];
    document.body.append(el);
    await flush();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(lines).toContain('view');
    expect(viewCalls).toEqual([]);
  });
});

test('dev pixels are sent only with a pixels attribute', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  expect(lines).toContain('loaded');
  expect(navigator.sendBeacon).not.toHaveBeenCalled();
  el.remove();
  el = document.createElement('cuelay-video') as El;
  el.addEventListener('cuelay', e => lines.push((e as CustomEvent<string>).detail));
  el.setAttribute('pixels', '');
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  expect(navigator.sendBeacon).toHaveBeenCalled();
});

test('cuelay-video plays src', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  expect(playing()).toBe('https://cdn.example/ads/x/cafe.mp4');
});

test('a video with no sound is not offered sound: the badge shows once the browser reports an audio track', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  const badge = () => el.shadowRoot!.querySelector('.sound');
  const loaded = (audio: object) => { Object.assign(video(), audio); video().dispatchEvent(new Event('loadeddata')); };
  loaded({ webkitAudioDecodedByteCount: 0 }); // Chrome: a slide show's video, which has no audio track
  expect(badge()).toBeNull();
  loaded({ webkitAudioDecodedByteCount: undefined, mozHasAudio: false }); // Firefox
  expect(badge()).toBeNull();
  loaded({ mozHasAudio: undefined, audioTracks: { length: 0 } }); // Safari
  expect(badge()).toBeNull();
  Object.assign(video(), { audioTracks: undefined, webkitAudioDecodedByteCount: 2482 });
  video().dispatchEvent(new Event('timeupdate')); // sound that decoded only after the first frame
  expect(badge()!.textContent).toBe('🔇 Tap for sound');
});

test('a browser that does not say whether a video has sound still offers it', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  video().dispatchEvent(new Event('loadeddata'));
  expect(el.shadowRoot!.querySelector('.sound')).not.toBeNull();
});

test('the sound button turns sound on, then off again, and says which tap does what', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
  el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
  document.body.append(el);
  await flush();
  video().dispatchEvent(new Event('loadeddata'));
  const badge = () => el.shadowRoot!.querySelector<HTMLButtonElement>('.sound')!;
  badge().click();
  expect([video().muted, badge().textContent, lines.at(-1)]).toEqual([false, '🔊 Tap to mute', 'unmute']);
  badge().click();
  expect([video().muted, badge().textContent, lines.at(-1)]).toEqual([true, '🔇 Tap for sound', 'mute']);
  video().dispatchEvent(new Event('timeupdate')); // offered again: still the one button
  expect(el.shadowRoot!.querySelectorAll('.sound')).toHaveLength(1);
});

describe('play events', () => {
  type Ev = { play: string; event: string; index?: number; booking?: string; position?: number; reason?: string };
  let evs: Ev[] = [];
  const names = () => evs.map(e => e.event);
  const setTime = (t: number, duration = 30) => {
    Object.defineProperty(video(), 'duration', { value: duration, configurable: true });
    Object.defineProperty(video(), 'currentTime', { value: t, configurable: true });
    video().dispatchEvent(new Event('timeupdate'));
  };
  const hidden = (v: 'visible' | 'hidden') => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(v);
  // The first presented frame, driven by hand; `playing` stands in when the browser has no frame callback.
  const proto = HTMLVideoElement.prototype as unknown as { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };
  let frame: () => void = () => {};
  const firstFrame = () => frame();
  beforeEach(() => {
    proto.requestVideoFrameCallback = cb => { frame = cb; return 1; };
    proto.cancelVideoFrameCallback = () => { frame = () => {}; };
    evs = [];
    el.addEventListener('cuelay-play', e => evs.push((e as CustomEvent<Ev>).detail));
  });

  test('a loop mount raises attempt with its index, then impression on the first frame, one play id throughout', async () => {
    el.playlist = [ad('a'), ad('b')];
    document.body.append(el);
    await flush();
    expect(evs[0]).toMatchObject({ event: 'attempt', index: 0, booking: 'a' });
    firstFrame();
    firstFrame();
    expect(names()).toEqual(['attempt', 'impression']);
    setTime(16);
    setTime(17);
    expect(names()).toEqual(['attempt', 'impression', 'q25', 'q50']);
    setTime(24);
    video().dispatchEvent(new Event('ended'));
    video().dispatchEvent(new Event('ended'));
    expect(names()).toEqual(['attempt', 'impression', 'q25', 'q50', 'q75', 'progress', 'complete']);
    expect(new Set(evs.map(e => e.play)).size).toBe(1);
    await flush();
    expect(evs.at(-1)).toMatchObject({ event: 'attempt', index: 1 });
    expect(evs.at(-1)!.play).not.toBe(evs[0].play);
  });

  test('without a frame callback, playing is the first frame', async () => {
    delete proto.requestVideoFrameCallback;
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    video().dispatchEvent(new Event('playing'));
    video().dispatchEvent(new Event('playing'));
    expect(names()).toEqual(['attempt', 'impression']);
  });

  const grant = (type: string) => grants.granted!(type, {});

  test('a creative that skips before the video ends raises no complete', async () => {
    const c = fixture();
    el.playlist = [{ ...ad('a'), creative: c }];
    document.body.append(el);
    await flush();
    setTime(9); // 30% of 30 s
    grant('Creative:requestSkip');
    expect(names()).not.toContain('complete');
  });

  test('a creative that stops after the video ended still raises exactly one complete', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    setTime(30);
    video().dispatchEvent(new Event('ended'));
    grant('Creative:requestStop');
    expect(names().filter(n => n === 'complete')).toHaveLength(1);
  });

  test('a skipped or unmounted ad raises nothing afterwards', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    const v = video();
    const before = evs.length;
    el.remove();
    firstFrame();
    v.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(evs.length).toBe(before);
  });

  test('a loop raises view with the view, and progress every 5 s only while the position moves', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(names()).toContain('view');
    setTime(1);
    await vi.advanceTimersByTimeAsync(5_000);
    const progress = () => evs.filter(e => e.event === 'progress');
    expect(progress()).toHaveLength(1);
    expect(progress()[0].position).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000); // unmoved: none
    expect(progress()).toHaveLength(1);
    setTime(9);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(progress().map(e => e.position)).toEqual([1, 9]);
  });

  test('an ad that ends between signals raises a last progress at its end, before complete', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    setTime(5, 12);
    await vi.advanceTimersByTimeAsync(5_000);
    setTime(10, 12);
    await vi.advanceTimersByTimeAsync(5_000);
    setTime(12, 12);
    video().dispatchEvent(new Event('ended'));
    const tail = evs.filter(e => e.event === 'progress' || e.event === 'complete').map(e => [e.event, e.position]);
    expect(tail).toEqual([['progress', 5], ['progress', 10], ['progress', 12], ['complete', undefined]]);
  });

  test('a skip raises a last progress only if the position moved since the one before', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    grant('Creative:requestSkip'); // never moved: nothing to cover
    expect(names()).not.toContain('progress');
    await flush();
    setTime(5);
    await vi.advanceTimersByTimeAsync(5_000);
    grant('Creative:requestSkip'); // the next ad's last signal was this very position
    expect(evs.filter(e => e.event === 'progress').map(e => e.position)).toEqual([5]);
  });

  test('a file error and a stall are errors with their reasons', async () => {
    el.playlist = [ad('a'), ad('b')];
    document.body.append(el);
    await flush();
    Object.defineProperty(video(), 'error', { value: { code: 4 }, configurable: true });
    video().dispatchEvent(new Event('error'));
    expect(evs.at(-1)).toMatchObject({ event: 'error', reason: 'file' });
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(evs.at(-1)).toMatchObject({ event: 'error', reason: 'playback' });
  });

  test('a mount that throws raises a playback error', async () => {
    const bad = { ...ad('a'), creative: null } as unknown as Ad;
    el.playlist = [bad];
    document.body.append(el);
    await flush();
    expect(evs.at(-1)).toMatchObject({ event: 'error', reason: 'playback' });
  });

  test('nothing but error is raised while the page is hidden', async () => {
    el.playlist = [ad('a')];
    document.body.append(el);
    await flush();
    const spy = hidden('hidden');
    firstFrame();
    setTime(20);
    video().dispatchEvent(new Event('ended'));
    expect(names()).toEqual(['attempt']);
    spy.mockRestore();
  });

  afterEach(() => { delete proto.requestVideoFrameCallback; delete proto.cancelVideoFrameCallback; });

  describe('a web ad with a track URL', () => {
    const TRACK = 'https://t.test/t/b1';
    let calls: [string, RequestInit | undefined][] = [];
    beforeEach(() => {
      calls = [];
      const raw = { booking: 'b1', video: 'https://cdn.example/a.mp4', adParameters: '{}', creative: fixture(), track: TRACK };
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).startsWith(TRACK)) { calls.push([String(url), init]); return new Response(null, { status: 204 }); }
        return new Response(JSON.stringify({ slot: 's', ads: [raw] }));
      }));
      el.setAttribute('slot', 'https://slots.example/slot/s');
    });

    test('posts impression, quartiles and complete, with no cookies', async () => {
      document.body.append(el);
      await flush();
      expect(names()).not.toContain('attempt'); // a loop's
      firstFrame();
      setTime(16);
      video().dispatchEvent(new Event('ended'));
      await flush();
      const play = evs[0].play;
      expect(calls.map(c => c[0])).toEqual(['impression', 'q25', 'q50', 'complete'].map(e => `${TRACK}/${play}/${e}`));
      expect(calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true });
      expect(calls[0][1]?.mode ?? 'cors').toBe('cors');
    });

    test('posts an error, and posts nothing else while hidden', async () => {
      document.body.append(el);
      await flush();
      const spy = hidden('hidden');
      firstFrame();
      expect(calls).toEqual([]);
      Object.defineProperty(video(), 'error', { value: { code: 3 }, configurable: true });
      video().dispatchEvent(new Event('error'));
      expect(calls.map(c => c[0])).toEqual([`${TRACK}/${evs[0].play}/error`]);
      expect(evs.at(-1)).toMatchObject({ event: 'error', reason: 'file' });
      spy.mockRestore();
    });
  });
});

describe('sticky', () => {
  /** The viewport, by hand: see(r) tells the player r of it is in view. */
  let see: (ratio: number) => void = () => {};
  let sees: ((ratio: number) => void)[] = []; // one per player, in the order they started observing
  let first = 1; // what a player sees when it starts observing
  class Viewport {
    constructor(private cb: (e: { intersectionRatio: number }[]) => void) {}
    observe(): void { see = r => this.cb([{ intersectionRatio: r }]); sees.push(see); queueMicrotask(() => see(first)); }
    disconnect(): void {}
  }
  const q = (sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
  const floating = () => !!q('.box')?.classList.contains('floating');
  const start = async () => { document.body.append(el); await flush(); await vi.advanceTimersByTimeAsync(200); };
  beforeEach(() => {
    sees = [];
    first = 1;
    vi.stubGlobal('IntersectionObserver', Viewport);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ video: 'cafe.mp4', creative: fixture(), adParameters: '{}' }))));
    el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
    el.setAttribute('sticky', '');
  });

  test('a started ad scrolled out of view floats, keeps its place and keeps playing', async () => {
    await start();
    see(0);
    expect(floating()).toBe(true);
    expect(q('.spacer')!.hidden).toBe(false);
    expect(video().paused).toBe(false);
  });
  test('not before it started', async () => {
    document.body.append(el);
    await flush();
    see(0);
    expect(floating()).toBe(false);
  });
  test('it docks when its place is half in view again', async () => {
    await start();
    see(0);
    see(0.6);
    expect(floating()).toBe(false);
    expect(q('.spacer')!.hidden).toBe(true);
  });
  test('✕ docks it for the rest of the play; out of view it pauses', async () => {
    await start();
    see(0);
    q('.close')!.click();
    expect(floating()).toBe(false);
    expect(video().paused).toBe(true);
    see(0.6);
    see(0);
    expect(floating()).toBe(false);
  });
  test('it docks at the end, Replay in its place; replay starts docked', async () => {
    await start();
    see(0);
    video().dispatchEvent(new Event('ended'));
    expect(floating()).toBe(false);
    q('.replay')!.click();
    await flush();
    expect(floating()).toBe(false);
    expect(q('.spacer')?.hidden ?? true).toBe(true);
  });
  describe("a page's reel", () => {
    const reel = () => {
      const raw = (n: string) => ({ video: `https://cdn.example/${n}.mp4`, adParameters: '{}', creative: fixture() });
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ slot: 's', ads: [raw('a'), raw('b')] }))));
      el.setAttribute('slot', 'https://slots.example/slot/s');
    };
    const next = async () => { first = 0; video().dispatchEvent(new Event('ended')); await flush(); };
    test('the next one stays in the corner and plays there', async () => {
      reel();
      await start();
      see(0);
      await next();
      expect(playing()).toBe('https://cdn.example/b.mp4');
      expect(floating()).toBe(true);
      expect(video().paused).toBe(false);
      see(0.6);
      expect(floating()).toBe(false);
    });
    test('✕ docks it for the rest of the reel', async () => {
      reel();
      await start();
      see(0);
      q('.close')!.click();
      await next();
      expect(playing()).toBe('https://cdn.example/b.mp4');
      expect(floating()).toBe(false);
      expect(video().paused).toBe(true);
    });
  });
  test('a floating view counts', async () => {
    await start();
    see(0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(lines).toContain('view');
  });
  test('removed while floating leaves nothing behind', async () => {
    await start();
    see(0);
    el.remove();
    expect(q('.box')).toBeNull();
    expect(q('.spacer')).toBeNull();
  });
  test('without sticky, out of view pauses as before', async () => {
    el.removeAttribute('sticky');
    await start();
    see(0);
    expect(floating()).toBe(false);
    expect(video().paused).toBe(true);
  });
  test('a video error while floating docks it', async () => {
    await start();
    see(0);
    video().dispatchEvent(new Event('error'));
    expect(floating()).toBe(false);
  });
  test('an extended ad whose video ended does not play it again as the page scrolls on', async () => {
    await start();
    see(0);
    grants.granted!('Creative:requestChangeAdDuration', {});
    Object.defineProperty(video(), 'ended', { value: true, configurable: true });
    video().dispatchEvent(new Event('ended'));
    const replayed = vi.spyOn(video(), 'play');
    see(0.2);
    expect(floating()).toBe(true); // the end card stays in the corner
    expect(replayed).not.toHaveBeenCalled();
  });
  test('one at a time: a second player floating docks the first, which pauses out of view', async () => {
    const first = el;
    await start();
    el = document.createElement('cuelay-video') as El;
    el.setAttribute('src', 'https://cdn.example/ads/x/ad.json');
    el.setAttribute('sticky', '');
    await start();
    const second = el;
    const isFloating = (p: El) => p.shadowRoot!.querySelector('.box')!.classList.contains('floating');
    sees[0](0);
    expect(isFloating(first)).toBe(true);
    sees[1](0);
    expect(isFloating(second)).toBe(true);
    expect(isFloating(first)).toBe(false);
    expect(first.shadowRoot!.querySelector('video')!.paused).toBe(true);
    first.remove();
  });
  test('a playlist ignores sticky', async () => {
    el.removeAttribute('src');
    el.playlist = [ad('a')];
    await start();
    see(0);
    expect(floating()).toBe(false);
  });
});
