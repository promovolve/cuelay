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
const vpaid = new URLSearchParams(location.search).get('vpaid')?.toUpperCase();
if (vpaid) google.ima.settings.setVpaidMode(google.ima.ImaSdkSettings.VpaidMode[vpaid]);
log(`vpaidMode ${google.ima.settings.getVpaidMode()} (${vpaid ?? 'default'})`);

const container = new google.ima.AdDisplayContainer($('ads'), video);
const loader = new google.ima.AdsLoader(container);
let manager: any;

loader.addEventListener(google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (e: any) => {
  const settings = new google.ima.AdsRenderingSettings();
  manager = e.getAdsManager(video, settings);
  manager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onError);
  for (const type of Object.values(google.ima.AdEvent.Type) as string[]) {
    if (type === google.ima.AdEvent.Type.AD_PROGRESS) continue;
    manager.addEventListener(type, () => log(`AdEvent ${type}`));
  }
  log('ads manager loaded');
}, false);
loader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onError, false);

function onError(e: any) {
  const err = e.getError();
  log(`AdError ${err.getErrorCode()} (vast ${err.getVastErrorCode()}): ${err.getMessage()}`);
  manager?.destroy();
}

// Default: IMA fetches the tag itself, as in production. ?load=response hands IMA the XML text instead.
const request = new google.ima.AdsRequest();
const tagUrl = new URL('./vast.xml', location.href).href;
if (new URLSearchParams(location.search).get('load') === 'response') {
  request.adsResponse = await (await fetch(tagUrl)).text();
  log('VAST passed as adsResponse');
} else {
  request.adTagUrl = tagUrl;
  log(`VAST via adTagUrl ${tagUrl}`);
}
request.linearAdSlotWidth = 640;
request.linearAdSlotHeight = 360;
loader.requestAds(request);

$('play').addEventListener('click', () => {
  video.load();
  container.initialize(); // must run inside a user gesture on mobile
  const { clientWidth: w, clientHeight: h } = $('player');
  try {
    manager.init(w, h, google.ima.ViewMode.NORMAL);
    manager.start();
  } catch (e) {
    log(`start failed: ${e}`);
  }
});
