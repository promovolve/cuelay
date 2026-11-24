import { Outbox, nextLoop, record, type Wire } from './outbox';

const mem = () => { let v: string | null = null; return { get: () => v, set: (s: string) => { v = s; } }; };
const ev = (event: string, at = 0): Wire => ({ event, at });

test('events survive a reload', () => {
  const s = mem();
  new Outbox(s).add({ ...ev('view', 1000), play: 'p1', loop: 'L1' });
  expect(new Outbox(s).batch(10, 1000)).toEqual([{ event: 'view', play: 'p1', loop: 'L1', age: 0 }]);
});

test('age is counted at send', () => {
  const o = new Outbox(mem());
  o.add(ev('view', 1000));
  expect(o.batch(10, 4000)[0].age).toBe(3);
  expect(o.batch(10, 500)[0].age).toBe(0); // a clock that went back is not a negative age
});

test('only confirmed events go', () => {
  const o = new Outbox(mem());
  o.add(ev('a')); o.add(ev('b')); o.add(ev('c'));
  expect(o.batch(2, 0).map(e => e.event)).toEqual(['a', 'b']);
  expect(o.batch(2, 0).map(e => e.event)).toEqual(['a', 'b']); // unconfirmed: still there
  o.confirm(2);
  expect(o.batch(2, 0).map(e => e.event)).toEqual(['c']);
});

test('over the cap, the oldest go', () => {
  const o = new Outbox(mem(), 2);
  o.add(ev('a')); o.add(ev('b')); o.add(ev('c'));
  expect(o.batch(10, 0).map(e => e.event)).toEqual(['b', 'c']);
});

test('a storage failure keeps events in memory', () => {
  const o = new Outbox({ get: () => null, set: () => { throw new Error('quota'); } });
  o.add(ev('a'));
  expect(o.batch(10, 0).map(e => e.event)).toEqual(['a']);
});

test('garbage in storage is an empty outbox', () => {
  expect(new Outbox({ get: () => '{nope', set: () => {} }).batch(10, 0)).toEqual([]);
});

test('clear empties it, for good', () => {
  const s = mem();
  const o = new Outbox(s);
  o.add(ev('a')); o.clear();
  expect(new Outbox(s).batch(10, 0)).toEqual([]);
});

test('the same list finishes the previous loop', () => {
  const a = nextLoop(undefined, 'x,y', true, () => 'L1');
  expect(a.events).toEqual([{ event: 'loop_start', loop: 'L1' }]);
  const b = nextLoop(a.state, 'x,y', true, () => 'L2');
  expect(b.events).toEqual([{ event: 'loop_end', loop: 'L1' }, { event: 'loop_start', loop: 'L2' }]);
});

test('a changed list leaves the cut-off loop unfinished', () => {
  const a = nextLoop(undefined, 'x,y', true, () => 'L1');
  expect(nextLoop(a.state, 'z', true, () => 'L2').events).toEqual([{ event: 'loop_start', loop: 'L2' }]);
});

test('a later ad starts no loop', () => {
  const a = nextLoop(undefined, 'x,y', true, () => 'L1');
  const b = nextLoop(a.state, 'x,y', false, () => 'L2');
  expect(b.events).toEqual([]);
  expect(b.state).toBe(a.state);
});

test('an attempt that starts a loop yields loop_start, then the attempt with that loop id', () => {
  const o = new Outbox(mem());
  const state = record(o, undefined, 'x,y', true, { play: 'p1', booking: 'x', event: 'attempt' }, 5000, () => 'L1');
  expect(state).toEqual({ id: 'L1', key: 'x,y' });
  expect(o.batch(10, 5000).map(({ age, ...e }) => e)).toEqual([
    { event: 'loop_start', loop: 'L1' },
    { play: 'p1', booking: 'x', event: 'attempt', loop: 'L1' },
  ]);
});
