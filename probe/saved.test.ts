import { fixture } from '../src/creative/fixture';
import type { Ad } from '../src/player/slot';
import { playable, SavedList, type Saved } from './saved';

const own: Ad = { videoUrl: 'https://cdn.example/own.mp4', creative: fixture(), adParameters: '{}' };
const booked = (id: string): Ad => ({ ...own, videoUrl: `https://cdn.example/${id}.mp4`, booking: id });
const s: Saved = { ads: [booked('x'), own], at: 1_000, until: 10_000 };

test('a current list plays as received', () => expect(playable(s, 5_000)).toEqual({ ads: s.ads, kind: 'saved' }));
test('from its until on, only the store’s own videos', () => expect(playable(s, 10_000)).toEqual({ ads: [own], kind: 'own' }));
test('a clock before the time the list came is out of date: no brand plays', () =>
  expect(playable(s, 999)).toEqual({ ads: [own], kind: 'own' }));
test('out of date with no own videos: nothing', () =>
  expect(playable({ ...s, ads: [booked('x')] }, 20_000)).toEqual({ ads: [], kind: 'none' }));
test('no saved list: nothing', () => expect(playable(undefined, 0)).toEqual({ ads: [], kind: 'none' }));

test('SavedList keeps a list, reads junk as none, and clears', () => {
  let v: string | null = null;
  const list = new SavedList({ get: () => v, set: x => { v = x; } });
  expect(list.get()).toBeUndefined();
  list.put(s);
  expect(new SavedList({ get: () => v, set: () => {} }).get()).toEqual(s);
  v = '{';
  expect(list.get()).toBeUndefined();
  v = '{"ads": 1}';
  expect(list.get()).toBeUndefined();
  list.put(s);
  list.clear();
  expect(list.get()).toBeUndefined();
});

test('a store that cannot be written loses the list, not the screen', () => {
  const list = new SavedList({ get: () => null, set: () => { throw new Error('full'); } });
  expect(() => list.put(s)).not.toThrow();
});
