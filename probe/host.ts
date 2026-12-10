// IMA HTML5 host page for the SIMID capability probe. Flow follows
// ~/pj-simid-client/examples/ima-sdk-preview/ima-sdk-simple/ads.js.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const google: any;
export {};

const $ = (id: string) => document.getElementById(id)!;
const video = $('content') as HTMLVideoElement;
const logEl = $('log');
const log = (s: string) => { logEl.textContent += `${(performance.now() / 1000).toFixed(2)}s ${s}\n`; };

log(`IMA SDK ${google.ima.VERSION}  UA ${navigator.userAgent}`);

// The creative posts its report here; keep the last one (window.cuelayProbe, #report).
addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data?.cuelayProbe) return;
  (window as any).cuelayProbe = e.data.cuelayProbe;
  $('report').textContent = JSON.stringify(e.data.cuelayProbe, null, 1);
});

// Log every on-screen size change of the player's video elements: the objective check for "shrink".
let lastSizes = '';
setInterval(() => {
  const sizes = [...$('player').querySelectorAll('video')]
    .map(v => { const r = v.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}${v.paused ? ' paused' : ''}`; })
    .join(' | ');
  if (sizes !== lastSizes) log(`video ${(lastSizes = sizes)}`);
}, 200);

// ?vpaid=enabled|insecure|disabled (default: leave IMA's default). SIMID support may hinge on it.
const params = new URLSearchParams(location.search);

// ?probe=pace: every frame's size of the player's videos, when it changes, on Date.now() (window.cuelaySizes).
if (params.get('probe') === 'pace') {
  const sizes: { at: number; size: string }[] = ((window as any).cuelaySizes = []);
  let last = '';
  const sample = () => {
    const size = [...$('player').querySelectorAll('video')]
      .map(v => { const r = v.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`; })
      .join(' | ');
    if (size !== last && sizes.length < 5000) sizes.push({ at: Date.now(), size: (last = size) });
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}
const vpaid = params.get('vpaid')?.toUpperCase();
if (vpaid) google.ima.settings.setVpaidMode(google.ima.ImaSdkSettings.VpaidMode[vpaid]);
log(`vpaidMode ${google.ima.settings.getVpaidMode()} (${vpaid ?? 'default'})`);
// ?iosplayback=own: IMA plays the ad in its own <video> on iOS instead of reusing the content element.
if (params.get('iosplayback') === 'own') google.ima.settings.setDisableCustomPlaybackForIOS10Plus(true);
log(`iOS custom playback disabled: ${google.ima.settings.getDisableCustomPlaybackForIOS10Plus()}`);

const container = new google.ima.AdDisplayContainer($('ads'), video);
const loader = new google.ima.AdsLoader(container);
let manager: any;
let started = false; // Play was pressed: content may play once the ad is done or has failed

loader.addEventListener(google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (e: any) => {
  const settings = new google.ima.AdsRenderingSettings();
  manager = e.getAdsManager(video, settings);
  manager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onError);
  // The page's own video gives way to the ad and comes back after it.
  manager.addEventListener(google.ima.AdEvent.Type.CONTENT_PAUSE_REQUESTED, () => video.pause());
  manager.addEventListener(google.ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, () => video.play());
  for (const type of Object.values(google.ima.AdEvent.Type) as string[]) {
    if (type === google.ima.AdEvent.Type.AD_PROGRESS) continue;
    manager.addEventListener(type, () => log(`AdEvent ${type}`));
  }
  log('ads manager loaded');
}, false);
loader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onError, false);

function onError(e: any) {
  const err = e.getError();
  const inner = err.getInnerError?.();
  log(`AdError ${err.getErrorCode()} (vast ${err.getVastErrorCode()}): ${err.getMessage()}${inner ? ` | inner: ${inner.message ?? inner}` : ''}`);
  manager?.destroy();
  manager = undefined;
  if (started) video.play();
}

// Dev server: IMA fetches the tag itself, as in production. ?load=response hands IMA the XML text instead.
// Static host (built probe): nothing fills the VAST and IMA's own fetch would need bucket CORS,
// so fill it here and always pass it as adsResponse. The page query is forwarded to the creative.
const request = new google.ima.AdsRequest();
// ?tag=<same-origin URL>: an exported tag (plan 3), fetched by IMA itself as in production.
const exported = params.get('tag') ? new URL(params.get('tag')!, location.href) : undefined;
if (exported && exported.origin === location.origin) {
  request.adTagUrl = exported.href;
  log(`VAST via adTagUrl ${exported.href} (exported tag)`);
} else {
  // ?vast=sample loads sample.xml (the runtime sample creative); default vast.xml (capability probe).
  const vastName = /^[\w-]+$/.test(params.get('vast') ?? '') ? params.get('vast') : 'vast';
  const tagUrl = new URL(`./${vastName}.xml${location.search}`, location.href).href;
  const vast = await (await fetch(tagUrl)).text();
  if (vast.includes('{{BASE}}') || params.get('load') === 'response') {
    request.adsResponse = vast.replaceAll('{{BASE}}', new URL('./', location.href).href).replaceAll('{{QUERY}}', location.search);
    log('VAST passed as adsResponse');
  } else {
    request.adTagUrl = tagUrl;
    log(`VAST via adTagUrl ${tagUrl}`);
  }
}
// ?shape=portrait: a tall player (360×640), to see what IMA reports to the creative as videoDimensions.
const portrait = params.get('shape') === 'portrait';
if (portrait) Object.assign($('player').style, { width: '360px', aspectRatio: '9 / 16' });
log(`player ${portrait ? 'portrait 360×640' : 'landscape 640×360'}`);
request.linearAdSlotWidth = portrait ? 360 : 640;
request.linearAdSlotHeight = portrait ? 640 : 360;
loader.requestAds(request);

// Phones: one tap puts the whole run on the clipboard to paste back.
$('copy').addEventListener('click', () => {
  navigator.clipboard.writeText(`${logEl.textContent}\n${$('report').textContent}`)
    .then(() => log('copied to clipboard'), e => log(`copy failed: ${e}`));
});

$('play').addEventListener('click', () => {
  started = true;
  video.load();
  container.initialize(); // must run inside a user gesture on mobile
  if (!manager) { video.play(); return; } // no ad (or it failed to load): just the content
  const { clientWidth: w, clientHeight: h } = $('player');
  try {
    manager.init(w, h, google.ima.ViewMode.NORMAL);
    manager.start();
  } catch (e) {
    log(`start failed: ${e}`);
  }
});
