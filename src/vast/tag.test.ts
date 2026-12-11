// @vitest-environment jsdom
import { checkTag, parseTag, TagError, type Tag } from './tag';
import { snapshotFixture } from './fixtures';
import { fixture } from '../creative/fixture';
import type { Snapshot } from './snapshot';

const withLinear = (over: Partial<Snapshot['linear']>) => { const s = snapshotFixture(); return { ...s, linear: { ...s.linear, ...over } }; };
const codes = (s: Snapshot, c = fixture()) => checkTag(s, c).map(k => k.code);

test('matching video: no checks', () => {
  expect(checkTag(snapshotFixture(), fixture())).toEqual([]);
});

test('duration', () => {
  expect(codes(withLinear({ duration: 31.5 }))).toEqual(['duration']);
  expect(codes(withLinear({ duration: 30.8 }))).toEqual([]);
});

test('aspect', () => {
  const mp4 = (w?: string, h?: string) => [{ url: 'https://cdn.example/v.mp4', attrs: { type: 'video/mp4', ...(w ? { width: w } : {}), ...(h ? { height: h } : {}) } }];
  expect(codes(withLinear({ mediaFiles: mp4('640', '480') }))).toEqual(['aspect']);
  expect(codes(withLinear({ mediaFiles: mp4('1280', '720') }))).toEqual([]);
  expect(codes(withLinear({ mediaFiles: mp4() }))).toEqual([]);
});

test('beyond-end', () => {
  const c = fixture({ events: [
    { id: 's', type: 'shrink', at: 18, duration: 4, scale: 0.6, corner: 'top-right', fallback: 'skip' },
    { id: 'x', type: 'extend', by: 5, fallback: 'skip' },
  ] });
  c.layers[0].timing = { in: 1, out: 25 };
  const checks = checkTag(withLinear({ duration: 20 }), c).filter(k => k.code === 'beyond-end');
  expect(checks.map(k => k.message)).toEqual([expect.stringMatching(/layers\.t1/), expect.stringMatching(/events\.s/)]);
});

test('notes pass through as note checks', () => {
  expect(checkTag(snapshotFixture({ notes: ['2 ads in the VAST; the first linear ad was used'] }), fixture()))
    .toEqual([{ code: 'note', message: '2 ads in the VAST; the first linear ad was used' }]);
});

describe('parseTag', () => {
  const tag = (): Tag => ({ id: 'site-a', name: 'Site A', snapshot: snapshotFixture(), clickThrough: 'https://brand.example/a', extraImpressions: ['https://extra.example/imp?cb=[CACHEBUSTING]'] });
  /** The tag as JSON (what a project file holds), changed by `f`. */
  const changed = (f: (o: any) => void): unknown => { const o = JSON.parse(JSON.stringify(tag())); f(o); return o; };

  test('parseTag accepts a snapshot fixture tag', () => {
    expect(parseTag(changed(() => {}), 'tags[0]')).toEqual(tag());
    expect(parseTag(changed(o => { o.snapshot.source = { pasted: true }; delete o.clickThrough; }), 'tags[0]').snapshot.source).toEqual({ pasted: true });
  });

  const bad: [string, (o: any) => void, RegExp][] = [
    ['not an object', () => {}, /^t: must be an object/],
    ['an id that is not a file name', o => { o.id = '../x'; }, /^t\.id/],
    ['an empty impression url', o => { o.snapshot.m.impressions = ['']; }, /^t\.snapshot\.m\.impressions\[0\]/],
    ['a tracking entry without an event', o => { delete o.snapshot.m.tracking[0].event; }, /^t\.snapshot\.m\.tracking\[0\]\.event/],
    ['no media files', o => { o.snapshot.linear.mediaFiles = []; }, /^t\.snapshot\.linear\.mediaFiles/],
    ['a media attribute name that is markup', o => { o.snapshot.linear.mediaFiles[0].attrs = { 'x="1"><Evil a': 'y' }; }, /^t\.snapshot\.linear\.mediaFiles\[0\]\.attrs/],
    ['a media attribute value that is not a string', o => { o.snapshot.linear.mediaFiles[0].attrs.width = 640; }, /^t\.snapshot\.linear\.mediaFiles\[0\]\.attrs\.width/],
    ['a duration that is not a number', o => { o.snapshot.linear.duration = '30'; }, /^t\.snapshot\.linear\.duration/],
    ['a source that is neither a url nor pasted', o => { o.snapshot.source = {}; }, /^t\.snapshot\.source/],
    ['a verification with a second root', o => { o.snapshot.m.verifications = ['<Verification/><Verification/>']; }, /^t\.snapshot\.m\.verifications\[0\]/],
    ['a verification with a declaration in front', o => { o.snapshot.m.verifications = ['<?xml version="1.0"?><Verification/>']; }, /^t\.snapshot\.m\.verifications\[0\]/],
    ['a verification that is another element', o => { o.snapshot.m.verifications = ['<script>x</script>']; }, /^t\.snapshot\.m\.verifications\[0\]/],
    ['extraImpressions that is not an array', o => { o.extraImpressions = 'x'; }, /^t\.extraImpressions/],
    ['an empty click-through', o => { o.clickThrough = ''; }, /^t\.clickThrough/],
    ['a javascript: click-through override', o => { o.clickThrough = 'javascript:alert(1)'; }, /^t\.clickThrough/],
    ['a javascript: agency click-through', o => { o.snapshot.linear.clickThrough = 'javascript:alert(1)'; }, /^t\.snapshot\.linear\.clickThrough/],
    ['an agency click-through hiding its scheme', o => { o.snapshot.linear.clickThrough = ' java\tscript:alert(1)'; }, /^t\.snapshot\.linear\.clickThrough/],
    ['a data: agency click-through', o => { o.snapshot.linear.clickThrough = 'data:text/html,x'; }, /^t\.snapshot\.linear\.clickThrough/],
    // readVast drops these; a file must not bring back what a snapshot never keeps.
    ['a VPAID media file', o => { o.snapshot.linear.mediaFiles[0] = { url: 'https://x.example/p.js', attrs: { type: 'application/javascript', apiFramework: 'VPAID' } }; }, /^t\.snapshot\.linear\.mediaFiles\[0\]: must be a playable video file/],
    ['a VPAID-framework video', o => { o.snapshot.linear.mediaFiles[0].attrs.apiFramework = 'vpaid'; }, /^t\.snapshot\.linear\.mediaFiles\[0\]/],
    ['a media file with no type', o => { delete o.snapshot.linear.mediaFiles[0].attrs.type; }, /^t\.snapshot\.linear\.mediaFiles\[0\]/],
  ];
  test('an answer link is kept when usable, refused with the reason otherwise', () => {
    const link = 'https://brand.example/a?card={card}&choice={choice}';
    expect(parseTag(changed(o => { o.answers = link; }), 't').answers).toBe(link);
    expect(() => parseTag(changed(o => { o.answers = 'https://brand.example/a'; }), 't')).toThrow('t.answers: must contain {choice}');
    expect(() => parseTag(changed(o => { o.answers = 'javascript:x//{choice}'; }), 't')).toThrow('t.answers: must be an http(s) URL');
    expect(() => parseTag(changed(o => { o.answers = 3; }), 't')).toThrow('t.answers: must be a string');
  });
  test('a QR URL is kept when the ad can load it, refused with the reason otherwise', () => {
    expect(parseTag(changed(o => { o.qr = 'https://shop.example/scan'; }), 't').qr).toBe('https://shop.example/scan');
    expect(() => parseTag(changed(o => { o.qr = 'http://shop.example/'; }), 't')).toThrow('t.qr: must be https (http only for localhost)');
    expect(() => parseTag(changed(o => { o.qr = 3; }), 't')).toThrow('t.qr: must be a string');
  });
  test('a click URL is kept when the ad can load it, refused with the reason otherwise', () => {
    expect(parseTag(changed(o => { o.click = 'https://shop.example/tap'; }), 't').click).toBe('https://shop.example/tap');
    expect(() => parseTag(changed(o => { o.click = 'http://shop.example/'; }), 't')).toThrow('t.click: must be https (http only for localhost)');
  });
  test('an agency click-through may start with a macro', () => {
    for (const u of ['[CLICK]https://brand.example/a', '%%CLICK_URL_UNESC%%https://brand.example/a', 'HTTPS://brand.example/a'])
      expect(parseTag(changed(o => { o.snapshot.linear.clickThrough = u; }), 't').snapshot.linear.clickThrough).toBe(u);
  });
  test.each(bad)('rejects %s', (name, f, pattern) => {
    const v = name === 'not an object' ? 3 : changed(f);
    expect(() => parseTag(v, 't')).toThrow(TagError);
    expect(() => parseTag(v, 't')).toThrow(pattern);
  });

  test('parseTag: variables', () => {
    const raw = changed(() => {}) as object;
    expect(parseTag({ ...raw, variables: { price: 'x' } }, 'tags[0]').variables).toEqual({ price: 'x' });
    expect(parseTag(raw, 'tags[0]').variables).toBeUndefined();
    expect(() => parseTag({ ...raw, variables: { 'bad name': 'x' } }, 'tags[0]')).toThrow('tags[0].variables: "bad name" is not a variable name');
    expect(() => parseTag({ ...raw, variables: { price: 3 } }, 'tags[0]')).toThrow('tags[0].variables.price: must be a string');
    expect(() => parseTag({ ...raw, variables: [] }, 'tags[0]')).toThrow('tags[0].variables: must be an object');
  });
});

test('checkTag warns for each variable the creative uses and the tag lacks', () => {
  const c = fixture();
  c.layers[0].content = { ...c.layers[0].content, text: 'Now {price} at {store}' } as typeof c.layers[0]['content'];
  expect(checkTag(snapshotFixture(), c, { store: 'Shibuya' }).filter(x => x.code === 'variable'))
    .toEqual([{ code: 'variable', message: 'the creative uses {price}; this tag has no value for it' }]);
  expect(codes(snapshotFixture(), c)).toEqual(['variable', 'variable']);
  c.layers[0].content = { ...c.layers[0].content, text: '{toString}' } as typeof c.layers[0]['content'];
  expect(codes(snapshotFixture(), c)).toEqual(['variable']);
});
