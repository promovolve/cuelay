// <cuelay-video slot="…">'s side of a slot server's JSON (GET /slot/{id}): today's booked ads, one picked per page view; and a
// store screen's GET /screen/state, whose ads it plays in turn (`playlist`). No DOM here, so it is tested in Node.
import { parseCreative, type Creative } from '../creative/creative';
import { isHttpUrl } from '../protocol/messages';
import { urlProblem } from '../creative/ad-parameters';

export type Ad = {
  videoUrl: string; creative: Creative; clickThrough?: string; adParameters: string; booking?: string;
  /** Where a page slot's view is sent (a slot server's `/v/{booking}`). */
  views?: string;
  /** Where a page's play events are sent: `${track}/${play}/${event}`. */
  track?: string;
};

/** One ad from a slot server's JSON. It comes from another server, so it is checked as the overlay checks a creative:
 *  a bad one throws rather than plays. */
export function checkAd(v: unknown): Ad {
  if (typeof v !== 'object' || v === null) throw new Error('an ad is not an object');
  const a = v as Record<string, unknown>;
  if (!isHttpUrl(a.video)) throw new Error('the video is not an http(s) URL');
  return {
    videoUrl: a.video,
    creative: parseCreative(a.creative),
    clickThrough: isHttpUrl(a.clickThrough) ? a.clickThrough : undefined,
    adParameters: typeof a.adParameters === 'string' ? a.adParameters : '{}',
    ...(typeof a.booking === 'string' ? { booking: a.booking } : {}),
    ...(typeof a.views === 'string' && !urlProblem(a.views) ? { views: a.views } : {}),
    ...(typeof a.track === 'string' && !urlProblem(a.track) ? { track: a.track } : {}),
  };
}

/** An exported ad.json (`<cuelay-video src>`): its `video` and every image and font `src` may be relative to the
 *  file's own URL. Checked as any ad is. */
export async function loadAdJson(url: string, fetchFn: typeof fetch = fetch): Promise<Ad> {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const json = await r.json() as Record<string, unknown> | null;
  const at = (s: string) => new URL(s, url).href;
  const ad = checkAd(json && typeof json.video === 'string' ? { ...json, video: at(json.video) } : json);
  const c = ad.creative;
  return {
    ...ad,
    creative: {
      ...c,
      fonts: c.fonts.map(f => ({ ...f, src: at(f.src) })),
      layers: c.layers.map(l => (l.content.kind === 'image' ? { ...l, content: { ...l.content, src: at(l.content.src) } } : l)),
    },
  };
}

/** One of the slot's ads, by `random` in [0, 1); undefined when nothing is booked today. */
export function pickAd(json: unknown, random: number): Ad | undefined {
  const ads = (json as { ads?: unknown } | null)?.ads;
  if (!Array.isArray(ads)) throw new Error('slot: not a slot (no ads list)');
  if (!ads.length) return undefined;
  try { return checkAd(ads[Math.floor(random * ads.length)]); } catch (e) { throw new Error(`slot: ${e instanceof Error ? e.message : e}`); }
}

/** A screen's state: its ads (a bad one is skipped, with why), and when to fetch it again: the slot's midnight,
 *  `seconds` from now by the server's clock. */
export function parseScreenState(json: unknown): { ads: Ad[]; until: string; seconds: number; skipped: string[]; name: string; token?: string } {
  const s = json as { ads?: unknown; until?: unknown; seconds?: unknown; name?: unknown; token?: unknown } | null;
  if (!Array.isArray(s?.ads)) throw new Error('screen: not a screen state (no ads list)');
  if (typeof s.until !== 'string') throw new Error('screen: no until');
  if (typeof s.seconds !== 'number' || !(s.seconds >= 0)) throw new Error('screen: no seconds');
  const ads: Ad[] = [], skipped: string[] = [];
  for (const a of s.ads) {
    try { ads.push(checkAd(a)); } catch (e) { skipped.push(e instanceof Error ? e.message : String(e)); }
  }
  return { ads, until: s.until, seconds: s.seconds, skipped, name: typeof s.name === 'string' ? s.name : '',
    token: typeof s.token === 'string' ? s.token : undefined }; // a new one, once a day
}

/** Which ad plays after `last` (the position and booking of the one played): the next position when the list
 *  still has that ad there (a booking can repeat, and own entries have none); else the one after the booking's
 *  first place in a new list; else the first. -1 for none. Restarting at the first would starve the ads at the end. */
export function nextIndex(ads: Ad[], last: { index: number; booking: string | undefined } | undefined): number {
  if (!ads.length) return -1;
  if (!last) return 0;
  if (ads[last.index] && ads[last.index].booking === last.booking) return (last.index + 1) % ads.length;
  const i = last.booking === undefined ? -1 : ads.findIndex(a => a.booking === last.booking);
  return i < 0 ? 0 : (i + 1) % ads.length;
}

/** A `scanned` event's data from the server: the booking scanned, and the seconds from the scan to its claim. */
export function parseScanned(data: string): { booking: string; age: number } {
  const d = JSON.parse(data) as { booking?: unknown; age?: unknown };
  if (typeof d.booking !== 'string') throw new Error('no booking');
  if (typeof d.age !== 'number' || !(d.age >= 0)) throw new Error('no age');
  return { booking: d.booking, age: d.age };
}

/** Was a scan `age` seconds ago made during the play put up at `startedMs` (both on the same clock as `nowMs`)?
 *  A member who logs in late must not show the reply on a later round of the same ad, to other shoppers. */
export const ofThisPlay = (startedMs: number | undefined, nowMs: number, age: number): boolean =>
  startedMs !== undefined && nowMs - age * 1000 >= startedMs;
