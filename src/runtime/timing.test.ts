import { MediaClock, ease, layerPhase, shrinkScaleAt, windowPhase, type Phase } from './timing';
import { fixture } from '../creative/fixture';

test('shrinkScaleAt: a transition longer than the shrink walks back from where it got to', () => {
  const e = { type: 'shrink', at: 5, duration: 1, scale: 0.6, transition: 2 } as Parameters<typeof shrinkScaleAt>[0];
  const down = (k: number) => 1 - 0.4 * ease(k);
  expect(shrinkScaleAt(e, 5.5)).toBeCloseTo(down(0.25));
  expect(shrinkScaleAt(e, 6)).toBeCloseTo(down(0.5));
  expect(shrinkScaleAt(e, 6.5)).toBeCloseTo(down(0.25));
  expect(shrinkScaleAt(e, 7)).toBe(1);
  expect(Math.abs(shrinkScaleAt(e, 6 - 1e-9) - shrinkScaleAt(e, 6))).toBeLessThan(1e-6);
});

test('shrinkScaleAt follows the transition down and back', () => {
  const e = { type: 'shrink', at: 5, duration: 3, scale: 0.6, transition: 1 } as Parameters<typeof shrinkScaleAt>[0];
  const at = (t: number) => shrinkScaleAt(e, t);
  expect(at(4.9)).toBe(1);
  expect(at(5.5)).toBeCloseTo(0.8);
  expect(at(6)).toBeCloseTo(0.6);
  expect(at(7.9)).toBeCloseTo(0.6);
  expect(at(8.5)).toBeCloseTo(0.8);
  expect(at(9)).toBe(1);
  const cut = { ...e, transition: undefined };
  expect(shrinkScaleAt(cut, 5)).toBeCloseTo(0.6);
  expect(shrinkScaleAt(cut, 8)).toBe(1);
});

test('windowPhase: start inclusive, end exclusive', () => {
  expect(windowPhase(0.99, 1, 2)).toBe('before');
  expect(windowPhase(1, 1, 2)).toBe('on');
  expect(windowPhase(2, 1, 2)).toBe('after');
});

test('layerPhase: windowed layers use their window, bound layers ask the event', () => {
  const windowed = fixture().layers[0];
  expect(layerPhase(windowed, 1.5, () => 'after')).toBe('on');
  const bound = { ...windowed, timing: { event: 'e1' } };
  const asked: string[] = [];
  const phase = (id: string): Phase => { asked.push(id); return 'on'; };
  expect(layerPhase(bound, 99, phase)).toBe('on');
  expect(asked).toEqual(['e1']);
});

test('clock interpolates while playing, capped at maxLead', () => {
  const c = new MediaClock();
  c.sync(10, 0);
  expect(c.time(100)).toBeCloseTo(10.1);
  expect(c.time(5000)).toBeCloseTo(10.5);
});

test('clock freezes on pause and resumes from there', () => {
  const c = new MediaClock();
  c.sync(10, 0);
  c.pause(200);
  expect(c.time(1000)).toBeCloseTo(10.2);
  c.play(1000);
  expect(c.time(1100)).toBeCloseTo(10.3);
});

test('a sync with the same t keeps a paused clock paused', () => {
  const c = new MediaClock();
  c.sync(10, 0);
  c.pause(0);
  c.sync(10, 500);
  expect(c.time(2000)).toBe(10);
});

test('an advancing sync starts the clock (no Media:play needed)', () => {
  const c = new MediaClock();
  c.sync(0, 0);
  expect(c.time(1000)).toBe(0);
  c.sync(0.25, 1000);
  expect(c.time(1100)).toBeCloseTo(0.35);
});

test('seek back jumps', () => {
  const c = new MediaClock();
  c.sync(10, 0);
  c.sync(3, 2000);
  expect(c.time(2000)).toBe(3);
});
