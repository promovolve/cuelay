import { PlayerTrack } from './player-track';
import { MediaClock } from './timing';
import { pair, type Policy } from '../protocol/fake-player';
import type { CreativeRequest, EnvironmentData } from '../protocol/messages';
import type { Fallback, PlayerEvent } from '../creative/creative';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const flush = () => vi.advanceTimersByTimeAsync(0);

const shrink = (fallback: Fallback = 'showAnyway'): PlayerEvent =>
  ({ id: 's', type: 'shrink', at: 5, duration: 6, scale: 0.6, corner: 'top-right', fallback });
const pause: PlayerEvent = { id: 'p', type: 'pause', at: 14, duration: 8, fallback: 'showAnyway' };
const extend = (fallback: Fallback = 'showAnyway'): PlayerEvent => ({ id: 'x', type: 'extend', by: 5, fallback });

async function setup(
  events: PlayerEvent[],
  env: Partial<EnvironmentData> = {},
  policy: Partial<Record<CreativeRequest, Policy>> = {},
) {
  const { session, player } = pair({}, {}, { env, policy });
  void session.start();
  await flush();
  await player.init('{}');
  await player.startCreative();
  const clock = new MediaClock();
  const track = new PlayerTrack(events, { session, clock, now: () => Date.now(), videoDuration: () => 30 });
  const sent = (type: CreativeRequest | 'Creative:log') => player.received.filter(m => m.type === `SIMID:${type}`);
  return { session, player, clock, track, sent };
}

test('shrink requests, shows, restores', async () => {
  const { track, sent } = await setup([shrink()]);
  track.tick(4.9);
  await flush();
  expect(sent('Creative:requestResize')).toHaveLength(0);
  expect(track.phase('s', 4.9)).toBe('before');
  track.tick(5);
  await flush();
  expect(sent('Creative:requestResize').map(m => m.args.mediaDimensions)).toEqual([{ x: 256, y: 0, width: 384, height: 216 }]);
  expect(track.phase('s', 5)).toBe('on');
  track.tick(11);
  await flush();
  expect(sent('Creative:requestResize').map(m => m.args.mediaDimensions)[1]).toEqual({ x: 0, y: 0, width: 640, height: 360 });
  expect(track.phase('s', 11)).toBe('after');
});

describe('a shrink with a transition', () => {
  const paced = (transition: number, fallback: Fallback = 'showAnyway', duration = 6): PlayerEvent =>
    ({ ...shrink(fallback), duration, transition } as PlayerEvent);
  type Dims = { x: number; y: number; width: number; height: number };
  const sizes = (sent: (t: CreativeRequest) => { args: Record<string, unknown> }[]) => sent('Creative:requestResize').map(m => m.args.mediaDimensions as Dims);

  test('resizes in eased steps, about 30 a second, there and back', async () => {
    const { track, sent } = await setup([paced(0.5)]);
    track.tick(5);
    await flush();
    expect(sizes(sent)).toHaveLength(1); // the first step goes at once
    expect(track.phase('s', 5)).toBe('on'); // and its grant shows the layers
    await vi.advanceTimersByTimeAsync(500);
    const there = sizes(sent);
    expect(there).toHaveLength(15);
    expect(there.at(-1)).toEqual({ x: 256, y: 0, width: 384, height: 216 });
    const widths = there.map(d => d.width);
    expect(widths.every((w, i) => i === 0 || w < widths[i - 1])).toBe(true);
    expect(widths[0]).toBeGreaterThan(600); // eased: slow at the start
    expect(there.every(d => d.y === 0 && d.x + d.width === 640)).toBe(true); // anchored in its corner

    track.tick(11);
    await flush();
    expect(track.phase('s', 11)).toBe('after');
    await vi.advanceTimersByTimeAsync(500);
    const back = sizes(sent).slice(15);
    expect(back).toHaveLength(15);
    expect(back.at(-1)).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(back.every((d, i) => i === 0 || d.width > back[i - 1].width)).toBe(true);
  });

  test('a step refused midway stops the steps, puts the video back and falls back', async () => {
    for (const [fallback, at6] of [['showAnyway', 'on'], ['skip', 'after']] as const) {
      const { track, sent, player } = await setup([paced(0.5, fallback)]);
      track.tick(5);
      await flush();
      expect(track.phase('s', 5)).toBe('on');
      await vi.advanceTimersByTimeAsync(100);
      player.refuseAll = true;
      await vi.advanceTimersByTimeAsync(100);
      const n = sizes(sent).length;
      await vi.advanceTimersByTimeAsync(1000);
      expect(sizes(sent)).toHaveLength(n); // nothing after the restore
      expect(sizes(sent).at(-1)).toEqual({ x: 0, y: 0, width: 640, height: 360 }); // the restore
      expect(track.phase('s', 6)).toBe(at6);
      expect(sent('Creative:log').map(m => m.args.message)).toContainEqual(expect.stringMatching(/refused shrink s/));
    }
  });

  test('ending while it is still shrinking turns back from where it got to', async () => {
    const { track, sent } = await setup([paced(1, 'showAnyway', 0.4)]);
    track.tick(5);
    await vi.advanceTimersByTimeAsync(300);
    const reached = sizes(sent).at(-1)!;
    expect(reached.width).toBeGreaterThan(384);
    track.tick(5.4);
    await vi.advanceTimersByTimeAsync(2000);
    const all = sizes(sent);
    const back = all.slice(all.findIndex(d => d === reached) + 1);
    expect(back[0].width).toBeGreaterThan(reached.width); // no step further down after the end
    expect(all.at(-1)).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(all.length).toBeLessThan(60);
  });

  test('destroy stops the steps', async () => {
    const { track, sent } = await setup([paced(0.5)]);
    track.tick(5);
    await flush();
    track.destroy();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sizes(sent)).toHaveLength(1);
  });
});

describe('reporting granted resizes', () => {
  const paced = (transition: number): PlayerEvent => ({ ...shrink(), transition } as PlayerEvent);
  const withReports = async (events: PlayerEvent[]) => {
    const reports: [string, number][] = [];
    const s = await setup(events);
    const track = new PlayerTrack(events, { session: s.session, clock: s.clock, now: () => Date.now(), videoDuration: () => 30, onVideo: (id, sc) => reports.push([id, sc]) });
    return { ...s, track, reports };
  };

  test('each granted step reports its scale', async () => {
    const { track, reports } = await withReports([paced(0.1)]);
    track.tick(5);
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toHaveLength(3);
    expect(reports.at(-1)).toEqual(['s', 0.6]);
    expect(reports.every(([, sc]) => sc >= 0.6 && sc < 1)).toBe(true);
    expect(reports.every(([, sc], i) => i === 0 || sc <= reports[i - 1][1])).toBe(true);
  });

  test('the way back reports down to 1', async () => {
    const { track, reports } = await withReports([paced(0.1)]);
    track.tick(5);
    await vi.advanceTimersByTimeAsync(500);
    track.tick(11);
    await vi.advanceTimersByTimeAsync(500);
    expect(reports.at(-1)).toEqual(['s', 1]);
    expect(reports.slice(3).every(([, sc], i, a) => i === 0 || sc >= a[i - 1][1])).toBe(true);
  });

  test('a refused later step reports the way back only once granted', async () => {
    for (const refusals of [1, 2]) { // step 2 is refused; the request back to whole is refused too when 2
      const { track, reports, player } = await withReports([paced(0.1)]);
      track.tick(5);
      await flush(); // step 1 granted
      const first = reports.at(-1)!;
      let left = refusals;
      Object.defineProperty(player, 'refuseAll', { get: () => left-- > 0 });
      await vi.advanceTimersByTimeAsync(500);
      expect(reports).toEqual(refusals === 1 ? [first, ['s', 1]] : [first]);
    }
  });

  test('nothing is reported after destroy', async () => {
    const { track, reports } = await withReports([paced(0.1)]);
    track.tick(5);
    track.destroy();
    await vi.advanceTimersByTimeAsync(500);
    expect(reports).toEqual([]);
  });
});

test('fires each event once', async () => {
  const { track, sent } = await setup([shrink()]);
  for (let i = 0; i < 5; i++) track.tick(5);
  await flush();
  for (let i = 0; i < 5; i++) track.tick(5.1);
  await flush();
  expect(sent('Creative:requestResize')).toHaveLength(1);
});

test('refused showAnyway follows the window; refused skip hides', async () => {
  const reject = { 'Creative:requestResize': 'reject' } as const;
  const a = await setup([shrink('showAnyway')], {}, reject);
  a.track.tick(5);
  await flush();
  expect([a.track.phase('s', 4), a.track.phase('s', 6), a.track.phase('s', 11)]).toEqual(['before', 'on', 'after']);
  expect(a.sent('Creative:log').map(m => m.args.message)).toEqual([expect.stringMatching(/refused shrink s/)]);
  const b = await setup([shrink('skip')], {}, reject);
  b.track.tick(5);
  await flush();
  expect(b.track.phase('s', 6)).toBe('after');
});

test('timeout counts as refused', async () => {
  const { track } = await setup([shrink()], {}, { 'Creative:requestResize': 'ignore' });
  track.tick(5);
  await flush();
  expect(track.phase('s', 6)).toBe('before'); // still pending
  await vi.advanceTimersByTimeAsync(5000);
  expect(track.phase('s', 6)).toBe('on'); // refused, showAnyway window
  track.tick(11);
  await flush();
  expect(track.phase('s', 11)).toBe('after');
});

test('pause freezes the clock without Media:pause', async () => {
  const { track, clock, sent } = await setup([pause]);
  clock.sync(14, Date.now());
  track.tick(14);
  await flush();
  expect(sent('Creative:requestPause')).toHaveLength(1);
  expect(track.phase('p', 14)).toBe('on');
  const frozen = clock.time(Date.now());
  await vi.advanceTimersByTimeAsync(7000);
  expect(clock.time(Date.now())).toBe(frozen);
  expect(sent('Creative:requestPlay')).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent('Creative:requestPlay')).toHaveLength(1);
  expect(track.phase('p', frozen)).toBe('after');
  const resumedAt = clock.time(Date.now());
  await vi.advanceTimersByTimeAsync(200);
  expect(clock.time(Date.now())).toBeCloseTo(resumedAt + 0.2);
});

test('resume ends a pause early, once', async () => {
  const { track, sent } = await setup([pause]);
  track.tick(14);
  await flush();
  track.resume('p');
  track.resume('p');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent('Creative:requestPlay')).toHaveLength(1);
});

test('resume on a refused pause does nothing', async () => {
  const { track, sent } = await setup([pause], {}, { 'Creative:requestPause': 'reject' });
  track.tick(14);
  await flush();
  track.resume('p');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent('Creative:requestPlay')).toHaveLength(0);
});

test('fullscreen not allowed → refused without a request', async () => {
  const fs: PlayerEvent = { id: 'f', type: 'fullscreen', at: 1, duration: 2, fallback: 'showAnyway' };
  const { track, sent } = await setup([fs], { fullscreenAllowed: false });
  track.tick(1);
  await flush();
  expect(sent('Creative:requestFullscreen')).toHaveLength(0);
  expect(track.phase('f', 1.5)).toBe('on');
});

test('fullscreen allowed requests then exits', async () => {
  const fs: PlayerEvent = { id: 'f', type: 'fullscreen', at: 1, duration: 2, fallback: 'skip' };
  const { track, sent } = await setup([fs]);
  track.tick(1);
  await flush();
  track.tick(3);
  await flush();
  expect([sent('Creative:requestFullscreen').length, sent('Creative:requestExitFullscreen').length]).toEqual([1, 1]);
});

test('mute sends muted true then false', async () => {
  const mute: PlayerEvent = { id: 'm', type: 'mute', at: 2, duration: 3, fallback: 'skip' };
  const { track, sent } = await setup([mute]);
  track.tick(2);
  await flush();
  track.tick(5);
  await flush();
  expect(sent('Creative:requestChangeVolume').map(m => m.args.muted)).toEqual([true, false]);
});

test('extend: requests at the first tick, shows after the video ends, then stops', async () => {
  const { track, sent } = await setup([extend()]);
  track.tick(0);
  await flush();
  expect(sent('Creative:requestChangeAdDuration').map(m => m.args.duration)).toEqual([35]);
  expect(track.phase('x', 29)).toBe('before');
  track.ended();
  expect(track.phase('x', 30)).toBe('on');
  await vi.advanceTimersByTimeAsync(4900);
  expect(sent('Creative:requestStop')).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(100);
  expect(sent('Creative:requestStop')).toHaveLength(1);
});

test('resume ends a showing extend early (its card was answered), once; before the video ends it does nothing', async () => {
  const { track, sent } = await setup([extend()]);
  track.tick(0);
  await flush();
  track.resume('x');
  await flush();
  expect(sent('Creative:requestStop')).toHaveLength(0); // its layers aren't showing yet
  expect(track.phase('x', 29)).toBe('before');
  track.ended();
  await vi.advanceTimersByTimeAsync(1000);
  track.resume('x');
  track.resume('x');
  await flush();
  expect(sent('Creative:requestStop')).toHaveLength(1);
  expect(track.phase('x', 30)).toBe('after');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent('Creative:requestStop')).toHaveLength(1); // the by-timer sends no second stop
});

test('extend not allowed + showAnyway shows over the last `by` seconds', async () => {
  const { track, sent } = await setup([extend()], { variableDurationAllowed: false });
  track.tick(0);
  await flush();
  expect(sent('Creative:requestChangeAdDuration')).toHaveLength(0);
  expect([track.phase('x', 24), track.phase('x', 26), track.phase('x', 30)]).toEqual(['before', 'on', 'after']);
});

test('missed window goes to done', async () => {
  const { track, sent } = await setup([shrink()]);
  track.tick(20);
  await flush();
  expect(sent('Creative:requestResize')).toHaveLength(0);
  expect(track.phase('s', 20)).toBe('after');
});

test('destroy during an active pause sends nothing after', async () => {
  const { track, player } = await setup([pause]);
  track.tick(14);
  await flush();
  const count = player.received.length;
  track.destroy();
  track.tick(30);
  track.resume('p');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(player.received).toHaveLength(count);
});

test('scanned layers show for their duration and restart on a second scan', async () => {
  const { track, player } = await setup([{ id: 'scan', type: 'scanned', duration: 5, qr: 'q1' }]);
  track.tick(1);
  expect(track.phase('scan', 1)).toBe('before');
  track.scanned();
  expect(track.phase('scan', 1)).toBe('on');
  await vi.advanceTimersByTimeAsync(4000);
  track.scanned();
  await vi.advanceTimersByTimeAsync(4000);
  expect(track.phase('scan', 9)).toBe('on');
  await vi.advanceTimersByTimeAsync(1100);
  expect(track.phase('scan', 10)).toBe('after');
  expect(player.received.filter(m => m.type.startsWith('SIMID:Creative:request'))).toEqual([]);
});
