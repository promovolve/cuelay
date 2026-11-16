// Reads one agency VAST document into one level of the chain: a Wrapper (where to go next, what it
// tracks) or an InLine linear ad (the video and what it tracks). URLs are kept verbatim, macros included.

export type Tracking = { event: string; offset?: string; url: string };
export type MediaFile = { url: string; attrs: Record<string, string> };
export type Measurement = {
  impressions: string[];
  errors: string[];
  tracking: Tracking[];
  clickTracking: string[];
  viewable: { viewable: string[]; notViewable: string[]; undetermined: string[] };
  /** Serialized <Verification> elements (OMID), from <AdVerifications> or <Extension type="AdVerifications">. */
  verifications: string[];
};
export type Linear = {
  adId?: string;
  adSystem: string;
  adTitle: string;
  adServingId?: string;
  universalAdId?: { registry: string; value: string };
  duration: number;
  skipOffset?: number;
  mediaFiles: MediaFile[];
  clickThrough?: string;
};
export type Level =
  | { kind: 'wrapper'; next: string; m: Measurement; notes: string[] }
  | { kind: 'inline'; linear: Linear; m: Measurement; notes: string[] };

export class VastError extends Error {
  override name = 'VastError';
}

/** `HH:MM:SS`, `HH:MM:SS.mmm`, or `N%` of `duration`. */
export function parseTime(s: string, duration?: number): number | undefined {
  const t = /^(\d+):([0-5]?\d):([0-5]?\d(?:\.\d+)?)$/.exec(s.trim());
  if (t) return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
  const p = /^(\d+(?:\.\d+)?)%$/.exec(s.trim());
  if (p && duration !== undefined && Number(p[1]) <= 100) return (duration * Number(p[1])) / 100;
  return undefined;
}

// Direct children only, by local name: a level's elements must not pick up nested ones.
const kids = (e: Element | undefined, name: string) => (e ? [...e.children].filter(c => c.localName === name) : []);
const kid = (e: Element | undefined, name: string): Element | undefined => kids(e, name)[0];
const text = (e: Element | undefined) => e?.textContent?.trim() ?? '';
const urls = (e: Element | undefined, name: string) => kids(e, name).map(text).filter(Boolean);
const attrs = (e: Element) => Object.fromEntries([...e.attributes].map(a => [a.name, a.value]));

/**
 * The player opens a ClickThrough, so it may only be http(s). A value without a leading scheme passes, so
 * agency macros in front (`[CLICK]https://…`, `%%CLICK_URL_UNESC%%https://…`) survive. Browsers drop
 * whitespace and control characters from a URL, so `java\tscript:` is checked as `javascript:`.
 */
export function clickUrlOk(s: string): boolean {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s.replace(/[\u0000- \u007f]/g, ''));
  return !scheme || /^https?$/i.test(scheme[1]);
}

const PLAYABLE =/^(video\/|application\/x-mpegurl$|application\/vnd\.apple\.mpegurl$)/i;
/** A MediaFile the snapshot keeps: a video type, never VPAID (its "video" is a script the player runs). */
export const playableMedia = (type: string | undefined, apiFramework: string | undefined): boolean =>
  PLAYABLE.test(type ?? '') && apiFramework?.toUpperCase() !== 'VPAID';

function measurement(level: Element, linear: Element | undefined): Measurement {
  const view = kid(level, 'ViewableImpression');
  const verifications = [
    ...kids(kid(level, 'AdVerifications'), 'Verification'),
    ...kids(kid(level, 'Extensions'), 'Extension')
      .filter(x => x.getAttribute('type') === 'AdVerifications')
      .flatMap(x => kids(kid(x, 'AdVerifications'), 'Verification')),
  ];
  return {
    impressions: urls(level, 'Impression'),
    errors: urls(level, 'Error'),
    tracking: kids(kid(linear, 'TrackingEvents'), 'Tracking').flatMap(t => {
      const url = text(t);
      const event = t.getAttribute('event');
      if (!url || !event) return [];
      const offset = t.getAttribute('offset');
      return [offset ? { event, offset, url } : { event, url }];
    }),
    clickTracking: urls(kid(linear, 'VideoClicks'), 'ClickTracking'),
    viewable: { viewable: urls(view, 'Viewable'), notViewable: urls(view, 'NotViewable'), undetermined: urls(view, 'ViewUndetermined') },
    verifications: verifications.map(v => new XMLSerializer().serializeToString(v)),
  };
}

const linearCreatives = (level: Element) =>
  kids(kid(level, 'Creatives'), 'Creative').flatMap(c => kids(c, 'Linear').map(l => ({ creative: c, linear: l })));

function inline(ad: Element, level: Element, notes: string[]): Level {
  const found = linearCreatives(level);
  if (!found.length) throw new VastError('no linear ad in the InLine');
  const { creative, linear } = found[0];
  const duration = parseTime(text(kid(linear, 'Duration')));
  if (duration === undefined) throw new VastError('Linear: missing or invalid Duration');
  const mediaFiles = kids(kid(linear, 'MediaFiles'), 'MediaFile')
    .filter(f => playableMedia(f.getAttribute('type') ?? undefined, f.getAttribute('apiFramework') ?? undefined) && text(f))
    .map(f => ({ url: text(f), attrs: attrs(f) }));
  if (!mediaFiles.length) throw new VastError('no playable video MediaFile (VPAID and non-video files are dropped)');
  const skip = linear.getAttribute('skipoffset');
  const uid = kid(creative, 'UniversalAdId');
  const out: Linear = {
    adSystem: text(kid(level, 'AdSystem')),
    adTitle: text(kid(level, 'AdTitle')),
    duration,
    mediaFiles,
  };
  const adId = ad.getAttribute('id');
  if (adId) out.adId = adId;
  const servingId = text(kid(level, 'AdServingId'));
  if (servingId) out.adServingId = servingId;
  if (uid && text(uid)) out.universalAdId = { registry: uid.getAttribute('idRegistry') ?? 'unknown', value: text(uid) };
  const skipOffset = skip ? parseTime(skip, duration) : undefined;
  if (skipOffset !== undefined) out.skipOffset = skipOffset;
  const clickThrough = text(kid(kid(linear, 'VideoClicks'), 'ClickThrough'));
  if (clickThrough && clickUrlOk(clickThrough)) out.clickThrough = clickThrough;
  else if (clickThrough) notes.push('ClickThrough is not an http(s) URL; it is not exported');
  // Say what the export leaves out that changes what the agency bought.
  if (skip && skipOffset === undefined) notes.push(`skipoffset "${skip}" not understood; the ad is exported non-skippable`);
  if (kid(linear, 'Icons')) notes.push('Icons (e.g. AdChoices) and their tracking are not exported');
  if (kid(kid(linear, 'MediaFiles'), 'ClosedCaptionFiles')) notes.push('ClosedCaptionFiles are not exported');
  return { kind: 'inline', linear: out, m: measurement(level, linear), notes };
}

export function readVast(xml: string): Level {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new VastError('XML parse error');
  const root = doc.documentElement;
  if (root?.localName !== 'VAST') throw new VastError(`not a VAST document (root <${root?.localName}>)`);
  const ads = kids(root, 'Ad');
  if (!ads.length) throw new VastError('no ad in the VAST (no-fill)');
  const notes = ads.length > 1 ? [`${ads.length} ads in the VAST; the first linear ad was used`] : [];
  let first: unknown;
  for (const ad of ads) {
    const wrapper = kid(ad, 'Wrapper');
    if (wrapper) {
      const next = text(kid(wrapper, 'VASTAdTagURI'));
      if (!next) throw new VastError('Wrapper without VASTAdTagURI');
      return { kind: 'wrapper', next, m: measurement(wrapper, linearCreatives(wrapper)[0]?.linear), notes };
    }
    const level = kid(ad, 'InLine');
    if (!level) continue;
    try {
      return inline(ad, level, notes);
    } catch (e) {
      first ??= e;
    }
  }
  throw first ?? new VastError('no InLine or Wrapper ad');
}

/** What one serialized <Verification> loads on the publisher's page, for the designer to see before exporting it. */
export function verificationSummary(v: string): { vendor: string; scripts: string[]; tracking: string[] } {
  let root: Element | undefined;
  try { root = new DOMParser().parseFromString(v, 'text/xml').documentElement; } catch { /* some parsers throw instead of returning a parsererror */ }
  return {
    vendor: root?.getAttribute('vendor') || 'unknown vendor',
    scripts: [...urls(root, 'JavaScriptResource'), ...urls(root, 'ExecutableResource')],
    tracking: urls(kid(root, 'TrackingEvents'), 'Tracking'),
  };
}
