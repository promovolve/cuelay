// Runs the Player track: requests player-side changes at authored times, and decides what each
// event's bound layers show. The runtime's own state decides, never the player's follow-up messages
// (IMA grants a resize without sending Player:resize).
import type { PlayerEvent } from '../creative/creative';
import type { CreativeRequest, CreativeRequestArgs, Dimensions } from '../protocol/messages';
import type { SimidSession } from '../protocol/session';
import { windowPhase, type MediaClock, type Phase } from './timing';

export type TrackDeps = { session: SimidSession; clock: MediaClock; now: () => number; videoDuration: () => number };

type State = 'idle' | 'pending' | 'active' | 'refused' | 'done';
type Entry = { e: PlayerEvent; state: State; ended?: boolean };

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

  /** Ends a granted pause early (its card was answered). Anything else: no-op. */
  resume(id: string): void {
    const entry = this.entries.get(id);
    if (this.destroyed || !entry || entry.e.type !== 'pause' || entry.state !== 'active') return;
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
    if ((e.type === 'fullscreen' && !this.env.fullscreenAllowed) || (e.type === 'extend' && !this.env.variableDurationAllowed)) {
      entry.state = 'refused';
      return this.deps.session.log(`refused ${e.type} ${e.id}: not allowed by the player`);
    }
    entry.state = 'pending';
    const start = this.startRequest(e);
    void this.send(start[0], start[1], `${e.type} ${e.id}`).then(ok => {
      if (this.destroyed || entry.state !== 'pending') return;
      entry.state = ok ? 'active' : 'refused';
      if (!ok || e.type !== 'pause') return;
      this.deps.clock.pause(this.deps.now());
      this.after(e.duration, () => this.resume(e.id));
    });
  }

  private startRequest(e: PlayerEvent): [CreativeRequest, object] {
    switch (e.type) {
      case 'shrink': return ['Creative:requestResize', { mediaDimensions: this.shrunk(e.scale, e.corner), creativeDimensions: this.env.creativeDimensions }];
      case 'pause': return ['Creative:requestPause', {}];
      case 'mute': return ['Creative:requestChangeVolume', { volume: this.env.volume, muted: true }];
      case 'fullscreen': return ['Creative:requestFullscreen', {}];
      case 'extend': return ['Creative:requestChangeAdDuration', { duration: this.deps.videoDuration() + e.by }];
    }
  }

  private endRequest({ e }: Entry): void {
    const label = `end ${e.type} ${e.id}`;
    const c = this.env.creativeDimensions;
    switch (e.type) {
      case 'shrink': void this.send('Creative:requestResize', { mediaDimensions: { ...c }, creativeDimensions: c }, label); break;
      case 'pause':
        void this.send('Creative:requestPlay', {}, label).then(ok => { if (ok) this.deps.clock.play(this.deps.now()); });
        break;
      case 'mute': void this.send('Creative:requestChangeVolume', { volume: this.env.volume, muted: false }, label); break;
      case 'fullscreen': void this.send('Creative:requestExitFullscreen', {}, label); break;
      case 'extend': void this.send('Creative:requestStop', {}, label); break;
    }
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
