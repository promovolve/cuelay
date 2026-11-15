import { pair } from './fake-player';
import type { CreativeRequest, CreativeRequestArgs } from './messages';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(0);
const d = (width: number, height: number) => ({ x: 0, y: 0, width, height });

async function started(...args: Parameters<typeof pair>) {
  const p = pair(...args);
  p.session.start();
  await flush();
  await p.player.init('{}');
  await p.player.startCreative();
  return p;
}

test('happy path', async () => {
  const { session, player } = pair();
  session.start();
  await flush();
  expect((await player.init('{}')).type).toBe('resolve');
  expect((await player.startCreative()).type).toBe('resolve');
  expect(session.state).toBe('started');
  expect(player.received.map(m => m.type)).toEqual(['createSession', 'resolve', 'resolve']);
});

test('non-JSON AdParameters never leaves the player waiting', async () => {
  const { session, player } = pair({}, { init: ({ creativeData }) => { JSON.parse(creativeData.adParameters); } });
  session.start();
  await flush();
  expect((await player.init('not json')).type).toBe('reject');
});

test('odd init still resolves', async () => {
  const { session, player } = pair();
  session.start();
  await flush();
  const sessionId = player.received[0].sessionId;
  player.sendRaw(JSON.stringify({ sessionId, messageId: 50, timestamp: 0, type: 'SIMID:Player:init',
    args: { environmentData: { navigationSupport: true } } }));
  await flush();
  const replies = player.received.filter(m => m.type === 'resolve' || m.type === 'reject');
  expect(replies).toEqual([expect.objectContaining({ type: 'resolve', args: expect.objectContaining({ messageId: 50 }) })]);
});

test('refusing player', async () => {
  const { session, player } = await started();
  player.refuseAll = true;
  const calls: { [K in Exclude<CreativeRequest, 'Creative:fatalError' | 'Creative:requestStop'>]: CreativeRequestArgs[K] } = {
    'Creative:clickThru': { x: 0, y: 0, playerHandles: true },
    'Creative:getMediaState': {},
    'Creative:requestChangeAdDuration': { duration: 40 },
    'Creative:requestChangeVolume': { volume: 0, muted: true },
    'Creative:requestFullscreen': {},
    'Creative:requestExitFullscreen': {},
    'Creative:requestPause': {},
    'Creative:requestPlay': {},
    'Creative:requestSkip': {},
    'Creative:requestNavigation': { uri: 'https://example.com/' },
    'Creative:requestResize': { mediaDimensions: d(10, 10), creativeDimensions: d(10, 10) },
    'Creative:reportTracking': { trackingUrls: ['https://t.example/'] },
  };
  for (const [type, args] of Object.entries(calls)) {
    const r = session.request(type as CreativeRequest, args as never);
    await flush();
    await expect(r, type).resolves.toMatchObject({ ok: false, errorCode: 1200 });
  }
  expect(session.state).toBe('started');
});

test('late reply', async () => {
  const { session } = await started({}, {}, { policy: { 'Creative:requestResize': { delayMs: 6000 } } });
  const r = session.request('Creative:requestResize', { mediaDimensions: d(384, 216), creativeDimensions: d(640, 360) });
  await vi.advanceTimersByTimeAsync(5000);
  await expect(r).resolves.toMatchObject({ ok: false, message: 'timeout' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(session.state).toBe('started');
  expect(session.env?.environmentData.videoDimensions).toEqual(d(384, 216));
});

test('resize round trip', async () => {
  const { session } = await started();
  const r = session.request('Creative:requestResize', { mediaDimensions: d(384, 216), creativeDimensions: d(640, 360) });
  await flush();
  await expect(r).resolves.toMatchObject({ ok: true });
  await flush();
  expect(session.env?.environmentData.videoDimensions).toEqual(d(384, 216));
  expect(session.env?.environmentData.creativeDimensions).toEqual(d(640, 360));
});

test('getMediaState returns the player state', async () => {
  const { session } = await started({}, {}, { mediaState: { currentTime: 4.5, duration: 30 } });
  const r = session.request('Creative:getMediaState', {});
  await flush();
  await expect(r).resolves.toMatchObject({ ok: true, value: { currentTime: 4.5, duration: 30, paused: false } });
});

test('timeupdate before init dropped, after start delivered', async () => {
  const { session, player } = pair();
  const seen: number[] = [];
  session.on('Media:timeupdate', p => seen.push(p.currentTime));
  session.start();
  await flush();
  player.timeupdate(1);
  await flush();
  await player.init('{}');
  await player.startCreative();
  player.timeupdate(2.75);
  await flush();
  expect(seen).toEqual([2.75]);
});

test('garbage and unexpected messages leave the session unaffected', async () => {
  const { session, player } = pair();
  session.start();
  await flush();
  player.sendRaw('garbage');
  player.sendRaw({ hello: 'ima' });
  player.timeupdate(3);
  await flush();
  expect(session.state).toBe('session');
  expect((await player.init('{}')).type).toBe('resolve');
});

test('stop cleans up', async () => {
  const { session, player } = await started({}, {}, { policy: { 'Creative:requestPause': 'ignore' } });
  const pending = session.request('Creative:requestPause', {});
  await flush();
  expect((await player.stop()).type).toBe('resolve');
  expect(session.state).toBe('stopped');
  await expect(pending).resolves.toMatchObject({ ok: false, message: 'session stopped' });
  expect(vi.getTimerCount()).toBe(0);
});

test('player reply timeout reported as timeout', async () => {
  const { session, player } = pair({}, { init: () => new Promise(() => {}) }, { replyTimeoutMs: 500 });
  session.start();
  await flush();
  // the session answers at handlerTimeoutMs (1000) — after this player's 500ms patience
  const r = player.init('{}');
  await vi.advanceTimersByTimeAsync(500);
  expect((await r).type).toBe('timeout');
});

test('requestStop: player follows with adStopped, which the session answers once', async () => {
  const { session, player } = await started();
  const r = session.request('Creative:requestStop', {});
  await flush();
  await expect(r).resolves.toMatchObject({ ok: true });
  await flush();
  expect(session.state).toBe('stopped');
  expect(player.received.slice(-2).map(m => m.type)).toEqual(['SIMID:Creative:requestStop', 'resolve']);
  expect(vi.getTimerCount()).toBe(0);
});

test('requestSkip: player follows with adSkipped, which the session answers once', async () => {
  const { session, player } = await started();
  const skipped = vi.fn();
  session.on('Player:adSkipped', skipped);
  const r = session.request('Creative:requestSkip', {});
  await flush();
  await expect(r).resolves.toMatchObject({ ok: true });
  await flush();
  expect(skipped).toHaveBeenCalledOnce();
  expect(session.state).toBe('stopped');
  expect(player.received.slice(-2).map(m => m.type)).toEqual(['SIMID:Creative:requestSkip', 'resolve']);
  expect(vi.getTimerCount()).toBe(0);
});

test('fake player reports granted requests and creative logs', async () => {
  const granted: [string, unknown][] = [];
  const logs: string[] = [];
  const { session, player } = await started({}, {}, {
    policy: { 'Creative:requestPause': 'reject' },
    onGranted: (type, args) => { granted.push([type, args]); },
    onLog: m => { logs.push(m); },
  });
  await session.request('Creative:requestPause', {});
  await session.request('Creative:requestResize', { mediaDimensions: d(320, 180), creativeDimensions: d(640, 360) });
  session.log('hello');
  await flush();
  // The session also sends the SIMID 1.0 name of the media box.
  expect(granted).toMatchObject([['Creative:requestResize', { mediaDimensions: d(320, 180), creativeDimensions: d(640, 360) }]]);
  expect(granted).toHaveLength(1);
  expect(logs).toEqual(['hello']);
  player.refuseAll = true;
  await session.request('Creative:requestPlay', {});
  expect(granted).toHaveLength(1);
});
