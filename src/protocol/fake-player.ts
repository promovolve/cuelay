// Player side of SIMID, for tests and the editor preview.
import {
  PREFIX, PLAYER_ERROR, NO_REPLY, parseEnvelope,
  type CreativeRequest, type Dimensions, type EnvironmentData, type Envelope, type MediaState,
  type PlayerNotification,
} from './messages';
import { SimidSession, type SessionHandlers, type SessionOptions } from './session';

export type Policy = 'resolve' | 'reject' | 'ignore' | { delayMs: number };
export type Reply = { type: 'resolve' | 'reject' | 'timeout'; value?: unknown };

export type FakePlayerOptions = {
  post: (data: string) => void;
  env?: Partial<EnvironmentData>;
  mediaState?: Partial<MediaState>;
  policy?: Partial<Record<CreativeRequest, Policy>>;
  replyTimeoutMs?: number;
  /** Called after a creative request is resolved (the preview applies it to its video). */
  onGranted?: (type: CreativeRequest, args: Record<string, unknown>) => void;
  /** Called with each Creative:log message. */
  onLog?: (message: string) => void;
};

const DEFAULT_ENV: EnvironmentData = {
  videoDimensions: { x: 0, y: 0, width: 640, height: 360 },
  creativeDimensions: { x: 0, y: 0, width: 640, height: 360 },
  fullscreen: false,
  fullscreenAllowed: true,
  variableDurationAllowed: true,
  skippableState: 'notSkippable',
  navigationSupport: 'playerHandles',
  version: '1.1',
  muted: false,
  volume: 1,
};

const DEFAULT_MEDIA: MediaState = {
  currentSrc: '', currentTime: 0, duration: 30, muted: false, paused: false, volume: 1, fullscreen: false,
};

export class FakePlayer {
  /** Reject every creative request (the preview's "refusing player" switch). */
  refuseAll = false;
  readonly received: Envelope[] = [];
  private sessionId = '';
  private nextId = 0;
  private readonly pending = new Map<number, (r: Reply) => void>();
  private readonly replyTimeoutMs: number;

  constructor(private readonly opts: FakePlayerOptions) {
    this.replyTimeoutMs = opts.replyTimeoutMs ?? 2000;
  }

  handle(event: { data: unknown }): void {
    const m = parseEnvelope(event.data);
    if (!m) return;
    this.received.push(m);
    if (m.type === 'createSession') {
      this.sessionId = m.sessionId;
      return this.reply(m, true);
    }
    if (m.sessionId !== this.sessionId) return;
    if (m.type === 'resolve' || m.type === 'reject') {
      const id = m.args.messageId;
      if (typeof id === 'number') this.pending.get(id)?.({ type: m.type, value: m.args.value });
      return;
    }
    if (!m.type.startsWith(PREFIX)) return;
    const type = m.type.slice(PREFIX.length) as CreativeRequest;
    if ((type as string) === 'Creative:log') return this.opts.onLog?.(String(m.args.message));
    if (NO_REPLY.includes(type)) return;
    const policy = this.refuseAll ? 'reject' : this.opts.policy?.[type] ?? 'resolve';
    if (policy === 'ignore') return;
    if (policy === 'reject') return this.reply(m, false, { errorCode: PLAYER_ERROR, message: 'refused' });
    if (policy === 'resolve') return this.accept(m, type);
    setTimeout(() => this.accept(m, type), policy.delayMs);
  }

  init(adParameters: string, clickThruUrl?: string): Promise<Reply> {
    const creativeData: Record<string, string> = { adParameters };
    if (clickThruUrl !== undefined) creativeData.clickThruUrl = clickThruUrl;
    return this.request('Player:init', { environmentData: { ...DEFAULT_ENV, ...this.opts.env }, creativeData });
  }

  startCreative(): Promise<Reply> { return this.request('Player:startCreative', {}); }

  timeupdate(currentTime: number): void { this.send(PREFIX + 'Media:timeupdate', { currentTime }); }

  /** Any notification the player sends without expecting an answer (Media:*, Player:log, …). */
  notify(type: PlayerNotification, args: object = {}): void { this.send(PREFIX + type, args); }

  resize(video: Dimensions, creative: Dimensions, fullscreen = false): Promise<Reply> {
    return this.request('Player:resize', { videoDimensions: video, creativeDimensions: creative, fullscreen });
  }

  stop(code = 0): Promise<Reply> { return this.request('Player:adStopped', { code }); }

  sendRaw(data: unknown): void { this.opts.post(typeof data === 'string' ? data : JSON.stringify(data)); }

  private accept(m: Envelope, type: CreativeRequest): void {
    if (type === 'Creative:getMediaState') return this.reply(m, true, { ...DEFAULT_MEDIA, ...this.opts.mediaState });
    this.reply(m, true);
    this.opts.onGranted?.(type, m.args);
    // Real players end the ad after granting these (SIMID §6.9.6 stop, §6.9.2 skip).
    if (type === 'Creative:requestStop') void this.stop(4);
    if (type === 'Creative:requestSkip') void this.request('Player:adSkipped', {});
    if (type === 'Creative:requestResize') {
      // Real players announce the new layout after honouring a resize.
      void this.resize(
        (m.args.mediaDimensions ?? m.args.videoDimensions) as Dimensions,
        m.args.creativeDimensions as Dimensions,
      );
    }
  }

  private request(type: string, args: object): Promise<Reply> {
    const messageId = this.send(PREFIX + type, args);
    return new Promise(resolve => {
      const timer = setTimeout(() => settle({ type: 'timeout' }), this.replyTimeoutMs);
      const settle = (r: Reply) => {
        clearTimeout(timer);
        this.pending.delete(messageId);
        resolve(r);
      };
      this.pending.set(messageId, settle);
    });
  }

  private reply(m: Envelope, ok: boolean, value: object = {}): void {
    this.send(ok ? 'resolve' : 'reject', { messageId: m.messageId, value });
  }

  private send(type: string, args: object): number {
    const messageId = this.nextId++;
    this.opts.post(JSON.stringify({ sessionId: this.sessionId, messageId, timestamp: Date.now(), type, args }));
    return messageId;
  }
}

/** A session and a fake player wired together with async (microtask) delivery, like postMessage. */
export function pair(
  sessionOpts: Partial<SessionOptions> = {},
  handlers: SessionHandlers = {},
  playerOpts: Partial<FakePlayerOptions> = {},
): { session: SimidSession; player: FakePlayer } {
  const session: SimidSession = new SimidSession(
    { ...sessionOpts, post: d => queueMicrotask(() => player.handle({ data: d })) }, handlers);
  const player: FakePlayer = new FakePlayer(
    { ...playerOpts, post: d => queueMicrotask(() => session.handle({ data: d })) });
  return { session, player };
}
