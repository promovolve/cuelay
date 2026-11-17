// <cuelay-video slot="…">'s side of Endcapt's GET /slot/{id}: today's booked ads, one picked per page view.
// No DOM here, so it is tested in Node.
import { parseCreative, type Creative } from '../src/creative/creative';
import { isHttpUrl } from '../src/protocol/messages';

export type Ad = { videoUrl: string; creative: Creative; clickThrough?: string; adParameters: string };

/** One of the slot's ads, by `random` in [0, 1); undefined when nothing is booked today. The JSON comes from another
 *  server, so it is checked as the overlay checks a creative: a bad one throws rather than plays. */
export function pickAd(json: unknown, random: number): Ad | undefined {
  const ads = (json as { ads?: unknown } | null)?.ads;
  if (!Array.isArray(ads)) throw new Error('slot: not a slot (no ads list)');
  if (!ads.length) return undefined;
  const a = ads[Math.floor(random * ads.length)] as Record<string, unknown>;
  if (!isHttpUrl(a.video)) throw new Error('slot: the video is not an http(s) URL');
  return {
    videoUrl: a.video,
    creative: parseCreative(a.creative),
    clickThrough: isHttpUrl(a.clickThrough) ? a.clickThrough : undefined,
    adParameters: typeof a.adParameters === 'string' ? a.adParameters : '{}',
  };
}
