import { crossed, errorReason, newPlayId } from './play-events';

test('play ids are v4 UUIDs without a secure context', () => {
  expect(newPlayId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(newPlayId(a => a.fill(255))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  expect(newPlayId()).not.toBe(newPlayId());
});
test('decode and unsupported are file errors', () => {
  expect([errorReason(3), errorReason(4)]).toEqual(['file', 'file']);
  expect([errorReason(1), errorReason(2), errorReason(undefined)]).toEqual(['playback', 'playback', 'playback']);
});
test('quartiles crossed, each once', () => {
  expect(crossed(0, 16, 30)).toEqual(['q25', 'q50']);
  expect(crossed(16, 17, 30)).toEqual([]);
  expect(crossed(0, 5, NaN)).toEqual([]);
  expect(crossed(0, 30, 30)).toEqual(['q25', 'q50', 'q75']);
  expect(crossed(20, 3, 30)).toEqual([]);
});
