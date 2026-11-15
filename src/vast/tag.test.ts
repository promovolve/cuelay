// @vitest-environment jsdom
import { checkTag } from './tag';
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
