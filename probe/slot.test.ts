import { fixture } from '../src/creative/fixture';
import { pickAd } from './slot';

const ad = (video: string, over: Record<string, unknown> = {}) => ({
  booking: video, video, clickThrough: 'https://brand.example/', adParameters: '{"skipOffset":5}', creative: fixture(), ...over,
});

test('picks one of the booked ads by the random number', () => {
  const json = { slot: 's', ads: [ad('https://cdn.example/a.mp4'), ad('https://cdn.example/b.mp4')] };
  expect(pickAd(json, 0)?.videoUrl).toBe('https://cdn.example/a.mp4');
  expect(pickAd(json, 0.99)?.videoUrl).toBe('https://cdn.example/b.mp4');
  expect(pickAd(json, 0)).toEqual({
    videoUrl: 'https://cdn.example/a.mp4', creative: fixture(), clickThrough: 'https://brand.example/', adParameters: '{"skipOffset":5}',
  });
});

test('nothing booked is no ad', () => {
  expect(pickAd({ slot: 's', ads: [] }, 0.5)).toBeUndefined();
});

test('a video that is not http(s) is refused', () => {
  expect(() => pickAd({ ads: [ad('javascript:alert(1)')] }, 0)).toThrow(/^slot: /);
});

test('a creative that does not parse is refused', () => {
  expect(() => pickAd({ ads: [ad('https://cdn.example/a.mp4', { creative: { version: 2 } })] }, 0)).toThrow(/version/);
});

test('a click-through that is not http(s) is dropped', () => {
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { clickThrough: 'javascript:x' })] }, 0)?.clickThrough).toBeUndefined();
  expect(pickAd({ ads: [ad('https://cdn.example/a.mp4', { clickThrough: null })] }, 0)?.clickThrough).toBeUndefined();
});

test('JSON that is not a slot is refused', () => {
  expect(() => pickAd({ error: 'no such slot' }, 0)).toThrow(/^slot: /);
  expect(() => pickAd(null, 0)).toThrow(/^slot: /);
});
