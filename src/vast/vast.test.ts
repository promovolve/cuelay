// @vitest-environment jsdom
import { parseTime, readVast, VastError, verificationSummary } from './vast';

test('verificationSummary', () => {
  const l = readVast(INLINE);
  expect(verificationSummary(l.m.verifications[0])).toMatchObject({ vendor: 'inline-vendor', scripts: ['https://verify.example/inline.js'] });
  // An ExecutableResource is run by the player too; its TrackingEvents are pixels viewers' browsers fire.
  expect(verificationSummary('<Verification><JavaScriptResource> https://a.example/a.js </JavaScriptResource><JavaScriptResource/><ExecutableResource>https://b.example/b.bin</ExecutableResource>'
    + '<TrackingEvents><Tracking event="verificationNotExecuted">https://t.example/vne?r=[REASON]</Tracking></TrackingEvents></Verification>'))
    .toEqual({ vendor: 'unknown vendor', scripts: ['https://a.example/a.js', 'https://b.example/b.bin'], tracking: ['https://t.example/vne?r=[REASON]'] });
  expect(verificationSummary('<Verification vendor="v"/>')).toEqual({ vendor: 'v', scripts: [], tracking: [] });
  expect(verificationSummary('not xml <')).toEqual({ vendor: 'unknown vendor', scripts: [], tracking: [] });
});
import { INLINE, INLINE_URL, WRAPPER } from './fixtures';

test('reads an inline linear', () => {
  const l = readVast(INLINE);
  if (l.kind !== 'inline') throw new Error('expected inline');
  expect(l.linear).toMatchObject({
    adId: 'agency-ad', adSystem: 'Agency AS', adTitle: 'Spring campaign', adServingId: 'serve-1',
    universalAdId: { registry: 'ad-id.org', value: 'ABCD1234000H' },
    duration: 30, skipOffset: 5, clickThrough: 'https://brand.example/landing',
  });
  expect(l.linear.mediaFiles).toEqual([{
    url: 'https://cdn.agency.example/spring.mp4',
    attrs: { delivery: 'progressive', type: 'video/mp4', width: '640', height: '360', bitrate: '800' },
  }]);
  expect(l.m.impressions).toEqual(['https://track.agency.example/imp?cb=[CACHEBUSTING]&a=1', 'https://third.example/imp']);
  expect(l.m.errors).toEqual(['https://track.agency.example/err?code=[ERRORCODE]']);
  expect(l.m.tracking.map(t => t.event)).toEqual(['start', 'firstQuartile', 'progress', 'complete', 'skip']);
  expect(l.m.tracking[2]).toEqual({ event: 'progress', offset: '00:00:05', url: 'https://track.agency.example/p5' });
  expect(l.m.tracking[0]).toEqual({ event: 'start', url: 'https://track.agency.example/start' });
  expect(l.m.clickTracking).toEqual(['https://track.agency.example/click']);
  expect(l.m.viewable).toEqual({ viewable: ['https://view.example/v'], notViewable: [], undetermined: [] });
  expect(l.m.verifications).toHaveLength(1);
  expect(l.m.verifications[0]).toMatch(/inline-vendor[\s\S]*https:\/\/verify\.example\/inline\.js/);
  expect(l.notes).toEqual([]);
});

test('reads a wrapper', () => {
  const l = readVast(WRAPPER);
  if (l.kind !== 'wrapper') throw new Error('expected wrapper');
  expect(l.next).toBe(INLINE_URL);
  expect(l.m.impressions).toEqual(['https://dsp.example/imp']);
  expect(l.m.tracking).toEqual([{ event: 'start', url: 'https://dsp.example/start' }]);
  expect(l.m.clickTracking).toEqual(['https://dsp.example/click']);
  expect(l.m.verifications).toHaveLength(1);
  expect(l.m.verifications[0]).toMatch(/wrapper-vendor/);
});

test('skipoffset forms', () => {
  expect(parseTime('00:00:07.250')).toBe(7.25);
  expect(parseTime('01:02:03')).toBe(3723);
  expect(parseTime('10%', 30)).toBe(3);
  expect(parseTime('10%')).toBeUndefined();
  expect(parseTime('bad')).toBeUndefined();
  const l = readVast(INLINE.replace(' skipoffset="00:00:05"', ''));
  expect(l.kind === 'inline' && l.linear.skipOffset).toBeUndefined();
  const pct = readVast(INLINE.replace('skipoffset="00:00:05"', 'skipoffset="50%"'));
  expect(pct.kind === 'inline' && pct.linear.skipOffset).toBe(15);
});

const onlyVpaid = INLINE.replace(/<MediaFile delivery="progressive" type="video\/mp4"[\s\S]*?<\/MediaFile>/, '');
const nonLinear = INLINE.replace(/<Linear[\s\S]*<\/Linear>/, '<NonLinearAds><NonLinear width="300" height="50"/></NonLinearAds>');

test.each([
  ['not XML', '<VAST><oops', /parse/],
  ['html', '<html><body>502</body></html>', /not a VAST/],
  ['no-fill', '<VAST version="4.2"/>', /no ad/],
  ['VPAID only', onlyVpaid, /no playable/],
  ['non-linear only', nonLinear, /no linear/],
  ['bad duration', INLINE.replace('00:00:30', 'soon'), /Duration/],
])('rejects %s', (_, xml, msg) => {
  expect(() => readVast(xml)).toThrow(VastError);
  expect(() => readVast(xml)).toThrow(msg);
});

test('dropped elements and an unreadable skipoffset leave notes', () => {
  const xml = INLINE
    .replace('<VideoClicks>', '<Icons><Icon program="AdChoices"><IconViewTracking><![CDATA[https://i.example/v]]></IconViewTracking></Icon></Icons><VideoClicks>')
    .replace('</MediaFiles>', '<ClosedCaptionFiles><ClosedCaptionFile type="text/vtt"><![CDATA[https://cc.example/a.vtt]]></ClosedCaptionFile></ClosedCaptionFiles></MediaFiles>')
    .replace('skipoffset="00:00:05"', 'skipoffset="5"');
  const l = readVast(xml);
  if (l.kind !== 'inline') throw new Error('expected inline');
  expect(l.linear.skipOffset).toBeUndefined();
  expect(l.notes).toEqual([
    expect.stringMatching(/skipoffset "5"/),
    expect.stringMatching(/Icons/),
    expect.stringMatching(/ClosedCaptionFiles/),
  ]);
});

test('a ClickThrough that is not http(s) is dropped with a note', () => {
  const l = readVast(INLINE.replace('https://brand.example/landing', 'javascript:alert(1)'));
  if (l.kind !== 'inline') throw new Error('expected inline');
  expect(l.linear.clickThrough).toBeUndefined();
  expect(l.notes).toEqual([expect.stringMatching(/ClickThrough/)]);
});

test('a pod uses the first linear ad', () => {
  const ad = /<Ad id="agency-ad">[\s\S]*<\/Ad>/.exec(INLINE)![0];
  const second = ad.replace('agency-ad', 'second').replace('Spring campaign', 'Second');
  const l = readVast(INLINE.replace('</Ad>', `</Ad>${second}`));
  if (l.kind !== 'inline') throw new Error('expected inline');
  expect(l.linear.adTitle).toBe('Spring campaign');
  expect(l.notes).toEqual([expect.stringMatching(/2 ads/)]);
});
