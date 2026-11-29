// @vitest-environment happy-dom
import '../qr/main';
import { mountPreview } from './preview';
import { drawQr } from '../qr/draw';
import { encodeQr } from '../qr/qrcodegen';
import { fixture } from '../creative/fixture';
import type { Creative, Layer, PlayerEvent } from '../creative/creative';

let host: HTMLElement;
let log: string[];
let preview: ReturnType<typeof mountPreview> | undefined;
let play: ReturnType<typeof vi.fn<(this: HTMLMediaElement) => Promise<void>>>;
let pause: ReturnType<typeof vi.fn<(this: HTMLMediaElement) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  host = document.body.appendChild(document.createElement('div'));
  log = [];
  // happy-dom plays nothing: play and pause only report, as a real video would.
  play = vi.fn(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('play')); return Promise.resolve(); });
  pause = vi.fn(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});
afterEach(() => {
  preview?.destroy();
  preview = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(0);
const video = () => host.querySelector('video')!;
const layer = (id: string) => host.querySelector<HTMLElement>(`.cuelay-preview [data-layer="${id}"]`)!;
/** The video reports its time, as it does about four times a second while playing. */
async function at(t: number): Promise<void> {
  video().currentTime = t;
  video().dispatchEvent(new Event('timeupdate'));
  await vi.advanceTimersByTimeAsync(60); // one runtime frame
}
let ends = 0;
test('scan() shows the layers of a scanned event, as a store screen does', async () => {
  const creative = fixture({ events: [{ id: 'scan', type: 'scanned', duration: 5, qr: 'q1' }], layers: [bound('scan'), { ...fixture().layers[0], id: 'q1', content: { kind: 'qr', color: '#000000', background: '#ffffff' } }] });
  await start(creative);
  await at(1);
  expect(layer('b1').dataset.phase).toBe('before');
  preview!.scan();
  await at(1.5);
  expect(layer('b1').dataset.phase).toBe('on');
  expect(log).toContain('A shopper scanned: the reply shows for 5 s');
});

describe('a QR layer', () => {
  const qr = (): Layer => ({ ...fixture().layers[0], id: 'q1', content: { kind: 'qr', color: '#000000', background: '#ffffff' } });
  const dOf = (svg: Element | null) => svg?.querySelector('path')?.getAttribute('d');
  test('draws the code of the click-through it is given', async () => {
    const url = 'https://brand.example/?c=tokyo';
    preview = mountPreview(host, { creative: fixture({ layers: [qr()] }), videoUrl: 'https://cdn.example/v.mp4', log: () => {}, clickThrough: url });
    await flush();
    const want = drawQr(document.createElement('div'), encodeQr(url)!, '#000000', '#ffffff');
    expect(dOf(layer('q1').querySelector('svg'))).toBe(dOf(want));
  });
  test('draws nothing without one', async () => {
    await start(fixture({ layers: [qr()] }));
    expect(layer('q1').querySelector('svg')).toBeNull();
  });
});
async function start(creative: Creative, refuse = false): Promise<void> {
  ends = 0;
  preview = mountPreview(host, { creative, videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); }, ended: () => { ends++; } });
  preview.refuse(refuse);
  await flush();
}
const bound = (event: string): Layer => ({ ...fixture().layers[0], id: 'b1', timing: { event } });
const shrink = (fallback: 'showAnyway' | 'skip'): PlayerEvent => ({ id: 's', type: 'shrink', at: 1, duration: 5, scale: 0.5, corner: 'top-right', fallback });
const card = (): Layer => ({
  ...fixture().layers[0], id: 'card-1', timing: { event: 'p' },
  content: {
    kind: 'card', question: 'Q?', choices: ['A', 'B'],
    text: { family: 'sans-serif', size: 16, weight: 400, color: '#000', align: 'left', lineHeight: 1.2 },
    choice: { fill: '#eee', color: '#000', radius: 4 },
  },
});

test('the time the player is given is reported, and none after the preview is gone', async () => {
  const times: number[] = [];
  preview = mountPreview(host, { creative: fixture(), videoUrl: 'https://cdn.example/v.mp4', log: () => {}, time: t => { times.push(t); } });
  await flush();
  await at(1.25);
  await at(2.5);
  expect(times).toEqual([1.25, 2.5]);
  const v = video();
  preview.destroy();
  v.currentTime = 3;
  v.dispatchEvent(new Event('timeupdate'));
  expect(times).toEqual([1.25, 2.5]);
});

test('preview runs the creative through the runtime', async () => {
  const creative = fixture();
  creative.layers[0].timing = { in: 0, out: 5 };
  const frozen = JSON.stringify(creative);
  await start(creative);
  const frame = host.querySelector<HTMLElement>('.cuelay-preview')!;
  expect([frame.style.width, frame.style.height]).toEqual(['640px', '360px']);
  expect(video().getAttribute('src')).toBe('https://cdn.example/v.mp4');
  expect(video().playsInline).toBe(true);
  expect(play).toHaveBeenCalledTimes(1);
  await at(1);
  expect(layer('t1').dataset.phase).toBe('on');
  await at(6);
  expect(layer('t1').dataset.phase).toBe('after');
  expect(JSON.stringify(creative)).toBe(frozen); // the runtime got a copy
});

test('a shrink with a transition steps the video down; the log says it once', async () => {
  await start(fixture({ events: [{ ...shrink('skip'), transition: 0.5 } as PlayerEvent], layers: [bound('s')] }));
  await at(1);
  const width = () => parseFloat(video().style.width);
  expect(width()).toBeLessThan(640);
  expect(width()).toBeGreaterThan(320); // on its way
  await vi.advanceTimersByTimeAsync(600);
  expect([video().style.left, video().style.width, video().style.height]).toEqual(['320px', '320px', '180px']);
  expect(log).toEqual(['1.0 s · Player shrank the video to 50%, top right']); // once, at the size it reached
});

test('the preview plays in a player of the size chosen, not the design frame', async () => {
  preview = mountPreview(host, { creative: fixture({ events: [shrink('skip')], layers: [bound('s')] }), videoUrl: 'https://cdn.example/v.mp4', log: () => {}, size: { width: 360, height: 640 } });
  await flush();
  const frame = host.querySelector<HTMLElement>('.cuelay-preview')!;
  expect([frame.style.width, frame.style.height]).toEqual(['360px', '640px']);
  expect([video().style.width, video().style.height]).toEqual(['360px', '640px']);
  await at(1); // a 50% shrink, top right, of this player
  expect([video().style.left, video().style.top, video().style.width, video().style.height]).toEqual(['180px', '0px', '180px', '320px']);
});

test('the preview can start at a time: events before it have passed', async () => {
  preview = mountPreview(host, { creative: fixture({ events: [shrink('skip')], layers: [bound('s')] }), videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); }, start: 7 });
  await flush();
  expect(video().currentTime).toBe(7);
  await at(7.2);
  expect(log).toEqual([]);
  expect(layer('b1').dataset.phase).toBe('after');
});

test('a granted shrink shrinks the video', async () => {
  await start(fixture({ events: [shrink('skip')], layers: [bound('s')] }));
  await at(0.5);
  expect(log).toEqual([]);
  await at(1);
  expect([video().style.left, video().style.top, video().style.width, video().style.height]).toEqual(['320px', '0px', '320px', '180px']);
  expect(layer('b1').dataset.phase).toBe('on');
  await at(6.5); // the shrink is over: the video is the whole frame again
  expect([video().style.left, video().style.width, video().style.height]).toEqual(['0px', '640px', '360px']);
  expect(layer('b1').dataset.phase).toBe('after');
  await vi.advanceTimersByTimeAsync(200);
  expect(log).toEqual(['1.0 s · Player shrank the video to 50%, top right', '6.5 s · Player put the video back to full size']);
});

test('a refusing player applies the fallback', async () => {
  await start(fixture({ events: [shrink('skip')], layers: [bound('s')] }), true);
  await at(1);
  await at(1.2);
  expect(video().style.width).not.toBe('320px');
  expect(layer('b1').dataset.phase).toBe('after');
  expect(log).toEqual(['1.0 s · Player refused Shrink s: its layers are skipped']);
});

test('a refused event with "show anyway" still shows its layers', async () => {
  await start(fixture({ events: [shrink('showAnyway')], layers: [bound('s')] }), true);
  await at(1);
  await at(1.2);
  expect(layer('b1').dataset.phase).toBe('on');
  expect(log).toEqual(['1.0 s · Player refused Shrink s: its layers show anyway, over the full video']);
});

test("a pause event pauses the video, and its card's answer resumes it", async () => {
  await start(fixture({ events: [{ id: 'p', type: 'pause', at: 1, duration: 8, fallback: 'showAnyway' }], layers: [card()] }));
  await at(1);
  expect(pause).toHaveBeenCalledTimes(1);
  expect(log).toEqual(['1.0 s · Player paused the video']);
  expect(layer('card-1').dataset.phase).toBe('on');
  layer('card-1').querySelector('button')!.click();
  await flush();
  expect(log).toEqual(['1.0 s · Player paused the video', '1.0 s · Viewer answered “Q?”: A', '1.0 s · Player played the video again']);
  expect(play).toHaveBeenCalledTimes(2);
});

test('the preview logs the answer link and does not load it', async () => {
  const fetch = vi.fn(() => Promise.resolve(new Response(null)));
  vi.stubGlobal('fetch', fetch);
  try {
    const creative = fixture({ events: [{ id: 'p', type: 'pause', at: 1, duration: 8, fallback: 'showAnyway' }], layers: [card()] });
    preview = mountPreview(host, { creative, videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); },
      adParameters: JSON.stringify({ answers: 'https://x/a?card={card}&choice={choice}' }) });
    await flush();
    await at(1);
    layer('card-1').querySelector('button')!.click();
    await flush();
    expect(log).toContain('1.0 s · Answer link, not loaded while designing: https://x/a?card=card-1&choice=1');
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

test('a store screen is silent: its preview never plays sound, and a mute changes nothing', async () => {
  ends = 0;
  preview = mountPreview(host, { creative: fixture({ events: [{ id: 'm', type: 'mute', at: 1, duration: 2, fallback: 'skip' }] }), videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); }, ended: () => {}, placement: 'screen' });
  await flush();
  expect(video().muted).toBe(true);
  await at(1);
  await at(3.5); // past the mute's end: the sound doesn't come back
  expect(video().muted).toBe(true);
  expect(log).toEqual(['1.0 s · A store screen has no sound', '3.5 s · A store screen has no sound']);
});

test('mute and the end of an extended ad', async () => {
  await start(fixture({
    events: [
      { id: 'm', type: 'mute', at: 1, duration: 2, fallback: 'skip' },
      { id: 'x', type: 'extend', by: 2, fallback: 'skip' },
    ],
  }));
  await at(1);
  expect(video().muted).toBe(true);
  expect(log).toEqual([
    '1.0 s · Player muted the sound',
    '1.0 s · Player let the ad run 2 s past the video',
  ]);
  await at(3.5);
  expect(video().muted).toBe(false);
  expect(log.slice(-1)).toEqual(['3.5 s · Player turned the sound back on']);
  video().dispatchEvent(new Event('ended'));
  await flush();
  expect(ends).toBe(0); // the extend keeps the ad on after the video
  await vi.advanceTimersByTimeAsync(2100);
  expect(log.at(-1)).toBe('3.5 s · The ad ended');
  expect(ends).toBe(1);
});

test('the end of the video ends the preview, once', async () => {
  await start(fixture());
  await at(1);
  expect(ends).toBe(0);
  video().dispatchEvent(new Event('ended'));
  await flush();
  expect(ends).toBe(1);
  video().dispatchEvent(new Event('ended'));
  await flush();
  expect(ends).toBe(1);
});

test('a refused extend: the preview ends with the video', async () => {
  await start(fixture({ events: [{ id: 'x', type: 'extend', by: 2, fallback: 'skip' }] }), true);
  await at(1);
  video().dispatchEvent(new Event('ended'));
  await flush();
  expect(ends).toBe(1);
});

test('a video that cannot play says so', async () => {
  play.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
  await start(fixture());
  expect(log.join('\n')).toMatch(/could not play/);
});

test('destroy leaves nothing behind', async () => {
  const styles = document.head.querySelectorAll('style').length;
  await start(fixture({ events: [{ id: 'p', type: 'pause', at: 1, duration: 8, fallback: 'showAnyway' }], layers: [card()] }));
  await at(1);
  expect(pause).toHaveBeenCalledTimes(1);
  const v = video();
  const lines = log.length;
  preview!.destroy();
  preview = undefined;
  expect(host.childElementCount).toBe(0);
  expect(document.head.querySelectorAll('style')).toHaveLength(styles);
  expect(v.hasAttribute('src')).toBe(false);
  expect(pause).toHaveBeenCalledTimes(2); // the video is stopped
  await vi.advanceTimersByTimeAsync(10_000); // the pause would have ended, and resumed the video, after 8 s
  expect(play).toHaveBeenCalledTimes(1);
  expect(log).toHaveLength(lines);
  expect(vi.getTimerCount()).toBe(0);

  await start(fixture()); // a second preview starts fresh
  await at(1.5);
  expect(layer('t1').dataset.phase).toBe('on');
  expect(host.querySelectorAll('.cuelay-preview')).toHaveLength(1);
});

test("the preview fills the selected tag's variables", async () => {
  const creative = fixture();
  creative.layers[0].timing = { in: 0, out: 5 };
  creative.layers[0].content = { ...creative.layers[0].content, text: 'Now {price}' } as Layer['content'];
  preview = mountPreview(host, { creative, videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); }, adParameters: '{"vars":{"price":"¥980"}}' });
  await flush();
  expect(layer('t1').textContent).toBe('Now ¥980');
  preview.destroy();
  await start(creative); // no tag: the text shows as written
  expect(layer('t1').textContent).toBe('Now {price}');
});

test('destroy before the session is up sends nothing more', async () => {
  preview = mountPreview(host, { creative: fixture(), videoUrl: 'https://cdn.example/v.mp4', log: line => { log.push(line); } });
  preview.destroy();
  preview = undefined;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(play).not.toHaveBeenCalled();
  expect(host.childElementCount).toBe(0);
});
