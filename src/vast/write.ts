// Writes the static Inline VAST for one tag (§6.4): the agency's video files and every tracking URL of the
// snapshot, verbatim, plus our SIMID file with the tag config in AdParameters.
import type { Creative } from '../creative/creative';
import type { AdParameters } from '../creative/ad-parameters';
import { tagVariables } from '../project/ad';
import type { AdSettings } from '../project/project';
import { tagClickThrough, type Tag } from './tag';

/** CDATA section that survives `]]>` in the text. */
export const cdata = (s: string) => `<![CDATA[${s.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
const attr = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const el = (name: string, text: string, attrs = '') => `<${name}${attrs}>${cdata(text)}</${name}>`;
const all = (name: string, urls: string[]) => urls.map(u => el(name, u)).join('');

const pad = (n: number) => String(n).padStart(2, '0');
function hms(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${((ms % 60_000) / 1000).toFixed(3).padStart(6, '0')}`;
}

/** The tag config the runtime reads from AdParameters (§6.4): the skip offset and the text variables. */
export function tagAdParameters(tag: Tag, ad: AdSettings = {}): AdParameters {
  const vars = tagVariables(tag, ad);
  const answers = tag.answers ?? ad.answers;
  const qr = tag.qr ?? ad.qr, click = tag.click ?? ad.click;
  const { skipOffset } = tag.snapshot.linear;
  return {
    ...(skipOffset === undefined ? {} : { skipOffset }),
    ...(Object.keys(vars).length ? { vars } : {}),
    ...(answers ? { answers } : {}),
    ...(qr ? { qr } : {}),
    ...(click ? { click } : {}),
  };
}

export function writeVast(tag: Tag, o: { overlayUrl: string; creative: Creative; ad?: AdSettings }): string {
  const { linear: l, m } = tag.snapshot;
  const variable = o.creative.events.some(e => e.type === 'extend');
  const clickThrough = tagClickThrough(tag);
  const v = m.viewable;
  const viewable = v.viewable.length + v.notViewable.length + v.undetermined.length
    ? `<ViewableImpression>${all('Viewable', v.viewable)}${all('NotViewable', v.notViewable)}${all('ViewUndetermined', v.undetermined)}</ViewableImpression>`
    : '';
  const verifications = m.verifications.length ? `<AdVerifications>${m.verifications.join('')}</AdVerifications>` : '';
  const uid = l.universalAdId ?? { registry: 'unknown', value: 'unknown' };
  const media = l.mediaFiles
    .map(f => el('MediaFile', f.url, Object.entries(f.attrs).map(([k, val]) => ` ${k}="${attr(val)}"`).join('')))
    .join('');
  const tracking = m.tracking.map(t => el('Tracking', t.url, ` event="${attr(t.event)}"${t.offset ? ` offset="${attr(t.offset)}"` : ''}`)).join('');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<VAST version="4.2"><Ad id="${attr(l.adId ?? tag.id)}"><InLine>`,
    el('AdSystem', l.adSystem), el('AdTitle', l.adTitle), el('AdServingId', l.adServingId ?? `cuelay-${tag.id}`),
    all('Impression', [...m.impressions, ...tag.extraImpressions]),
    all('Error', m.errors),
    viewable, verifications,
    `<Creatives><Creative sequence="1">`,
    el('UniversalAdId', uid.value, ` idRegistry="${attr(uid.registry)}"`),
    `<Linear${l.skipOffset === undefined ? '' : ` skipoffset="${hms(l.skipOffset)}"`}>`,
    `<Duration>${hms(l.duration)}</Duration>`,
    el('AdParameters', JSON.stringify(tagAdParameters(tag, o.ad)), ' xmlEncoded="false"'),
    `<MediaFiles>${media}`,
    el('InteractiveCreativeFile', o.overlayUrl, ` type="text/html" apiFramework="SIMID" variableDuration="${variable}"`),
    `</MediaFiles>`,
    `<TrackingEvents>${tracking}</TrackingEvents>`,
    `<VideoClicks>${clickThrough ? el('ClickThrough', clickThrough) : ''}${all('ClickTracking', m.clickTracking)}</VideoClicks>`,
    `</Linear></Creative></Creatives></InLine></Ad></VAST>`,
    '',
  ].join('\n');
}
