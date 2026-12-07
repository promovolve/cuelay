// probe/screen.html: a store screen. Pairs once by code, then plays its slot's ads in a loop, refetching them on
// each `changed` Endcapt pushes, and at the slot's midnight. The token stays in localStorage and in headers only.
import '../src/player/cuelay-video';
import { parseScanned, parseScreenState, type Ad } from '../src/player/slot';
import { newPlayId } from '../src/player/play-events';
import { readSse } from './sse';
import { Outbox, record, restart, uploadAll, type LoopState } from './outbox';
import { Clock } from './clock';

const IDLE_MS = 60_000; // Endcapt pings every 25 s: two missed pings and some mean the stream is dead
// ?market= when this page is served apart from Endcapt (Cuelay's dev server); Endcapt's own /screen needs none
const market = (new URLSearchParams(location.search).get('market') ?? location.origin).replace(/\/$/, '');
const KEY = `endcapt-screen-token ${market}`; // per marketplace: one's token is never sent to another
const player = document.querySelector('cuelay-video') as HTMLElement & { playlist: Ad[] | undefined; scanned(booking: string, age: number): void };
const form = document.getElementById('pair') as HTMLFormElement;
const message = document.getElementById('message') as HTMLOutputElement;
// Endcapt's page words these, in its language; "{name}" is this screen's name
const paired = document.getElementById('paired') as HTMLElement | null; // just paired, for PAIRED_MS
const idle = document.getElementById('idle') as HTMLElement | null; // paired, with nothing to play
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
  set: v => { try { localStorage.setItem(OUTBOX_KEY, v); } catch { /* full or private: the outbox keeps them in memory */ } },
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

const clock = new Clock();
let ads: Ad[] = [];
let loop: LoopState;
document.addEventListener('cuelay-play', e => {
  const d = (e as CustomEvent<{ play: string; booking?: string; event: string; position?: number; reason?: string }>).detail;
  const first = ads[0]?.booking;
  loop = record(outbox, loop, ads.map(a => a.booking ?? '').join(','), first !== undefined && d.booking === first, d, clock.stamp(), newPlayId);
});

let uploading = false; // one upload at a time: a tick or reconnect that finds one running is skipped
async function upload(): Promise<void> {
  if (uploading || !token.get()) return;
  uploading = true;
  const t = token.get();
  try {
    await uploadAll(outbox, events => send('/screen/plays', { events }), () => token.get() === t, Date.now, log);
  } finally { uploading = false; }
}
setInterval(() => upload().catch(failed), 30_000);

let refetchAt: ReturnType<typeof setTimeout> | undefined;
async function refresh(): Promise<void> {
  const state = parseScreenState(await (await call('/screen/state')).json());
  if (state.token) token.set(state.token); // the old one works until this one is used
  for (const why of state.skipped) log(`ad skipped: ${why}`);
  ads = state.ads;
  restart(player, ads, () => { loop = undefined; }); // the player starts over: a loop cut off here is never finished
  // nothing to play: rather than black, which screen this is, and the code box to pair it as another
  if (idle) { say(idle, state.name); idle.hidden = ads.length > 0; }
  form.hidden = ads.length > 0;
  log(`${state.ads.length} ad(s) until ${state.until}`);
  clearTimeout(refetchAt);
  const wait = (state.seconds + 1) * 1000; // just past the slot's midnight, counted down: this clock may be off
  refetchAt = setTimeout(() => refresh().catch(failed), Math.min(wait, 2 ** 31 - 1));
}

/** Reads /screen/events until it ends or goes silent; a failed state fetch keeps the last list. */
async function listen(): Promise<void> {
  const r = await call('/screen/events');
  upload().catch(failed);
  await readSse(r.body!, IDLE_MS, async (name, data) => {
    if (name === 'changed') await refresh().catch(failed);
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

function unpair(): void {
  token.set(null);
  outbox.clear();
  ads = [];
  restart(player, ads, () => { loop = undefined; });
  clearTimeout(refetchAt);
  if (idle) idle.hidden = true;
  form.hidden = false;
}

async function run(): Promise<void> {
  form.hidden = true;
  for (let backoff = 1; token.get(); backoff = Math.min(backoff * 2, 30)) {
    try {
      await listen();
      backoff = 1; // it was up: start over gently
    } catch (e) {
      if (e instanceof NotPaired) return unpair();
      log(`stream lost: ${e instanceof Error ? e.message : e}`);
    }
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
if (token.get()) void run();
else form.hidden = false;
