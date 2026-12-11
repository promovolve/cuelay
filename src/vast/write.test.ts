// @vitest-environment jsdom
import { tagAdParameters, writeVast } from './write';

test("a tag's variables go into AdParameters with the skip offset", () => {
  const xml = writeVast(tag({ variables: { price: '¥980 ]]> <x>' } }), { overlayUrl: OVERLAY, creative: fixture() });
  const ad = new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagName('AdParameters')[0];
  expect(JSON.parse(ad.textContent!)).toEqual({ skipOffset: 5, vars: { price: '¥980 ]]> <x>' } });
});
test('an answer link goes into AdParameters; none, no key', () => {
  const answers = 'https://brand.example/a?choice={choice}';
  expect(tagAdParameters(tag({ answers }))).toEqual({ skipOffset: 5, answers });
  expect('answers' in tagAdParameters(tag())).toBe(false);
});
test("a QR URL goes into AdParameters, the tag's over the ad's; none, no key", () => {
  expect(tagAdParameters(tag({ qr: 'https://t.example/' }), { qr: 'https://ad.example/' })).toEqual({ skipOffset: 5, qr: 'https://t.example/' });
  expect(tagAdParameters(tag(), { qr: 'https://ad.example/' })).toEqual({ skipOffset: 5, qr: 'https://ad.example/' });
  expect('qr' in tagAdParameters(tag())).toBe(false);
});
test("a click URL goes into AdParameters, the tag's over the ad's; none, no key", () => {
  expect(tagAdParameters(tag({ click: 'https://t.example/' }), { click: 'https://ad.example/' })).toEqual({ skipOffset: 5, click: 'https://t.example/' });
  expect(tagAdParameters(tag(), { click: 'https://ad.example/' })).toEqual({ skipOffset: 5, click: 'https://ad.example/' });
  expect('click' in tagAdParameters(tag())).toBe(false);
});
test('no variables, no vars', () => {
  expect(tagAdParameters(tag({ variables: {} }))).toEqual({ skipOffset: 5 });
  expect(tagAdParameters(tag())).toEqual({ skipOffset: 5 });
});
import { snapshot, type Snapshot } from './snapshot';
import { readVast } from './vast';
import type { Tag } from './tag';
import { INLINE, INLINE_URL, WRAPPER } from './fixtures';
import { fixture } from '../creative/fixture';
import { parseAdParameters } from '../creative/ad-parameters';

const OVERLAY = 'https://cdn.example/c/overlay.html';
let snap: Snapshot;
beforeAll(async () => {
  const docs: Record<string, string> = { 'https://dsp.example/w.xml': WRAPPER, [INLINE_URL]: INLINE };
  snap = await snapshot({ url: 'https://dsp.example/w.xml' }, { fetchText: async u => docs[u] });
});
const tag = (over: Partial<Tag> = {}): Tag => ({ id: 'news', name: 'News site', snapshot: snap, extraImpressions: ['https://extra.example/imp'], ...over });
const doc = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const inline = (xml: string) => { const l = readVast(xml); if (l.kind !== 'inline') throw new Error('not inline'); return l; };

test('round trip keeps every URL', () => {
  const l = inline(writeVast(tag(), { overlayUrl: OVERLAY, creative: fixture() }));
  expect(l.m).toEqual({ ...snap.m, impressions: [...snap.m.impressions, 'https://extra.example/imp'] });
  expect(l.linear.mediaFiles).toEqual(snap.linear.mediaFiles);
  expect(l.linear).toMatchObject({ duration: 30, skipOffset: 5, adSystem: 'Agency AS', adTitle: 'Spring campaign', adServingId: 'serve-1', universalAdId: snap.linear.universalAdId });
});

test('SIMID file and AdParameters', () => {
  const d = doc(writeVast(tag(), { overlayUrl: OVERLAY, creative: fixture() }));
  expect(d.documentElement.getAttribute('version')).toBe('4.2');
  const simid = [...d.getElementsByTagName('InteractiveCreativeFile')];
  expect(simid).toHaveLength(1);
  expect(simid[0].getAttribute('apiFramework')).toBe('SIMID');
  expect(simid[0].getAttribute('type')).toBe('text/html');
  expect(simid[0].textContent).toBe(OVERLAY);
  expect(simid[0].getAttribute('variableDuration')).toBe('false');
  expect(parseAdParameters(d.getElementsByTagName('AdParameters')[0].textContent ?? '')).toEqual({ skipOffset: 5 });
  expect(d.getElementsByTagName('Linear')[0].getAttribute('skipoffset')).toBe('00:00:05.000');
  const extend = fixture({ events: [{ id: 'x', type: 'extend', by: 5, fallback: 'skip' }] });
  const d2 = doc(writeVast(tag(), { overlayUrl: OVERLAY, creative: extend }));
  expect(d2.getElementsByTagName('InteractiveCreativeFile')[0].getAttribute('variableDuration')).toBe('true');
});

test('not skippable', () => {
  const { skipOffset: _, ...linear } = snap.linear;
  const d = doc(writeVast(tag({ snapshot: { ...snap, linear } }), { overlayUrl: OVERLAY, creative: fixture() }));
  expect(d.getElementsByTagName('Linear')[0].hasAttribute('skipoffset')).toBe(false);
  expect(d.getElementsByTagName('AdParameters')[0].textContent).toBe('{}');
});

test(']]> inside a URL', () => {
  const odd = 'https://x.example/?a=]]>&b=1';
  const l = inline(writeVast(tag({ extraImpressions: [odd] }), { overlayUrl: OVERLAY, creative: fixture() }));
  expect(l.m.impressions.at(-1)).toBe(odd);
});

test('tag click-through wins', () => {
  const l = inline(writeVast(tag({ clickThrough: 'https://brand.example/tag' }), { overlayUrl: OVERLAY, creative: fixture() }));
  expect(l.linear.clickThrough).toBe('https://brand.example/tag');
  expect(l.m.clickTracking).toEqual(snap.m.clickTracking);
  expect(inline(writeVast(tag(), { overlayUrl: OVERLAY, creative: fixture() })).linear.clickThrough).toBe('https://brand.example/landing');
});
