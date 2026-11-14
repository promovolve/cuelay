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
