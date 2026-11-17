// Runs the Player track: requests player-side changes at authored times, and decides what each
// event's bound layers show. The runtime's own state decides, never the player's follow-up messages
// (IMA grants a resize without sending Player:resize).
import type { PlayerEvent } from '../creative/creative';
import type { CreativeRequest, CreativeRequestArgs, Dimensions } from '../protocol/messages';
import type { SimidSession } from '../protocol/session';
import { ease, windowPhase, type MediaClock, type Phase, type Shrink } from './timing';

export type TrackDeps = { session: SimidSession; clock: MediaClock; now: () => number; videoDuration: () => number;
  /** A `Creative:requestResize` Cuelay sent was granted: the video is now at this scale (1 = whole). */
  onVideo?: (shrinkId: string, scale: number) => void;
};

type State = 'idle' | 'pending' | 'active' | 'refused' | 'done';
/** A shrink's `step` is how far down it is (0 whole … its step count); `dir` is where it is stepping now. */
type Entry = { e: PlayerEvent; state: State; ended?: boolean; step?: number; dir?: 1 | -1; scannedAt?: number };

/** A shrink with a transition resizes this often; IMA on Chrome followed one resize a frame (docs/ima-capabilities.md). */
const STEPS_PER_SECOND = 30;
const steps = (e: Shrink): number => Math.max(1, Math.round((e.transition ?? 0) * STEPS_PER_SECOND));

export class PlayerTrack {
  private readonly entries = new Map<string, Entry>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private destroyed = false;

  constructor(events: PlayerEvent[], private readonly deps: TrackDeps) {
    for (const e of events) this.entries.set(e.id, { e, state: 'idle' });
  }

  tick(t: number): void {
    if (this.destroyed) return;
    for (const entry of this.entries.values()) {
      const { e } = entry;
      if (e.type === 'scanned') continue; // shown by `scanned()`, never asked of the player
      if (e.type === 'extend') {
        if (entry.state === 'idle') this.fire(entry);
        continue;
      }
      const end = e.at + e.duration;
      if (entry.state === 'idle' && t >= e.at) {
        if (t < end) this.fire(entry);
        else entry.state = 'done'; // first seen past its window
      } else if (entry.state === 'active' && e.type !== 'pause' && t >= end) {
        entry.state = 'done';
        this.endRequest(entry);
      }
    }
  }

  phase(id: string, t: number): Phase {
    const entry = this.entries.get(id);
    if (!entry) return 'after';
    const { e, state } = entry;
    if (e.type === 'scanned') {
      if (entry.scannedAt === undefined) return 'before';
      return this.deps.now() - entry.scannedAt < e.duration * 1000 ? 'on' : 'after';
    }
    switch (state) {
      case 'idle': case 'pending': return 'before';
      case 'active': return e.type === 'extend' && !entry.ended ? 'before' : 'on';
      case 'done': return 'after';
      case 'refused': {
        if (e.fallback === 'skip') return 'after';
        if (e.type !== 'extend') return windowPhase(t, e.at, e.at + e.duration);
        const d = this.deps.videoDuration();
        return windowPhase(t, d - e.by, d);
      }
    }
  }

  /** A scan of this ad reached the player: its scanned events' layers show for their duration, from now. */
  scanned(): void {
    if (this.destroyed) return;
    for (const entry of this.entries.values()) if (entry.e.type === 'scanned') entry.scannedAt = this.deps.now();
  }

  /** Ends a granted pause, or an extend whose layers are showing, early (its card was answered). Anything else: no-op. */
  resume(id: string): void {
    const entry = this.entries.get(id);
    if (this.destroyed || !entry || entry.state !== 'active') return;
    if (entry.e.type !== 'pause' && !(entry.e.type === 'extend' && entry.ended)) return;
    entry.state = 'done';
    this.endRequest(entry);
  }

  /** The video ended: a granted extend now shows its layers for `by` seconds, then stops the ad. */
  ended(): void {
    for (const entry of this.entries.values()) {
      const { e } = entry;
      if (e.type !== 'extend' || entry.state !== 'active' || entry.ended) continue;
      entry.ended = true;
      this.after(e.by, () => {
        if (entry.state !== 'active') return; // answered already
        entry.state = 'done';
        this.endRequest(entry);
      });
    }
  }

  /** The real video duration arrived after extend fired: re-request so the ad isn't cut short. */
  durationChanged(): void {
    for (const entry of this.entries.values()) {
      const { e } = entry;
      if (e.type !== 'extend' || entry.ended || (entry.state !== 'pending' && entry.state !== 'active')) continue;
      void this.send('Creative:requestChangeAdDuration', { duration: this.deps.videoDuration() + e.by }, `extend ${e.id}`);
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  // ---- internals ----

  private get env() { return this.deps.session.env!.environmentData; }

  private fire(entry: Entry): void {
    const { e } = entry;
    if (e.type === 'scanned') return;
    if ((e.type === 'fullscreen' && !this.env.fullscreenAllowed) || (e.type === 'extend' && !this.env.variableDurationAllowed)) {
      entry.state = 'refused';
      return this.deps.session.log(`refused ${e.type} ${e.id}: not allowed by the player`);
    }
    entry.state = 'pending';
    const sent = e.type === 'shrink' ? this.walk(entry, 1) : this.send(...this.startRequest(e), `${e.type} ${e.id}`);
    void sent.then(ok => {
      if (this.destroyed || entry.state !== 'pending') return;
      entry.state = ok ? 'active' : 'refused';
      if (!ok) entry.dir = undefined;
      if (!ok || e.type !== 'pause') return;
      this.deps.clock.pause(this.deps.now());
      this.after(e.duration, () => this.resume(e.id));
    });
  }

  private startRequest(e: Exclude<PlayerEvent, Shrink | { type: 'scanned' }>): [CreativeRequest, object] {
    switch (e.type) {
      case 'pause': return ['Creative:requestPause', {}];
      case 'mute': return ['Creative:requestChangeVolume', { volume: this.env.volume, muted: true }];
      case 'fullscreen': return ['Creative:requestFullscreen', {}];
      case 'extend': return ['Creative:requestChangeAdDuration', { duration: this.deps.videoDuration() + e.by }];
    }
  }

  private endRequest(entry: Entry): void {
    const { e } = entry;
    const label = `end ${e.type} ${e.id}`;
    switch (e.type) {
      case 'shrink': void this.walk(entry, -1); break; // back from wherever it got to
      case 'pause':
        void this.send('Creative:requestPlay', {}, label).then(ok => { if (ok) this.deps.clock.play(this.deps.now()); });
        break;
      case 'mute': void this.send('Creative:requestChangeVolume', { volume: this.env.volume, muted: false }, label); break;
      case 'fullscreen': void this.send('Creative:requestExitFullscreen', {}, label); break;
      case 'extend': void this.send('Creative:requestStop', {}, label); break;
    }
  }

  /**
   * Steps a shrink's size towards its scale (1) or back to whole (-1), one step now and the rest a frame apart
   * (no step waits for the last one's reply: IMA kept up either way). Resolves with the first step's reply.
   * A later step refused on the way down puts the video back and falls back, as a refused shrink does.
   */
  private walk(entry: Entry, dir: 1 | -1): Promise<boolean> {
    const e = entry.e as Shrink;
    const n = steps(e);
    entry.dir = dir;
    const step = (): Promise<boolean> => {
      const k = (entry.step = (entry.step ?? 0) + dir);
      const reply = this.request(e, k / n, `${dir < 0 ? 'end ' : ''}shrink ${e.id}`);
      if (k === (dir > 0 ? n : 0)) entry.dir = undefined;
      else this.after(e.transition! / n, () => { if (entry.dir === dir) void step().then(ok => { if (!ok) this.halt(entry, dir); }); });
      return reply;
    };
    return step();
  }

  private halt(entry: Entry, dir: 1 | -1): void {
    if (this.destroyed || entry.dir !== dir) return;
    entry.dir = undefined;
    if (dir < 0 || entry.state !== 'active') return;
    entry.state = 'refused';
    entry.step = 0;
    void this.request(entry.e as Shrink, 0, `end shrink ${entry.e.id}`);
  }

  /** The video `k` of the way (eased) from whole to the shrink's scale. */
  private request(e: Shrink, k: number, label: string): Promise<boolean> {
    const scale = 1 - (1 - e.scale) * ease(k);
    const mediaDimensions = this.shrunk(scale, e.corner);
    const reply = this.send('Creative:requestResize', { mediaDimensions, creativeDimensions: this.env.creativeDimensions }, label);
    // ponytail: replies are trusted in arrival order; a late reply to an earlier step could briefly set an older scale — track a request counter if a player reorders replies.
    void reply.then(ok => { if (ok && !this.destroyed) this.deps.onVideo?.(e.id, scale); });
    return reply;
  }

  /** Scale × the creative area, anchored in `corner`. */
  private shrunk(scale: number, corner: string): Dimensions {
    const c = this.env.creativeDimensions;
    const width = Math.round(c.width * scale);
    const height = Math.round(c.height * scale);
    return {
      x: c.x + (corner.endsWith('right') ? c.width - width : 0),
      y: c.y + (corner.startsWith('bottom') ? c.height - height : 0),
      width, height,
    };
  }

  private async send(type: CreativeRequest, args: object, label: string): Promise<boolean> {
    if (this.destroyed) return false;
    const r = await this.deps.session.request(type, args as CreativeRequestArgs[typeof type]);
    if (!r.ok && !this.destroyed) this.deps.session.log(`refused ${label}: ${r.errorCode ?? ''} ${r.message}`.trim());
    return r.ok;
  }

  private after(seconds: number, fn: () => void): void {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.destroyed) fn(); }, seconds * 1000);
    this.timers.add(t);
  }
}
