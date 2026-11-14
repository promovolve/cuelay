import { parseEnvelope, normalizeInit, inbound, isHttpUrl } from './messages';

const env = { sessionId: 's', messageId: 3, timestamp: 1, type: 'SIMID:Player:log', args: { message: 'x' } };

test('parseEnvelope', () => {
  expect(parseEnvelope(JSON.stringify(env))).toEqual(env);
  expect(parseEnvelope(env)).toEqual(env);
  expect(parseEnvelope({ ...env, args: undefined })?.args).toEqual({});
  for (const bad of ['not json', '{', 42, null, {}, { ...env, messageId: '3' }, { ...env, sessionId: 1 }])
    expect(parseEnvelope(bad)).toBeUndefined();
});

test('normalizeInit defaults', () => {
  const i = normalizeInit({});
  expect(i.creativeData.adParameters).toBe('');
  expect(i.environmentData.videoDimensions).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  expect(i.environmentData).toMatchObject({
    fullscreenAllowed: false, variableDurationAllowed: false,
    navigationSupport: 'notSupported', skippableState: 'notSkippable', volume: 1, muted: false,
  });
});

test('normalizeInit odd input', () => {
  const i = normalizeInit({
    environmentData: { navigationSupport: true, volume: 'loud' },
    creativeData: { adParameters: { a: 1 }, clickThruUrl: 'javascript:alert(1)' },
  });
  expect(i.environmentData.navigationSupport).toBe('notSupported');
  expect(i.environmentData.volume).toBe(1);
  expect(i.creativeData.adParameters).toBe('{"a":1}');
  expect(i.creativeData.clickThruUrl).toBeUndefined();
});

test('normalizeInit keeps valid input', () => {
  const dims = { x: 1, y: 2, width: 640, height: 360 };
  const i = normalizeInit({
    environmentData: { videoDimensions: dims, creativeDimensions: dims, fullscreenAllowed: true,
      navigationSupport: 'adHandles', skippableState: 'playerHandles', version: '1.1', volume: 0.5, muted: true },
    creativeData: { adParameters: 'not json', clickThruUrl: 'https://x.y/' },
  });
  expect(i.environmentData).toMatchObject({ videoDimensions: dims, fullscreenAllowed: true,
    navigationSupport: 'adHandles', skippableState: 'playerHandles', version: '1.1', volume: 0.5, muted: true });
  expect(i.creativeData).toEqual({ adParameters: 'not json', clickThruUrl: 'https://x.y/' });
});

test('timeupdate is exact, not rounded', () => {
  expect(inbound['Media:timeupdate']({ currentTime: 12.34 })).toEqual({ currentTime: 12.34 });
  expect(inbound['Media:timeupdate']({ currentTime: 'x' })).toBeUndefined();
});

test('isHttpUrl', () => {
  expect(isHttpUrl('https://a.b/c')).toBe(true);
  expect(isHttpUrl('http://x')).toBe(true);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '', 'nope', 42]) expect(isHttpUrl(bad)).toBe(false);
});
