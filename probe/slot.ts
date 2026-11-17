// <cuelay-video slot="…">'s side of Endcapt's GET /slot/{id}: today's booked ads, one picked per page view; and a
// store screen's GET /screen/state, whose ads it plays in turn (`playlist`). No DOM here, so it is tested in Node.
import { parseCreative, type Creative } from '../src/creative/creative';
import { isHttpUrl } from '../src/protocol/messages';

export type Ad = { videoUrl: string; creative: Creative; clickThrough?: string; adParameters: string; booking?: string };

/** One ad from Endcapt's JSON. It comes from another server, so it is checked as the overlay checks a creative:
 *  a bad one throws rather than plays. */
export function checkAd(v: unknown): Ad {
  if (typeof v !== 'object' || v === null) throw new Error('slot: an ad is not an object');
  const a = v as Record<string, unknown>;
  if (!isHttpUrl(a.video)) throw new Error('slot: the video is not an http(s) URL');
  return {
    videoUrl: a.video,
    creative: parseCreative(a.creative),
    clickThrough: isHttpUrl(a.clickThrough) ? a.clickThrough : undefined,
    adParameters: typeof a.adParameters === 'string' ? a.adParameters : '{}',
    ...(typeof a.booking === 'string' ? { booking: a.booking } : {}),
  };
}

/** One of the slot's ads, by `random` in [0, 1); undefined when nothing is booked today. */
export function pickAd(json: unknown, random: number): Ad | undefined {
  const ads = (json as { ads?: unknown } | null)?.ads;
  if (!Array.isArray(ads)) throw new Error('slot: not a slot (no ads list)');
  if (!ads.length) return undefined;
  return checkAd(ads[Math.floor(random * ads.length)]);
}

/** A screen's state: its ads (a bad one is skipped, with why), and when to fetch it again (the slot's midnight). */
export function parseScreenState(json: unknown): { ads: Ad[]; until: string; skipped: string[] } {
  const s = json as { ads?: unknown; until?: unknown } | null;
  if (!Array.isArray(s?.ads)) throw new Error('screen: not a screen state (no ads list)');
  if (typeof s.until !== 'string') throw new Error('screen: no until');
  const ads: Ad[] = [], skipped: string[] = [];
  for (const a of s.ads) {
    try { ads.push(checkAd(a)); } catch (e) { skipped.push(e instanceof Error ? e.message : String(e)); }
  }
  return { ads, until: s.until, skipped };
}

/** Which ad plays after `playing` (a booking id): the one after it, wrapping round; the first if it's gone or
 *  nothing played yet; -1 for none. Restarting at the first on every change would starve the ads at the end. */
export function nextIndex(ads: Ad[], playing: string | undefined): number {
  if (!ads.length) return -1;
  const i = ads.findIndex(a => a.booking !== undefined && a.booking === playing);
  return i < 0 ? 0 : (i + 1) % ads.length;
}
