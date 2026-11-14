// What is visible when, on the video's clock.
import type { Layer } from '../creative/creative';

export type Phase = 'before' | 'on' | 'after';

/** `start ≤ t < end`. */
export function windowPhase(t: number, start: number, end: number): Phase {
  return t < start ? 'before' : t < end ? 'on' : 'after';
}

export function layerPhase(layer: Layer, t: number, eventPhase: (id: string) => Phase): Phase {
  const w = layer.timing;
  return 'event' in w ? eventPhase(w.event) : windowPhase(t, w.in, w.out);
}

/**
 * The video's time between player updates (~4 per second on IMA). While playing it runs on the
 * wall clock from the last update, capped at `maxLeadS` ahead of it so a stall can't run away.
 */
export class MediaClock {
  private t = 0;       // seconds at `stamp`
  private synced = 0;  // last t the player reported
  private stamp = 0;   // ms
  private playing = false;

  constructor(private readonly maxLeadS = 0.5) {}

  /** A player time update. A time different from the last one means the video is playing. */
  sync(t: number, nowMs: number): void {
    if (t !== this.synced) this.playing = true;
    this.t = this.synced = t;
    this.stamp = nowMs;
  }

  play(nowMs: number): void {
    if (this.playing) return;
    this.stamp = nowMs;
    this.playing = true;
  }

  pause(nowMs: number): void {
    if (!this.playing) return;
    this.t = this.time(nowMs);
    this.stamp = nowMs;
    this.playing = false;
  }

  time(nowMs: number): number {
    if (!this.playing) return this.t;
    return Math.min(this.t + (nowMs - this.stamp) / 1000, this.synced + this.maxLeadS);
  }
}
