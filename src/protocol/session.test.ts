import { SimidSession, type SessionHandlers, type SessionOptions } from './session';
import { parseEnvelope, type Envelope } from './messages';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(handlers: SessionHandlers = {}, opts: Partial<SessionOptions> = {}) {
  const posts: Envelope[] = [];
  const s = new SimidSession({ post: d => posts.push(parseEnvelope(d)!), ...opts }, handlers);
  let id = 100;
  const send = (type: string, args: object = {}, extra: { source?: unknown; sessionId?: string } = {}) => {
    const messageId = id++;
    const data = JSON.stringify({
      sessionId: extra.sessionId ?? posts[0]?.sessionId, messageId, timestamp: 0, type, args,
    });
    s.handle({ data, source: extra.source });
    return messageId;
  };
  const replies = () => posts.filter(p => p.type === 'resolve' || p.type === 'reject');
  const replyTo = (id: number) => posts.filter(p => (p.args as { messageId?: number }).messageId === id
    && (p.type === 'resolve' || p.type === 'reject'));
  const initialized = async () => {
    s.start();
    send('SIMID:Player:init', {});
    await flush();
  };
  return { s, posts, send, replies, replyTo, initialized };
}

test('start posts createSession', () => {
  const { s, posts } = setup();
  s.start();
  expect(posts[0]).toMatchObject({ type: 'createSession', messageId: 0 });
  expect(posts[0].sessionId).toMatch(/[0-9a-f-]{36}/);
  expect(s.state).toBe('session');
});

test('ignores before start', async () => {
  const posts: Envelope[] = [];
  const s = new SimidSession({ post: d => posts.push(parseEnvelope(d)!) });
  s.handle({ data: JSON.stringify({ sessionId: 'x', messageId: 1, timestamp: 0, type: 'SIMID:Player:init', args: {} }) });
  await flush();
  expect(posts.length).toBe(0);
});

test('ignores garbage', async () => {
  const parentA = {}, parentB = {};
  const { s, posts, send } = setup({}, { expectedSource: parentA });
  s.start();
  expect(() => {
    s.handle({ data: 42, source: parentA });
    s.handle({ data: '{', source: parentA });
    s.handle({ data: { type: 'x' }, source: parentA });
    send('SIMID:Player:init', {}, { source: parentA, sessionId: 'wrong' });
    send('SIMID:Player:init', {}, { source: parentB });
  }).not.toThrow();
  await flush();
  expect(posts.length).toBe(1);
});

test('init resolves with normalized args', async () => {
  const init = vi.fn();
  const { s, send, replyTo } = setup({ init });
  s.start();
  const id = send('SIMID:Player:init', { creativeData: { adParameters: 'p' } });
  await flush();
  expect(init).toHaveBeenCalledOnce();
  expect(init.mock.calls[0][0].creativeData.adParameters).toBe('p');
  expect(init.mock.calls[0][0].environmentData.navigationSupport).toBe('notSupported');
  expect(replyTo(id)).toEqual([expect.objectContaining({ type: 'resolve', args: expect.objectContaining({ messageId: id }) })]);
  expect(s.state).toBe('initialized');
  expect(s.env?.creativeData.adParameters).toBe('p');
});

test('init handler throws on non-JSON AdParameters → exactly one reject', async () => {
  const { s, send, replyTo } = setup({ init: ({ creativeData }) => { JSON.parse(creativeData.adParameters); } });
  s.start();
  const id = send('SIMID:Player:init', { creativeData: { adParameters: 'not json' } });
  await flush();
  const r = replyTo(id);
  expect(r.length).toBe(1);
  expect(r[0].type).toBe('reject');
  expect((r[0].args.value as { errorCode: number }).errorCode).toBe(1100);
  expect(s.state).toBe('session');
});

test('init handler hangs → reject after handlerTimeoutMs, nothing more', async () => {
  const { s, send, replyTo, posts } = setup({ init: () => new Promise(() => {}) });
  s.start();
  const id = send('SIMID:Player:init', {});
  await vi.advanceTimersByTimeAsync(999);
  expect(replyTo(id).length).toBe(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  const n = posts.length;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(posts.length).toBe(n);
});

test('late settle ignored', async () => {
  const { s, send, replyTo } = setup({ init: () => new Promise(r => setTimeout(r, 1500)) });
  s.start();
  const id = send('SIMID:Player:init', {});
  await vi.advanceTimersByTimeAsync(1000);
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  await vi.advanceTimersByTimeAsync(600);
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  expect(s.state).toBe('session');
});

test('startCreative before init rejected', async () => {
  const startCreative = vi.fn();
  const { s, send, replyTo } = setup({ startCreative });
  s.start();
  const id = send('SIMID:Player:startCreative');
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  expect(startCreative).not.toHaveBeenCalled();
});

test('startCreative after init → started', async () => {
  const startCreative = vi.fn();
  const { s, send, replyTo, initialized } = setup({ startCreative });
  await initialized();
  const id = send('SIMID:Player:startCreative');
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['resolve']);
  expect(startCreative).toHaveBeenCalledOnce();
  expect(s.state).toBe('started');
});

test('init twice: second rejected, handler not called again', async () => {
  const init = vi.fn();
  const { s, send, replyTo } = setup({ init });
  s.start();
  send('SIMID:Player:init', {});
  await flush();
  const id = send('SIMID:Player:init', {});
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  expect((replyTo(id)[0].args.value as { errorCode: number }).errorCode).toBe(1110);
  expect(init).toHaveBeenCalledOnce();
});

test('resize resolved, emitted, env updated', async () => {
  const { s, send, replyTo, initialized } = setup();
  await initialized();
  const fn = vi.fn();
  s.on('Player:resize', fn);
  const v = { x: 0, y: 0, width: 384, height: 216 };
  const c = { x: 0, y: 0, width: 640, height: 360 };
  const id = send('SIMID:Player:resize', { videoDimensions: v, creativeDimensions: c, fullscreen: false });
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['resolve']);
  expect(fn).toHaveBeenCalledWith({ videoDimensions: v, creativeDimensions: c, fullscreen: false });
  expect(s.env?.environmentData.videoDimensions).toEqual(v);
  expect(s.env?.environmentData.creativeDimensions).toEqual(c);
});

test('resize with bad payload rejected', async () => {
  const { send, replyTo, initialized } = setup();
  await initialized();
  const id = send('SIMID:Player:resize', { videoDimensions: 'big' });
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
});

test('notifications: dropped before init, exact after, never replied, throwing listener isolated', async () => {
  const { s, send, replies, initialized } = setup();
  const a = vi.fn(() => { throw new Error('bug'); });
  const b = vi.fn();
  s.on('Media:timeupdate', a);
  s.on('Media:timeupdate', b);
  s.start();
  send('SIMID:Media:timeupdate', { currentTime: 1 });
  await flush();
  expect(b).not.toHaveBeenCalled();
  send('SIMID:Player:init', {});
  await flush();
  const before = replies().length;
  send('SIMID:Media:timeupdate', { currentTime: 7.25 });
  await flush();
  expect(b).toHaveBeenCalledWith({ currentTime: 7.25 });
  expect(replies().length).toBe(before);
});

test('listener unsubscribe', async () => {
  const { s, send, initialized } = setup();
  await initialized();
  const fn = vi.fn();
  const off = s.on('Player:log', fn);
  off();
  send('SIMID:Player:log', { message: 'x' });
  await flush();
  expect(fn).not.toHaveBeenCalled();
});

test('unknown type rejected', async () => {
  const { send, replyTo, initialized } = setup();
  await initialized();
  const id = send('SIMID:Player:fooBar', {});
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['reject']);
  expect((replyTo(id)[0].args.value as { errorCode: number }).errorCode).toBe(1110);
});

test('adStopped: resolve, emit once, stopped, onDispose, then silent', async () => {
  const onDispose = vi.fn();
  const { s, send, replyTo, posts, initialized } = setup({}, { onDispose });
  await initialized();
  const fn = vi.fn();
  s.on('Player:adStopped', fn);
  const id = send('SIMID:Player:adStopped', { code: 1 });
  await flush();
  expect(replyTo(id).map(r => r.type)).toEqual(['resolve']);
  expect(fn).toHaveBeenCalledOnce();
  expect(fn).toHaveBeenCalledWith({ code: 1 });
  expect(s.state).toBe('stopped');
  expect(onDispose).toHaveBeenCalledOnce();
  const n = posts.length;
  send('SIMID:Player:resize', {});
  send('SIMID:Player:init', {});
  await flush();
  expect(posts.length).toBe(n);
  expect(vi.getTimerCount()).toBe(0);
});

test('createSession resolve settles start()', async () => {
  const { s, posts } = setup();
  const p = s.start();
  s.handle({ data: JSON.stringify({ sessionId: posts[0].sessionId, messageId: 0, timestamp: 0, type: 'resolve', args: { messageId: 0, value: {} } }) });
  await expect(p).resolves.toEqual({ ok: true, value: {} });
  expect(vi.getTimerCount()).toBe(0);
});

test('dispose stops without a message', async () => {
  const onDispose = vi.fn();
  const { s, initialized } = setup({}, { onDispose });
  await initialized();
  s.dispose();
  expect(s.state).toBe('stopped');
  expect(onDispose).toHaveBeenCalledOnce();
  s.dispose();
  expect(onDispose).toHaveBeenCalledOnce();
});

describe('requests', () => {
  const mediaState = { currentSrc: 'v.mp4', currentTime: 3, duration: 30, muted: false, paused: false, volume: 1, fullscreen: false };

  async function ready() {
    const t = setup();
    await t.initialized();
    const reply = (type: 'resolve' | 'reject', messageId: number, value?: unknown) =>
      t.s.handle({ data: JSON.stringify({ sessionId: t.posts[0].sessionId, messageId: 900 + messageId, timestamp: 0, type,
        args: value === undefined ? { messageId } : { messageId, value } }) });
    const last = () => t.posts[t.posts.length - 1];
    return { ...t, reply, last };
  }

  test('resolve', async () => {
    const { s, reply, last, posts } = await ready();
    const prev = posts[posts.length - 1].messageId;
    const p = s.request('Creative:requestPause', {});
    expect(last().type).toBe('SIMID:Creative:requestPause');
    expect(last().messageId).toBeGreaterThan(prev);
    reply('resolve', last().messageId);
    await expect(p).resolves.toEqual({ ok: true, value: {} });
  });

  test('reject with value, and without value does not throw', async () => {
    const { s, reply, last } = await ready();
    const p1 = s.request('Creative:requestPlay', {});
    reply('reject', last().messageId, { errorCode: 1200, message: 'no' });
    await expect(p1).resolves.toEqual({ ok: false, errorCode: 1200, message: 'no' });
    const p2 = s.request('Creative:requestPlay', {});
    reply('reject', last().messageId);
    await expect(p2).resolves.toEqual({ ok: false, errorCode: undefined, message: '' });
  });

  test('timeout clears its timer', async () => {
    const { s, reply, posts } = await ready();
    reply('resolve', 0); // settle createSession so only the request timer remains
    const p = s.request('Creative:requestSkip', {});
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toEqual({ ok: false, errorCode: undefined, message: 'timeout' });
    expect(vi.getTimerCount()).toBe(0);
    expect(posts.length).toBeGreaterThan(0);
  });

  test('duplicate and stray replies ignored', async () => {
    const { s, reply, last } = await ready();
    const p = s.request('Creative:requestPause', {});
    const id = last().messageId;
    reply('resolve', id, { first: true });
    expect(() => { reply('reject', id, { errorCode: 1 }); reply('resolve', 999); }).not.toThrow();
    await expect(p).resolves.toEqual({ ok: true, value: { first: true } });
  });

  test('invalid urls never posted', async () => {
    const { s, posts, last, reply } = await ready();
    const n = posts.length;
    await expect(s.request('Creative:requestNavigation', { uri: 'javascript:x' }))
      .resolves.toEqual({ ok: false, errorCode: undefined, message: 'invalid url' });
    await expect(s.request('Creative:clickThru', { x: 0, y: 0, playerHandles: false, url: 'data:x' }))
      .resolves.toMatchObject({ ok: false, message: 'invalid url' });
    expect(posts.length).toBe(n);
    const p = s.request('Creative:clickThru', { x: 0, y: 0, playerHandles: true });
    expect(last().type).toBe('SIMID:Creative:clickThru');
    reply('resolve', last().messageId);
    await expect(p).resolves.toMatchObject({ ok: true });
  });

  test('requestResize always sends fullscreen (IMA rejects it without: 1211)', async () => {
    const { s, last } = await ready();
    const d = { x: 0, y: 0, width: 10, height: 10 };
    s.request('Creative:requestResize', { mediaDimensions: d, creativeDimensions: d });
    expect(last().args).toEqual({ mediaDimensions: d, videoDimensions: d, creativeDimensions: d, fullscreen: false });
    s.request('Creative:requestResize', { mediaDimensions: d, creativeDimensions: d, fullscreen: true });
    expect(last().args).toMatchObject({ fullscreen: true });
  });

  test('getMediaState validates the response', async () => {
    const { s, reply, last } = await ready();
    const bad = s.request('Creative:getMediaState', {});
    reply('resolve', last().messageId, { currentTime: 'x' });
    await expect(bad).resolves.toMatchObject({ ok: false, message: 'bad response' });
    const good = s.request('Creative:getMediaState', {});
    reply('resolve', last().messageId, mediaState);
    await expect(good).resolves.toEqual({ ok: true, value: mediaState });
  });

  test('not ready before init', async () => {
    const { s, posts } = setup();
    await expect(s.request('Creative:requestPause', {})).resolves.toMatchObject({ ok: false, message: 'not ready' });
    s.start();
    await expect(s.request('Creative:requestPause', {})).resolves.toMatchObject({ ok: false, message: 'not ready' });
    expect(posts.length).toBe(1);
  });

  test('stop settles pending', async () => {
    const { s, send, posts } = await ready();
    const p1 = s.request('Creative:requestPause', {});
    const p2 = s.request('Creative:requestResize', { mediaDimensions: { x: 0, y: 0, width: 1, height: 1 }, creativeDimensions: { x: 0, y: 0, width: 1, height: 1 } });
    send('SIMID:Player:adStopped', { code: 0 });
    await expect(p1).resolves.toMatchObject({ ok: false, message: 'session stopped' });
    await expect(p2).resolves.toMatchObject({ ok: false, message: 'session stopped' });
    expect(vi.getTimerCount()).toBe(0);
    const n = posts.length;
    await expect(s.request('Creative:requestPlay', {})).resolves.toMatchObject({ ok: false, message: 'session stopped' });
    expect(posts.length).toBe(n);
  });

  test('log posts once, no timer', async () => {
    const { s, reply, last } = await ready();
    reply('resolve', 0);
    s.log('hi');
    expect(last()).toMatchObject({ type: 'SIMID:Creative:log', args: { message: 'hi' } });
    expect(vi.getTimerCount()).toBe(0);
  });

  test('fatalError expects no reply and stops', async () => {
    const { s, last } = await ready();
    await expect(s.request('Creative:fatalError', { errorCode: 1100, errorMessage: 'x' })).resolves.toMatchObject({ ok: true });
    expect(last().type).toBe('SIMID:Creative:fatalError');
    expect(s.state).toBe('stopped');
    expect(vi.getTimerCount()).toBe(0);
  });

  test('resolved requestStop waits for Player:adStopped and answers it once', async () => {
    const { s, reply, last, send, replyTo } = await ready();
    const stopped = vi.fn();
    s.on('Player:adStopped', stopped);
    const p = s.request('Creative:requestStop', {});
    reply('resolve', last().messageId);
    await expect(p).resolves.toMatchObject({ ok: true });
    expect(s.state).toBe('initialized');
    const id = send('SIMID:Player:adStopped', { code: 4 });
    await flush();
    expect(replyTo(id).map(r => r.type)).toEqual(['resolve']);
    expect(stopped).toHaveBeenCalledWith({ code: 4 });
    expect(s.state).toBe('stopped');
  });

  test('start works without crypto.randomUUID (non-secure context)', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    try {
      const { s, posts } = setup();
      expect(() => s.start()).not.toThrow();
      expect(posts[0]).toMatchObject({ type: 'createSession', messageId: 0 });
      expect(posts[0].sessionId).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
