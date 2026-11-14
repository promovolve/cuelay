import {
  PREFIX, CREATIVE_ERROR, PLAYER_MISBEHAVED, PLAYER_REQUESTS, NO_REPLY, inbound, parseEnvelope,
  isHttpUrl, isMediaState,
  type CreativeRequest, type CreativeRequestArgs, type Envelope, type InboundPayload, type InitArgs,
  type MediaState, type PlayerRequest,
} from './messages';

export type SessionState = 'idle' | 'session' | 'initialized' | 'started' | 'stopped';

export type SessionOptions = {
  post: (data: string) => void;
  /** When set, messages whose event.source differs are ignored (window.parent in production). */
  expectedSource?: unknown;
  requestTimeoutMs?: number;
  handlerTimeoutMs?: number;
  onDispose?: () => void;
};

export type SessionHandlers = {
  init?: (args: InitArgs) => void | Promise<void>;
  startCreative?: () => void | Promise<void>;
};

export type RequestResult<V = unknown> =
  | { ok: true; value: V }
  | { ok: false; errorCode: number | undefined; message: string };

type Listener = (p: never) => void;
type Timer = ReturnType<typeof setTimeout>;

const fail = (message: string, errorCode?: number): RequestResult<never> => ({ ok: false, errorCode, message });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class SimidSession {
  private _state: SessionState = 'idle';
  private _env: InitArgs | undefined;
  private sessionId = '';
  private nextId = 0;
  private busy = false; // an init/startCreative handler is running
  private readonly pending = new Map<number, (r: RequestResult) => void>();
  private readonly timers = new Set<Timer>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly requestTimeoutMs: number;
  private readonly handlerTimeoutMs: number;

  constructor(private readonly opts: SessionOptions, private readonly handlers: SessionHandlers = {}) {
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 5000;
    this.handlerTimeoutMs = opts.handlerTimeoutMs ?? 1000;
  }

  get state(): SessionState { return this._state; }
  get env(): InitArgs | undefined { return this._env; }

  start(): Promise<RequestResult> {
    if (this._state !== 'idle') return Promise.resolve(fail('already started'));
    // randomUUID exists only in secure contexts; creatives also run under http publisher pages.
    this.sessionId = crypto.randomUUID?.()
      ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    this._state = 'session';
    return this.send('createSession', {}, true);
  }

  on<K extends keyof InboundPayload>(type: K, fn: (p: InboundPayload[K]) => void): () => void {
    if (this._state === 'stopped') return () => {};
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn as Listener);
    return () => { set.delete(fn as Listener); };
  }

  dispose(): void { this.stop(); }

  /** Sends a creative request. Never rejects: failures come back as `{ ok: false }`. */
  async request<K extends CreativeRequest>(
    type: K, args: CreativeRequestArgs[K],
  ): Promise<RequestResult<K extends 'Creative:getMediaState' ? MediaState : unknown>> {
    if (this._state === 'stopped') return fail('session stopped');
    if (this._state !== 'initialized' && this._state !== 'started') return fail('not ready');
    const a = args as Record<string, unknown>;
    if (type === 'Creative:requestNavigation' && !isHttpUrl(a.uri)) return fail('invalid url');
    if (type === 'Creative:clickThru' && a.url !== undefined && !isHttpUrl(a.url)) return fail('invalid url');
    // IMA HTML5 rejects requestResize without `fullscreen` (1211) and its sample reads videoDimensions;
    // the spec IDL names mediaDimensions. Send all three.
    const wire = type === 'Creative:requestResize'
      ? { ...a, videoDimensions: a.mediaDimensions, fullscreen: a.fullscreen ?? this._env?.environmentData.fullscreen ?? false }
      : a;
    const noReply = NO_REPLY.includes(type);
    const r = await this.send(PREFIX + type, wire, !noReply);
    // A granted requestStop/requestSkip is followed by Player:adStopped/adSkipped (SIMID §6.9.6, §6.9.2),
    // which must still be answered, so only fatalError (no reply, no follow-up) stops here.
    if (noReply) this.stop();
    if (type === 'Creative:getMediaState' && r.ok && !isMediaState(r.value)) return fail('bad response');
    return r as RequestResult<never>;
  }

  log(message: string): void {
    if (this._state === 'idle' || this._state === 'stopped') return;
    this.send(PREFIX + 'Creative:log', { message }, false);
  }

  handle(event: { data: unknown; source?: unknown }): void {
    if (this._state === 'idle' || this._state === 'stopped') return;
    if (this.opts.expectedSource !== undefined && event.source !== this.opts.expectedSource) return;
    const m = parseEnvelope(event.data);
    if (!m || m.sessionId !== this.sessionId) return;
    if (m.type === 'resolve' || m.type === 'reject') return this.onReply(m);
    if (!m.type.startsWith(PREFIX)) return;
    const name = m.type.slice(PREFIX.length);
    if (!Object.hasOwn(inbound, name)) return this.reply(m, false, PLAYER_MISBEHAVED, `unknown message ${name}`);
    const key = name as keyof InboundPayload;
    if ((PLAYER_REQUESTS as readonly string[]).includes(key)) return this.onPlayerRequest(m, key as PlayerRequest);
    if (this._state !== 'initialized' && this._state !== 'started') return;
    const payload = inbound[key](m.args);
    if (payload) this.emit(key, payload);
  }

  // ---- internals ----

  private send(type: string, args: object, expectReply: boolean): Promise<RequestResult> {
    const messageId = this.nextId++;
    this.opts.post(JSON.stringify({ sessionId: this.sessionId, messageId, timestamp: Date.now(), type, args }));
    if (!expectReply) return Promise.resolve({ ok: true, value: {} });
    return new Promise(resolve => {
      const timer = this.timer(() => settle(fail('timeout')), this.requestTimeoutMs);
      const settle = (r: RequestResult) => {
        this.clearTimer(timer);
        this.pending.delete(messageId);
        resolve(r);
      };
      this.pending.set(messageId, settle);
    });
  }

  private onReply(m: Envelope): void {
    const id = m.args.messageId;
    const settle = typeof id === 'number' ? this.pending.get(id) : undefined;
    if (!settle) return;
    const value = m.args.value;
    if (m.type === 'resolve') return settle({ ok: true, value: value ?? {} });
    const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    const errorCode = typeof v.errorCode === 'number' ? v.errorCode : undefined;
    const message = typeof v.message === 'string' ? v.message : typeof v.reason === 'string' ? v.reason : '';
    settle(fail(message, errorCode));
  }

  private onPlayerRequest(m: Envelope, key: PlayerRequest): void {
    const payload = inbound[key](m.args);
    if (!payload) return this.reply(m, false, PLAYER_MISBEHAVED, 'invalid payload');
    const wrongState = () => this.reply(m, false, PLAYER_MISBEHAVED, `${key} not allowed in state ${this._state}`);
    switch (key) {
      case 'Player:init': {
        if (this._state !== 'session' || this.busy) return wrongState();
        const args = payload as InitArgs;
        return this.answer(m, () => this.handlers.init?.(args), () => {
          this._env = args;
          this._state = 'initialized';
        });
      }
      case 'Player:startCreative':
        if (this._state !== 'initialized' || this.busy) return wrongState();
        return this.answer(m, () => this.handlers.startCreative?.(), () => { this._state = 'started'; });
      case 'Player:resize': {
        if (this._state !== 'initialized' && this._state !== 'started') return wrongState();
        const r = payload as InboundPayload['Player:resize'];
        if (this._env) Object.assign(this._env.environmentData, r);
        this.reply(m, true);
        return this.emit(key, r);
      }
      default: // adSkipped, adStopped, fatalError: valid in any live state
        this.reply(m, true);
        this.emit(key, payload);
        return this.stop();
    }
  }

  /** Runs a handler and sends exactly one reply: resolve on success, reject on throw/reject/timeout. */
  private answer(m: Envelope, run: () => unknown, onOk: () => void): void {
    this.busy = true;
    let done = false;
    const finish = (ok: boolean, message?: string) => {
      if (done) return;
      done = true;
      this.busy = false;
      this.clearTimer(timer);
      if (this._state === 'stopped') return;
      if (ok) onOk();
      this.reply(m, ok, CREATIVE_ERROR, message);
    };
    const timer = this.timer(() => finish(false, 'handler timeout'), this.handlerTimeoutMs);
    Promise.resolve().then(run).then(() => finish(true), e => finish(false, errText(e)));
  }

  private reply(m: Envelope, ok: boolean, errorCode = CREATIVE_ERROR, message = ''): void {
    // Protocol-level reject uses `message` (§8.2.2); per-message IDL uses `reason`. Send both.
    const value = ok ? {} : { errorCode, message, reason: message };
    this.send(ok ? 'resolve' : 'reject', { messageId: m.messageId, value }, false);
  }

  private emit(key: string, payload: unknown): void {
    for (const fn of [...(this.listeners.get(key) ?? [])]) {
      try { (fn as (p: unknown) => void)(payload); } catch { /* a listener bug must not break the session */ }
    }
  }

  private stop(): void {
    if (this._state === 'stopped') return;
    this._state = 'stopped';
    for (const settle of [...this.pending.values()]) settle(fail('session stopped'));
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.listeners.clear();
    this.opts.onDispose?.();
  }

  private timer(fn: () => void, ms: number): Timer {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
    return t;
  }

  private clearTimer(t: Timer): void {
    clearTimeout(t);
    this.timers.delete(t);
  }
}

/** Production wiring: a session talking to `window.parent` (the player) via postMessage. */
export function connectToParent(handlers?: SessionHandlers, opts: Partial<SessionOptions> = {}): SimidSession {
  const onMessage = (e: MessageEvent) => session.handle(e);
  const session: SimidSession = new SimidSession({
    ...opts,
    expectedSource: window.parent,
    post: d => window.parent.postMessage(d, '*'),
    onDispose: () => { window.removeEventListener('message', onMessage); opts.onDispose?.(); },
  }, handlers);
  window.addEventListener('message', onMessage);
  void session.start();
  return session;
}
