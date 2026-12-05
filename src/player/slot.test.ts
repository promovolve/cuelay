import { fixture } from '../creative/fixture';
import { loadAdJson, nextIndex, ofThisPlay, parseScanned, parseScreenState, pickAd, type Ad } from './slot';

const ad = (video: string, over: Record<string, unknown> = {}) => ({
  booking: video, video, clickThrough: 'https://brand.example/', adParameters: '{"skipOffset":5}', creative: fixture(), ...over,
});

test('picks one of the booked ads by the random number', () => {
  const json = { slot: 's', ads: [ad('https://cdn.example/a.mp4'), ad('https://cdn.example/b.mp4')] };
  expect(pickAd(json, 0)?.videoUrl).toBe('https://cdn.example/a.mp4');
  expect(pickAd(json, 0.99)?.videoUrl).toBe('https://cdn.example/b.mp4');
  expect(pickAd(json, 0)).toEqual({
    videoUrl: 'https://cdn.example/a.mp4', creative: fixture(), clickThrough: 'https://brand.example/', adParameters: '{"skipOffset":5}',
    booking: 'https://cdn.example/a.mp4',
  });
});

test('nothing booked is no ad', () => {
  expect(pickAd({ slot: 's', ads: [] }, 0.5)).toBeUndefined();
});

test('a video that is not http(s) is refused', () => {
  expect(() => pickAd({ ads: [ad('javascript:alert(1)')] }, 0)).toThrow(/^slot: /);
});

test('a creative that does not parse is refused', () => {
  expect(() => pickAd({ ads: [ad('https://cdn.example/a.mp4', { creative: { version: 2 } })] }, 0)).toThrow(/version/);
});

test('an ad keeps its views link only if it is an http(s) URL', () => {
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { views: 'https://e.test/v/b1' })] }, 0)?.views).toBe('https://e.test/v/b1');
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { views: 'javascript:x' })] }, 0)?.views).toBeUndefined();
  // the answer link's rule: https, or http for this computer
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { views: 'http://e.test/v/b1' })] }, 0)?.views).toBeUndefined();
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { views: 'http://localhost:8141/v/b1' })] }, 0)?.views).toBe('http://localhost:8141/v/b1');
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4')] }, 0)).not.toHaveProperty('views');
});

test('a click-through that is not http(s) is dropped', () => {
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { clickThrough: 'javascript:x' })] }, 0)?.clickThrough).toBeUndefined();
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { clickThrough: null })] }, 0)?.clickThrough).toBeUndefined();
});

test('JSON that is not a slot is refused', () => {
  expect(() => pickAd({ error: 'no such slot' }, 0)).toThrow(/^slot: /);
  expect(() => pickAd(null, 0)).toThrow(/^slot: /);
});

test('pickAd keeps the booking id', () => {
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { booking: 'b1' })] }, 0)?.booking).toBe('b1');
});

const entry = (booking?: string): Ad => ({ videoUrl: 'https://v/a.mp4', creative: fixture(), adParameters: '{}', ...(booking ? { booking } : {}) });
test('nextIndex continues by position in the same list', () => {
  const list = [entry('b'), entry(), entry(), entry('b'), entry(), entry()];
  expect(nextIndex(list, { index: 3, booking: 'b' })).toBe(4);
  expect(nextIndex(list, { index: 2, booking: undefined })).toBe(3);
  expect(nextIndex(list, { index: 5, booking: undefined })).toBe(0);
});
test('nextIndex in a new list: after the booking last played, else from the start', () => {
  expect(nextIndex([entry('x'), entry('b'), entry()], { index: 4, booking: 'b' })).toBe(2);
  expect(nextIndex([entry('x'), entry()], { index: 4, booking: 'b' })).toBe(0);
  expect(nextIndex([entry()], undefined)).toBe(0);
  expect(nextIndex([], undefined)).toBe(-1);
});

test('parseScreenState skips a bad ad and keeps the rest', () => {
  const s = parseScreenState({ slot: 's', until: '2026-11-22T00:00:00+09:00', seconds: 3600, ads: [ad('https://cdn.example/a.mp4'), ad('javascript:x')] });
  expect(s.ads.map(a => a.videoUrl)).toEqual(['https://cdn.example/a.mp4']);
  expect(s.until).toBe('2026-11-22T00:00:00+09:00');
  expect(s.seconds).toBe(3600); // left until then by the server's clock, so a screen's own clock can be off
  expect(s.skipped).toHaveLength(1);
  expect(() => parseScreenState({ ads: [] })).toThrow(/^screen: /);
  expect(() => parseScreenState({ until: 'x' })).toThrow(/^screen: /);
  expect(() => parseScreenState({ until: 'x', ads: [] })).toThrow(/^screen: no seconds/);
  expect(() => parseScreenState({ until: 'x', seconds: -1, ads: [] })).toThrow(/^screen: no seconds/);
});

test('a scanned event gives its booking and how long ago the scan was', () => {
  expect(parseScanned('{"booking":"b1","age":42.5}')).toEqual({ booking: 'b1', age: 42.5 });
  for (const bad of ['nope', '{"age":1}', '{"booking":"b1"}', '{"booking":"b1","age":-1}', '{"booking":"b1","age":"3"}', '{"booking":7,"age":1}']) {
    expect(() => parseScanned(bad)).toThrow();
  }
});

test('a scan belongs to this play only if it came after the play began', () => {
  const started = 100_000; // ms, the play put up
  expect(ofThisPlay(started, started + 30_000, 10)).toBe(true); // scanned 20 s into this play
  expect(ofThisPlay(started, started + 30_000, 30)).toBe(true); // just as it began
  expect(ofThisPlay(started, started + 30_000, 45)).toBe(false); // during an earlier play
  expect(ofThisPlay(undefined, started, 0)).toBe(false); // nothing playing
});

describe('loadAdJson', () => {
  const URL_ = 'https://cdn.example/ads/x/ad.json';
  const stub = (json: unknown) => (async () => new Response(JSON.stringify(json))) as unknown as typeof fetch;
  const layer = (src: string, id = src) => ({ id, name: id, box: { x: 0, y: 0, width: 10, height: 10, h: 'start', v: 'start' }, timing: { in: 0, out: 1 }, enter: 'none', exit: 'none', style: {}, content: { kind: 'image', src, fit: 'contain' } });

  test('relative video and srcs resolve against ad.json', async () => {
    const c = fixture({
      fonts: [{ family: 'F', src: 'assets/f.ttf' }],
      layers: [layer('assets/a.png'), layer('https://other.example/b.png')] as never,
    });
    const a = await loadAdJson(URL_, stub({ video: 'cafe.mp4', creative: c, adParameters: '{}' }));
    expect(a.videoUrl).toBe('https://cdn.example/ads/x/cafe.mp4');
    expect(a.creative.fonts[0].src).toBe('https://cdn.example/ads/x/assets/f.ttf');
    const srcs = a.creative.layers.map(l => (l.content as { src: string }).src);
    expect(srcs).toEqual(['https://cdn.example/ads/x/assets/a.png', 'https://other.example/b.png']);
  });

  test('a bad ad.json is refused', async () => {
    await expect(loadAdJson(URL_, stub({ creative: fixture(), adParameters: '{}' }))).rejects.toThrow('the video is not an http(s) URL');
    await expect(loadAdJson(URL_, stub({ creative: fixture(), adParameters: '{}' }))).rejects.toThrow(/^the video/);
  });
});

test('an ad keeps its track URL only if it is an http(s) URL', () => {
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { track: 'https://e.test/t/b1' })] }, 0)?.track).toBe('https://e.test/t/b1');
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { track: 'javascript:x' })] }, 0)?.track).toBeUndefined();
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { track: 'http://e.test/t/b1' })] }, 0)?.track).toBeUndefined();
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { track: 'http://localhost:8141/t/b1' })] }, 0)?.track).toBe('http://localhost:8141/t/b1');
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4')] }, 0)).not.toHaveProperty('track');
});

test('parseScreenState carries the screen\'s name, empty when the server sends none', () => {
  const base = { slot: 's', until: '2026-11-22T00:00:00+09:00', seconds: 60, ads: [] };
  expect(parseScreenState({ ...base, name: 'Till 1' }).name).toBe('Till 1');
  expect(parseScreenState(base).name).toBe('');
});

test('parseScreenState carries a new token when the server sends one', () => {
  const base = { slot: 's', until: '2026-11-22T00:00:00+09:00', seconds: 60, ads: [] };
  expect(parseScreenState({ ...base, token: 'abc' }).token).toBe('abc');
  expect(parseScreenState(base).token).toBeUndefined();
});
