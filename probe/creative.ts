// SIMID creative that tries every request IMA might honour and reports the results.
import { connectToParent } from '../src/protocol/session';
import type { Dimensions, EnvironmentData } from '../src/protocol/messages';

type Step = { step: string; ok: boolean; errorCode?: number; message?: string; ms: number; extra?: unknown };
const report: {
  ua: string; env?: EnvironmentData; adParameters?: string; steps: Step[];
  timeupdate: { count: number; meanIntervalMs?: number }; resizes: unknown[]; inbound: string[];
} = { ua: navigator.userAgent, steps: [], timeupdate: { count: 0 }, resizes: [], inbound: [] };

const out = document.getElementById('out')!;
const show = () => {
  out.textContent = JSON.stringify(report, null, 1);
  // The host page keeps the last report after IMA destroys this frame (storage is partitioned here).
  window.top?.postMessage({ cuelayProbe: report }, '*');
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

const session = connectToParent({
  init: a => { report.env = a.environmentData; report.adParameters = a.creativeData.adParameters; show(); },
  startCreative: () => { setTimeout(run, 1000); },
});

const stamps: number[] = [];
session.on('Media:timeupdate', () => {
  if (stamps.length >= 20) return;
  stamps.push(performance.now());
  report.timeupdate.count = stamps.length;
  if (stamps.length > 1) report.timeupdate.meanIntervalMs = Math.round((stamps.at(-1)! - stamps[0]) / (stamps.length - 1));
});
session.on('Player:resize', r => { report.resizes.push({ at: Math.round(performance.now()), ...r }); show(); });
for (const t of ['Media:pause', 'Media:play', 'Media:volumechange', 'Media:durationchange', 'Media:ended',
  'Player:adStopped', 'Player:adSkipped', 'Player:fatalError', 'Player:log'] as const) {
  session.on(t, p => { report.inbound.push(`${Math.round(performance.now())} ${t} ${JSON.stringify(p)}`); show(); });
}

async function step(name: string, fn: () => Promise<{ ok: boolean; errorCode?: number; message?: string; value?: unknown }>) {
  const t0 = performance.now();
  const r = await fn();
  const s: Step = { step: name, ok: r.ok, ms: Math.round(performance.now() - t0) };
  if (!r.ok) { s.errorCode = r.errorCode; s.message = r.message; } else if (r.value && Object.keys(r.value).length) s.extra = r.value;
  report.steps.push(s);
  show();
  await wait(1500);
}

async function run() {
  const env = session.env!.environmentData;
  const v = env.videoDimensions;
  const c = env.creativeDimensions;
  // shrink to 60 %, anchored top-right of the creative area
  const small: Dimensions = { x: c.width - Math.round(v.width * 0.6), y: 0, width: Math.round(v.width * 0.6), height: Math.round(v.height * 0.6) };
  const resize = async (name: string, args: object) => {
    const before = report.resizes.length;
    await step(name, () => session.request('Creative:requestResize', args as never));
    const s = report.steps.at(-1)!;
    s.extra = { ...(s.extra as object), playerResizeFollowed: report.resizes.length > before };
  };
  // Spec IDL args (session adds videoDimensions on the wire)…
  await resize('requestResize 60% (spec args)', { mediaDimensions: small, creativeDimensions: c });
  // …and IMA's own sample shape, which also sends `fullscreen`.
  await resize('requestResize 60% (+fullscreen)', { mediaDimensions: small, creativeDimensions: c, fullscreen: env.fullscreen });
  await wait(4000); // hold the shrunk state so the host's video-size log and a screenshot can see it
  await resize('requestResize restore (+fullscreen)', { mediaDimensions: v, creativeDimensions: c, fullscreen: env.fullscreen });
  await step('requestPause', () => session.request('Creative:requestPause', {}));
  await step('requestPlay', () => session.request('Creative:requestPlay', {}));
  await step('requestChangeVolume mute', () => session.request('Creative:requestChangeVolume', { volume: 0, muted: true }));
  await step('requestChangeVolume unmute', () => session.request('Creative:requestChangeVolume', { volume: 1, muted: false }));
  await step('requestFullscreen', () => session.request('Creative:requestFullscreen', {}));
  await step('requestExitFullscreen', () => session.request('Creative:requestExitFullscreen', {}));
  const ms = await session.request('Creative:getMediaState', {});
  const duration = ms.ok ? ms.value.duration : 60;
  await step(`requestChangeAdDuration ${duration + 10}`, () => session.request('Creative:requestChangeAdDuration', { duration: duration + 10 }));
  await step('getMediaState', () => session.request('Creative:getMediaState', {}));
  await step('clickThru playerHandles', () => session.request('Creative:clickThru', { x: 0, y: 0, playerHandles: true }));
  await step('requestNavigation', () => session.request('Creative:requestNavigation', { uri: 'https://example.com/' }));
  console.log('CUELAY_PROBE ' + JSON.stringify(report));
  session.log('CUELAY_PROBE ' + JSON.stringify(report.steps));
  // ?end=stop on the probe page ends with requestStop instead (forwarded through the VAST).
  if (new URLSearchParams(location.search).get('end') === 'stop') {
    await step('requestStop', () => session.request('Creative:requestStop', {}));
  } else {
    await step('requestSkip', () => session.request('Creative:requestSkip', {}));
  }
  console.log('CUELAY_PROBE ' + JSON.stringify(report));
}
