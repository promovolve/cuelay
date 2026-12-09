// @vitest-environment happy-dom
// The screen page as a whole, loaded fresh per test against a fake Endcapt.
import { fixture } from '../src/creative/fixture';

const M = 'https://m.example';
type Route = (url: string, init?: RequestInit) => Promise<Response>;

/** A stream that sends `text` and then stays open, as Endcapt's event stream does. */
function stream(text = ''): Response {
  return new Response(new ReadableStream({ start(c) { if (text) c.enqueue(new TextEncoder().encode(text)); } }));
}
const state = () => Response.json({ ads: [], until: '2026-12-08T00:00:00+09:00', seconds: 3600, name: 'Till 1' });

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
}

async function load(route: Route): Promise<void> {
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(`http://localhost/screen?market=${M}`);
  document.body.innerHTML = `<form id="pair" hidden><input id="code" /><output id="message"></output></form>
    <p id="idle" data-text="{name}" hidden></p><p id="which" hidden></p><cuelay-video></cuelay-video>`;
  vi.stubGlobal('fetch', vi.fn(route));
  vi.stubGlobal('caches', undefined); // no Cache Storage: these tests are about the list, the dot and periods
  vi.resetModules();
  await import('./screen');
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  // Node's own web storage is off and shadows happy-dom's: one in memory, as a browser's
  for (const name of ['localStorage', 'sessionStorage']) vi.stubGlobal(name, memory());
  localStorage.setItem(`endcapt-screen-token ${M}`, 'T');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test('an offline restart with an out-of-date list of brand ads only shows the screen’s name, not black', async () => {
  const booked = { videoUrl: 'https://cdn.example/v.mp4', creative: fixture(), adParameters: '{}', booking: 'b1' };
  localStorage.setItem(`endcapt-screen-list ${M}`, JSON.stringify({ ads: [booked], at: 0, until: 1, name: 'Till 1' }));
  await load(async () => { throw new TypeError('offline'); });
  await vi.advanceTimersByTimeAsync(2000);
  expect(document.getElementById('idle')!.hidden).toBe(false);
  expect(document.getElementById('idle')!.textContent).toBe('Till 1');
  expect(document.getElementById('pair')!.hidden).toBe(false);
});

test('a clock set just before reconnecting re-times the offline period before it is sent', async () => {
  vi.setSystemTime(new Date('2000-01-01T00:00:00Z')); // a Fire TV after a power cut
  let up = false;
  const sent: { start_age: number }[] = [];
  await load(async (url, init) => {
    if (!up) throw new TypeError('offline');
    if (url.endsWith('/screen/events')) return stream();
    if (url.endsWith('/screen/offline')) { sent.push(...JSON.parse(String(init!.body)).periods); return Response.json({ accepted: 1 }); }
    return Response.json({ accepted: 0 });
  });
  vi.setSystemTime(new Date('2026-12-07T03:00:00Z')); // online again: the clock is set
  up = true;
  await vi.advanceTimersByTimeAsync(1000); // the reconnect, before any 30 s tick
  expect(sent).toHaveLength(1);
  expect(sent[0].start_age).toBeLessThan(60);
});

test('a failed list fetch while online is tried again', async () => {
  let calls = 0;
  await load(async url => {
    if (url.endsWith('/screen/events')) return stream('event: changed\ndata: \n\n');
    if (url.endsWith('/screen/state')) return ++calls === 1 ? new Response('', { status: 500 }) : state();
    return Response.json({ accepted: 0 });
  });
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(calls).toBe(2);
});

test('a restart whose first connection hangs still stops brand ads when their hours end', async () => {
  const booked = { videoUrl: 'https://cdn.example/v.mp4', creative: fixture(), adParameters: '{}', booking: 'b1' };
  const now = Date.now();
  localStorage.setItem(`endcapt-screen-list ${M}`, JSON.stringify({ ads: [booked], at: now, until: now + 5000, name: 'Till 1' }));
  await load(() => new Promise<Response>(() => {})); // a network that neither answers nor fails
  expect(document.getElementById('idle')!.hidden).toBe(true);
  await vi.advanceTimersByTimeAsync(7000);
  expect(document.getElementById('idle')!.hidden).toBe(false);
});

test('pairing an idle screen as another keeps nothing of the one it was', async () => {
  localStorage.setItem(`endcapt-screen-list ${M}`, JSON.stringify({ ads: [], at: 0, until: 1, name: 'Till 1' }));
  localStorage.setItem(`endcapt-screen-outbox ${M}`, JSON.stringify([{ event: 'start', at: 0 }]));
  await load(async url => {
    if (url.endsWith('/screen/pair')) return Response.json({ token: 'U', name: 'Till 2' });
    throw new TypeError('offline');
  });
  const reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
  (document.getElementById('code') as HTMLInputElement).value = 'ABCD-EFGH';
  document.getElementById('pair')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.advanceTimersByTimeAsync(0);
  expect(reload).toHaveBeenCalled();
  expect(localStorage.getItem(`endcapt-screen-token ${M}`)).toBe('U');
  expect(JSON.parse(localStorage.getItem(`endcapt-screen-list ${M}`)!)).toBeNull();
  expect(JSON.parse(localStorage.getItem(`endcapt-screen-outbox ${M}`)!)).toEqual([]);
});

test('which screen this is shows in a corner for 10 s on start and on a touch, never for good', async () => {
  await load(async url => (url.endsWith('/screen/events') ? stream('event: changed\ndata: \n\n') : state()));
  const which = document.getElementById('which')!;
  expect([which.textContent, which.hidden]).toEqual(['Till 1', false]);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(which.hidden).toBe(true);
  document.dispatchEvent(new Event('pointermove'));
  expect(which.hidden).toBe(false);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(which.hidden).toBe(true);
});
