// probe/screen.html: a store screen. Pairs once by code, then plays its slot's ads in a loop, refetching them on
// each `changed` Endcapt pushes, and at the slot's midnight. The token stays in localStorage and in headers only.
import '../src/player/cuelay-video';
import { parseScanned, parseScreenState, type Ad } from '../src/player/slot';
import { newPlayId } from '../src/player/play-events';
import { readSse } from './sse';
import { Outbox, record, restart, uploadAll, type LoopState } from './outbox';
import { Clock } from './clock';
import { Files, type FileCache } from './files';
import { forget } from './forget';
import { Periods } from './periods';
import { playable, SavedList, type Kind } from './saved';

const IDLE_MS = 60_000; // Endcapt pings every 25 s: two missed pings and some mean the stream is dead
// ?market= when this page is served apart from Endcapt (Cuelay's dev server); Endcapt's own /screen needs none
const market = (new URLSearchParams(location.search).get('market') ?? location.origin).replace(/\/$/, '');
const KEY = `endcapt-screen-token ${market}`; // per marketplace: one's token is never sent to another
const player = document.querySelector('cuelay-video') as HTMLElement & {
  playlist: Ad[] | undefined; localize: ((ad: Ad) => Promise<Ad>) | undefined; scanned(booking: string, age: number): void;
};
const form = document.getElementById('pair') as HTMLFormElement;
const message = document.getElementById('message') as HTMLOutputElement;
// Endcapt's page words these, in its language; "{name}" is this screen's name
const paired = document.getElementById('paired') as HTMLElement | null; // just paired, for PAIRED_MS
const idle = document.getElementById('idle') as HTMLElement | null; // paired, with nothing to play
// Which screen this is ("name · ID"), small in a corner for PAIRED_MS: on start and on a touch, never over the
// ads for good. Its owner looks the ID up in Endcapt.
const which = document.getElementById('which') as HTMLElement | null;
const PAIRED_MS = 10_000;
const JUST_PAIRED = 'endcapt-screen-just-paired';
const say = (el: HTMLElement, name: string) => { el.textContent = (el.dataset.text ?? '{name}').replace('{name}', name); };
const log = (line: string) => console.log(`[screen] ${line}`);
document.addEventListener('cuelay', e => log((e as CustomEvent<string>).detail));

const token = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (t: string | null) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private mode */ } },
};

class NotPaired extends Error {}

// Play events wait here, per marketplace like the token, until Endcapt confirms them
const OUTBOX_KEY = `endcapt-screen-outbox ${market}`;
const outbox = new Outbox({
  get: () => { try { return localStorage.getItem(OUTBOX_KEY); } catch { return null; } },
  set: v => { try { localStorage.setItem(OUTBOX_KEY, v); } catch (e) { log(`play events kept in memory only: ${e}`); } },
});

async function call(path: string): Promise<Response> {
  const r = await fetch(`${market}${path}`, { headers: { Authorization: `Bearer ${token.get()}` }, cache: 'no-store' });
  if (r.status === 401) throw new NotPaired();
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r;
}

function timeout(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

/** POST with the token. Any status but 401 comes back for the caller to judge. */
async function send(path: string, body: unknown): Promise<Response> {
  const r = await fetch(`${market}${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token.get()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), cache: 'no-store',
    signal: timeout(30_000), // a request that never settles must not hold the upload slot for good
  });
  if (r.status === 401) throw new NotPaired();
  return r;
}

// Kept per marketplace like the token, so a restart with no network still plays: the last list, its files
// (Cache Storage, where the browser has it), and when this screen had no connection, until Endcapt confirms them.
const kv = (key: string) => ({
  get: () => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (v: string) => { try { localStorage.setItem(key, v); } catch (e) { log(`not kept, ${key}: ${e}`); } },
});
const saved = new SavedList(kv(`endcapt-screen-list ${market}`));
const periods = new Periods(kv(`endcapt-screen-periods ${market}`));
let files: Files | undefined;
if (market === location.origin && 'serviceWorker' in navigator) { // the page itself, for a restart with no network
  navigator.serviceWorker.register('/screen-sw.js', { scope: '/screen' }).catch(e => log(`no service worker: ${e instanceof Error ? e.message : e}`));
}
if (typeof caches !== 'undefined') {
  navigator.storage?.persist?.().then(kept => log(`storage kept for good: ${kept}`)).catch(() => {});
  const opened = caches.open(`endcapt-screen-files ${market}`).catch(() => undefined);
  const cache: FileCache = {
    match: async u => (await opened)?.match(u),
    put: async (u, r) => { const c = await opened; if (!c) throw new Error('no cache'); await c.put(u, r); },
    delete: async u => (await opened)?.delete(u) ?? false,
  };
  files = new Files(cache, kv(`endcapt-screen-files ${market}`), u => fetch(u, { mode: 'cors', credentials: 'omit' }), log);
  const f = files;
  player.localize = ad => f.localize(ad);
}
let saving: Promise<void> = Promise.resolve(); // one save at a time: two quick lists don't fetch a file twice

// Shown while this screen has no connection to Endcapt, so the shop can tell; too small for shoppers to mind.
const dot = document.body.appendChild(Object.assign(document.createElement('i'), { hidden: true }));
dot.setAttribute('aria-hidden', 'true');
Object.assign(dot.style, { position: 'fixed', right: '12px', bottom: '12px', width: '8px', height: '8px', borderRadius: '50%', background: '#f5a623', opacity: '.6', zIndex: '2' });

const clock = new Clock();
let offline = false; // the event stream is down
let fallback: Kind | undefined; // what of the saved list plays (Endcapt's latest is all of it); undefined: nothing yet
let flipAt: ReturnType<typeof setTimeout> | undefined;
let ads: Ad[] = [];
let loop: LoopState;
document.addEventListener('cuelay-play', e => {
  const d = (e as CustomEvent<{ play: string; booking?: string; event: string; position?: number; reason?: string }>).detail;
  const first = ads[0]?.booking;
  loop = record(outbox, loop, ads.map(a => a.booking ?? '').join(','), first !== undefined && d.booking === first, d, clock.stamp(), newPlayId);
});

let uploading = false; // one upload at a time: a tick or reconnect that finds one running is skipped
async function upload(): Promise<void> {
  const o = clock.jumped(); // the wall clock was set: what this page recorded is timed again, before it is sent
  if (o !== undefined) { outbox.retime(clock.session, o); periods.retime(clock.session, o); }
  if (uploading || !token.get()) return;
  uploading = true;
  const t = token.get();
  try {
    await uploadAll(outbox, events => send('/screen/plays', { events }), () => token.get() === t, Date.now, log);
    const batch = periods.batch(Date.now());
    if (batch.length && token.get() === t) {
      const r = await send('/screen/offline', { periods: batch });
      if (r.status === 400 || r.status === 413 || r.status === 422) log(`offline periods refused (HTTP ${r.status}), dropped`);
      else if (!r.ok) throw new Error(`/screen/offline: HTTP ${r.status}`);
      periods.confirm(batch.map(p => p.id));
    }
  } finally { uploading = false; }
}
setInterval(() => {
  if (offline) periods.touch(clock.stamp());
  upload().catch(failed);
}, 30_000);

let whichAt: ReturnType<typeof setTimeout> | undefined;
function flash(): void {
  if (!which?.textContent) return;
  which.hidden = false;
  clearTimeout(whichAt);
  whichAt = setTimeout(() => { which.hidden = true; }, PAIRED_MS);
}
for (const e of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(e, flash);

/** Plays a list: Endcapt's, or what of the saved one may play. Nothing to play: which screen this is, and the
 *  code box to pair it as another. */
function show(list: Ad[], name: string): void {
  ads = list;
  restart(player, ads, () => { loop = undefined; }); // the player starts over: a loop cut off here is never finished
  if (idle) { say(idle, name); idle.hidden = ads.length > 0; }
  form.hidden = ads.length > 0;
  if (which && which.textContent !== name) { which.textContent = name; flash(); } // started, or another screen
}

/** No list from Endcapt: what of the saved one may play now (its own videos only, once it is out of date). The
 *  list already playing is not started over while it is the same. */
function fallBack(): void {
  const s = saved.get();
  const p = playable(s, Date.now());
  if (p.kind !== fallback) show(p.ads, s?.name ?? '');
  fallback = p.kind;
  if (offline) periods.begin(p.kind, clock.stamp(), newPlayId);
  clearTimeout(flipAt);
  if (p.kind === 'saved' && s) flipAt = setTimeout(fallBack, Math.min(s.until - Date.now() + 1000, 2 ** 31 - 1));
  log(`playing ${p.kind === 'saved' ? 'the saved list' : p.kind === 'own' ? 'own videos only' : 'nothing'} (${p.ads.length} ad(s))`);
}

let refetchAt: ReturnType<typeof setTimeout> | undefined;
async function refresh(): Promise<void> {
  const state = parseScreenState(await (await call('/screen/state')).json());
  if (state.token) token.set(state.token); // the old one works until this one is used
  for (const why of state.skipped) log(`ad skipped: ${why}`);
  show(state.ads, state.name);
  fallback = 'saved';
  clearTimeout(flipAt);
  const at = Date.now();
  saved.put({ ads: state.ads, at, until: at + state.seconds * 1000, name: state.name });
  if (files) { const f = files, list = state.ads; saving = saving.then(() => f.save(list, at)).catch(e => log(`saving failed: ${e}`)); }
  // the QR encoder is loaded only when an ad draws one: loaded now, the service worker keeps it for offline
  if (state.ads.some(a => a.creative.layers.some(l => l.content.kind === 'qr'))) import('../src/qr/main').catch(() => {});
  log(`${state.ads.length} ad(s) until ${state.until}`);
  clearTimeout(refetchAt);
  const wait = (state.seconds + 1) * 1000; // just past the slot's midnight, counted down: this clock may be off
  refetchAt = setTimeout(() => refresh().catch(lost), Math.min(wait, 2 ** 31 - 1));
}

/** Reads /screen/events until it ends or goes silent; a failed state fetch keeps the last list. */
async function listen(): Promise<void> {
  const r = await call('/screen/events');
  if (offline) { offline = false; dot.hidden = true; periods.end(clock.stamp()); }
  upload().catch(failed);
  await readSse(r.body!, IDLE_MS, async (name, data) => {
    if (name === 'changed') await refresh().catch(lost);
    else if (name === 'scanned') scanned(data);
  });
}

/** A member scanned this screen's QR code: the ad answers, if it is still the one playing. */
function scanned(data: string): void {
  try {
    const { booking, age } = parseScanned(data);
    log(`scanned ${booking}, ${age} s ago`);
    player.scanned(booking, age);
  } catch (e) {
    log(`bad scanned event: ${e instanceof Error ? e.message : e}`);
  }
}

function failed(e: unknown): void {
  if (e instanceof NotPaired) return unpair();
  log(`error: ${e instanceof Error ? e.message : e}`);
}

/** No list from Endcapt: the saved one, as far as it may still play, and online another try in 30 s. */
function lost(e: unknown): void {
  failed(e);
  if (e instanceof NotPaired || !token.get()) return;
  fallBack();
  if (!offline) { clearTimeout(refetchAt); refetchAt = setTimeout(() => refresh().catch(lost), 30_000); }
}

/** The connection is gone: the dot shows, and the time without it is recorded with what plays meanwhile. */
function cutOff(): void {
  if (offline || !token.get()) return;
  offline = true;
  dot.hidden = false;
  fallBack();
}

function unpair(): void {
  token.set(null);
  outbox.clear();
  void forget({ saved, files, periods });
  offline = false;
  fallback = undefined;
  clearTimeout(flipAt);
  dot.hidden = true;
  ads = [];
  restart(player, ads, () => { loop = undefined; });
  clearTimeout(refetchAt);
  if (idle) idle.hidden = true;
  if (which) { which.textContent = ''; which.hidden = true; }
  form.hidden = false;
}

async function run(): Promise<void> {
  for (let backoff = 1; token.get(); backoff = Math.min(backoff * 2, 30)) {
    try {
      await listen();
      backoff = 1; // it was up: start over gently
    } catch (e) {
      if (e instanceof NotPaired) return unpair();
      log(`stream lost: ${e instanceof Error ? e.message : e}`);
    }
    cutOff();
    log(`reconnecting in ${backoff} s`);
    await new Promise(done => setTimeout(done, backoff * 1000));
  }
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  message.value = '';
  try {
    const r = await fetch(`${market}/screen/pair`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: (document.getElementById('code') as HTMLInputElement).value }),
    });
    const body = await r.json();
    if (!r.ok) { message.value = body.error ?? `HTTP ${r.status}`; return; }
    outbox.clear(); // nothing of the screen this was goes with the new one
    await forget({ saved, files, periods });
    token.set(body.token);
    // start over as the new screen: a screen paired before still holds its stream open
    try { sessionStorage.setItem(JUST_PAIRED, typeof body.name === 'string' ? body.name : ''); } catch { /* private mode */ }
    location.reload();
  } catch (err) {
    message.value = `Could not reach ${market}: ${err instanceof Error ? err.message : err}`;
  }
});

let just: string | null = null;
try { just = sessionStorage.getItem(JUST_PAIRED); sessionStorage.removeItem(JUST_PAIRED); } catch { /* private mode */ }
if (paired && just) {
  say(paired, just);
  paired.hidden = false;
  setTimeout(() => { paired.hidden = true; }, PAIRED_MS);
}
if (token.get()) {
  periods.reopen(); // a period a power cut left open ends where it was last seen
  if (saved.get()) fallBack(); // before the network answers, or with none
  void run();
}
else form.hidden = false;
