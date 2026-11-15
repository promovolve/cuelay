// Agency VAST samples for the vast/ tests. CDATA with surrounding whitespace, as ad servers write it.
import type { Snapshot } from './snapshot';
import { readVast } from './vast';

export const INLINE_URL = 'https://agency.example/inline.xml';

export const INLINE = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="4.2" xmlns="http://www.iab.com/VAST">
  <Ad id="agency-ad">
    <InLine>
      <AdSystem>Agency AS</AdSystem>
      <AdTitle>Spring campaign</AdTitle>
      <AdServingId>serve-1</AdServingId>
      <Impression id="i1"><![CDATA[
        https://track.agency.example/imp?cb=[CACHEBUSTING]&a=1
      ]]></Impression>
      <Impression><![CDATA[https://third.example/imp]]></Impression>
      <Error><![CDATA[https://track.agency.example/err?code=[ERRORCODE]]]></Error>
      <ViewableImpression>
        <Viewable><![CDATA[https://view.example/v]]></Viewable>
      </ViewableImpression>
      <AdVerifications>
        <Verification vendor="inline-vendor">
          <JavaScriptResource apiFramework="omid" browserOptional="true"><![CDATA[https://verify.example/inline.js]]></JavaScriptResource>
        </Verification>
      </AdVerifications>
      <Creatives>
        <Creative id="c1" adId="agency-ad">
          <UniversalAdId idRegistry="ad-id.org">ABCD1234000H</UniversalAdId>
          <Linear skipoffset="00:00:05">
            <Duration>00:00:30</Duration>
            <TrackingEvents>
              <Tracking event="start"><![CDATA[https://track.agency.example/start]]></Tracking>
              <Tracking event="firstQuartile"><![CDATA[https://track.agency.example/q1]]></Tracking>
              <Tracking event="progress" offset="00:00:05"><![CDATA[https://track.agency.example/p5]]></Tracking>
              <Tracking event="complete"><![CDATA[https://track.agency.example/complete]]></Tracking>
              <Tracking event="skip"><![CDATA[https://track.agency.example/skip]]></Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickThrough><![CDATA[ https://brand.example/landing ]]></ClickThrough>
              <ClickTracking><![CDATA[https://track.agency.example/click]]></ClickTracking>
            </VideoClicks>
            <MediaFiles>
              <MediaFile delivery="progressive" type="video/mp4" width="640" height="360" bitrate="800"><![CDATA[
                https://cdn.agency.example/spring.mp4
              ]]></MediaFile>
              <MediaFile delivery="progressive" type="application/javascript" apiFramework="VPAID" width="640" height="360"><![CDATA[https://vpaid.example/v.js]]></MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;

export const WRAPPER = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="3.0">
  <Ad id="dsp-ad">
    <Wrapper>
      <AdSystem>DSP</AdSystem>
      <VASTAdTagURI><![CDATA[ ${INLINE_URL} ]]></VASTAdTagURI>
      <Impression><![CDATA[https://dsp.example/imp]]></Impression>
      <Creatives>
        <Creative>
          <Linear>
            <TrackingEvents>
              <Tracking event="start"><![CDATA[https://dsp.example/start]]></Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickTracking><![CDATA[https://dsp.example/click]]></ClickTracking>
            </VideoClicks>
          </Linear>
        </Creative>
      </Creatives>
      <Extensions>
        <Extension type="AdVerifications">
          <AdVerifications>
            <Verification vendor="wrapper-vendor">
              <JavaScriptResource apiFramework="omid"><![CDATA[https://verify.example/wrapper.js]]></JavaScriptResource>
            </Verification>
          </AdVerifications>
        </Extension>
      </Extensions>
    </Wrapper>
  </Ad>
</VAST>`;

/** A hand-built snapshot for tests without an XML parser: a 30 s, 640×360 MP4, skippable at 5 s, one impression. */
export function plainSnapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    source: { url: 'https://agency.example/vast.xml' }, takenAt: '2026-11-15T00:00:00.000Z',
    linear: {
      adSystem: 'Agency AS', adTitle: 'Spring campaign', duration: 30, skipOffset: 5, clickThrough: 'https://brand.example/landing',
      mediaFiles: [{ url: 'https://cdn.agency.example/spring.mp4', attrs: { type: 'video/mp4', width: '640', height: '360' } }],
    },
    m: {
      impressions: ['https://track.agency.example/imp?cb=[CACHEBUSTING]'], errors: [], clickTracking: [],
      tracking: [{ event: 'start', url: 'https://track.agency.example/start' }],
      viewable: { viewable: [], notViewable: [], undetermined: [] }, verifications: [],
    },
    notes: [],
    ...over,
  };
}

/** A snapshot of INLINE, built without fetching (jsdom tests only: it parses XML). */
export function snapshotFixture(over: Partial<Snapshot> = {}): Snapshot {
  const l = readVast(INLINE);
  if (l.kind !== 'inline') throw new Error('INLINE must be inline');
  return { source: { url: INLINE_URL }, takenAt: '2026-11-15T00:00:00.000Z', linear: l.linear, m: l.m, notes: [], ...over };
}
