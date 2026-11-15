// A Tag is one place the creative runs (§5.2), and the snapshot checks against the reference video (§6.4).
// Checks warn; they never block export.
import type { Creative } from '../creative/creative';
import type { Snapshot } from './snapshot';

export type Tag = {
  /** File name of the exported VAST: `vast/{id}.xml`. Matches /^[a-z0-9][a-z0-9-]*$/. */
  id: string;
  name: string;
  snapshot: Snapshot;
  /** Overrides the agency's ClickThrough; the agency's ClickTracking always stays. */
  clickThrough?: string;
  /** The Tag's extra tracking URLs, written as extra <Impression>s. */
  extraImpressions: string[];
};

export type Check = { code: 'duration' | 'aspect' | 'beyond-end' | 'note'; message: string };

const DURATION_TOLERANCE = 1; // s: VAST durations are often whole seconds
const ASPECT_TOLERANCE = 0.02;

export function checkTag(s: Snapshot, c: Creative): Check[] {
  const out: Check[] = [];
  const d = s.linear.duration;
  if (Math.abs(d - c.duration) > DURATION_TOLERANCE) {
    out.push({ code: 'duration', message: `the tag's video is ${d} s; the creative was designed on ${c.duration} s` });
  }
  const sized = s.linear.mediaFiles.find(f => Number(f.attrs.width) > 0 && Number(f.attrs.height) > 0);
  if (sized) {
    const tag = Number(sized.attrs.width) / Number(sized.attrs.height);
    const ref = c.frame.width / c.frame.height;
    if (Math.abs(tag / ref - 1) > ASPECT_TOLERANCE) {
      out.push({ code: 'aspect', message: `the tag's video is ${sized.attrs.width}×${sized.attrs.height}; the creative frame is ${c.frame.width}×${c.frame.height}` });
    }
  }
  for (const l of c.layers) {
    if ('out' in l.timing && l.timing.out > d) out.push({ code: 'beyond-end', message: `layers.${l.id} ends at ${l.timing.out} s, after the video (${d} s)` });
  }
  for (const e of c.events) {
    if (e.type !== 'extend' && e.at + e.duration > d) out.push({ code: 'beyond-end', message: `events.${e.id} ends at ${e.at + e.duration} s, after the video (${d} s)` });
  }
  for (const n of s.notes) out.push({ code: 'note', message: n });
  return out;
}
