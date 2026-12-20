// <cuelay-video src="…/ad.json"> plays an exported ad.json; tag="…/vast/tag-1.xml" and slot="…" are the other sources
// (precedence: slot, tag, src). Cuelay's own player, as one HTML element. For a tag it plays the files an export
// already writes (the tag's VAST for the video and click-through, overlay.html for the creative JSON) with no IMA
// and no iframe. <cuelay-video slot="…/slot/<id>"> plays one of the ads booked in that slot today instead, or, with none
// booked, the owner's whole reel in a loop. The overlay runtime talks SIMID in-process to a player that is this element, as the editor preview
// does (src/editor/preview.ts), so every event and fallback behaves as in a real player. Its Shadow DOM keeps the
// page's CSS out of the ad and the ad's out of the page.
// Prototype: it fires a `cuelay` event per beacon (detail: the line) and, only with a `pixels` attribute, sends px/v-<name> to the page's own dev server.
import { withVars } from '../creative/ad-parameters';
import { parseCreative } from '../creative/creative';
import { FakePlayer } from '../protocol/fake-player';
import type { Dimensions } from '../protocol/messages';
import { SimidSession } from '../protocol/session';
import { mountOverlay } from '../runtime/overlay';
import { crossed, errorReason, newPlayId, type PlayEvent } from './play-events';
import { loadAdJson, nextIndex, ofThisPlay, slotAds, type Ad } from './slot';

/** The ad from an exported tag: the VAST's MP4 and click-through, the creative JSON inside its overlay.html. */
async function loadAd(tagUrl: string): Promise<Ad> {
  const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.text(); };
  const vast = new DOMParser().parseFromString(await get(tagUrl), 'application/xml');
  const text = (sel: string) => vast.querySelector(sel)?.textContent?.trim() || undefined;
  const videoUrl = text('MediaFile[type="video/mp4"]');
  const overlay = text('InteractiveCreativeFile[apiFramework="SIMID"]');
  if (!videoUrl || !overlay) throw new Error('the tag has no MP4 or no SIMID file');
  const overlayUrl = new URL(overlay, tagUrl).href;
  const page = new DOMParser().parseFromString(await get(overlayUrl), 'text/html');
  const creative = parseCreative(JSON.parse(page.getElementById('cuelay-creative')?.textContent ?? ''));
  // Fonts and images are relative to overlay.html; this page is somewhere else.
  const abs = (src: string) => new URL(src, overlayUrl).href;
  for (const f of creative.fonts) f.src = abs(f.src);
  for (const l of creative.layers) if (l.content.kind === 'image') l.content.src = abs(l.content.src);
  return { videoUrl, creative, clickThrough: text('ClickThrough'), adParameters: text('AdParameters') ?? '{}' };
}

/** A slot's ads today (their files' URLs are already absolute). */
async function loadSlot(slotUrl: string): Promise<Ad[]> {
  const r = await fetch(slotUrl);
  if (!r.ok) throw new Error(`${slotUrl}: HTTP ${r.status}`);
  return slotAds(await r.json());
}

const CSS = `
:host { display: block; }
.box { position: relative; width: 100%; overflow: hidden; background: #000; border-radius: inherit; }
video { position: absolute; object-fit: contain; }
.overlay { position: absolute; inset: 0; }
.box > button { position: absolute; z-index: 2; border: 0; border-radius: 16px; padding: 6px 12px;
  font: 600 13px system-ui, sans-serif; background: rgba(0,0,0,.7); color: #fff; cursor: pointer; }
.sound { left: 8px; bottom: 8px; }
.replay { left: 50%; top: 50%; transform: translate(-50%, -50%); font-size: 16px; padding: 10px 18px; }
.box.floating { position: fixed; right: 16px; bottom: 16px; width: min(320px, 45vw); z-index: 2147483000;
  border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.4); }
.close { right: 8px; top: 8px; }
.box:not(.floating) > .close { display: none; }`;

/** Video ad measurement's bar: half the player on screen for 2 continuous seconds of play. */
const VIEW_RATIO = 0.5;
const VIEW_SECONDS = 2;
const PROGRESS_MS = 5000; // a loop reports where it is this often
const STALL_S = 15; // a loop skips a video that has not moved for this long while it should play

/** Whether a loaded video has sound, as its browser tells it (Firefox, Safari, Chrome in turn); one that doesn't say counts as having it. */
function hasSound(video: HTMLVideoElement): boolean {
  const v = video as HTMLVideoElement & { mozHasAudio?: boolean; audioTracks?: { length: number }; webkitAudioDecodedByteCount?: number };
  return v.mozHasAudio ?? (v.audioTracks ? v.audioTracks.length > 0 : (v.webkitAudioDecodedByteCount ?? 1) > 0);
}

/** Where a sticky player is: in the corner, or sent back to its place by ✕. A page's reel hands it to its next ad. */
type Corner = { floating: boolean; closed: boolean };

/** The sticky player floating now, as its dock: one floats at a time, so a second docks the first. */
let floatingNow: (() => void) | undefined;

class CuelayVideo extends HTMLElement {
  private stop: (() => void) | undefined;
  /** The page's values for the creative's {variables}, over the tag's own (its defaults, e.g. for a signed-out
   *  shopper). Filled in this browser as text, so a logged-in shopper's name never leaves the page. Read when
   *  the ad starts: set it before then, e.g. right after the element. */
  vars: Record<string, string> = {};
  /** A store screen's: the ad with its files where the page saved them (blob: URLs), asked at each turn so a file
   *  saved mid-loop is used from its next. Failing, the ad as it came. Playlists only. */
  localize: ((ad: Ad) => Promise<Ad>) | undefined;
  private list: Ad[] | undefined;
  private looping = false; // an ad of the playlist is up, or one is about to be
  private last: { index: number; booking: string | undefined } | undefined; // the playlist ad last played
  private scan: (() => void) | undefined; // shows the playing ad's scanned layers
  private playStarted: number | undefined; // performance.now() when the playing ad went up

  /** A store screen's ads, played in turn for ever (tag and slot are then ignored): each to its end, then the next
   *  after it. A new list takes over when the ad playing ends; set while idle, it starts at once. No sound button
   *  and no Replay: nobody taps a store screen. */
  get playlist(): Ad[] | undefined { return this.list; }
  set playlist(ads: Ad[] | undefined) {
    this.list = ads;
    if (ads && this.isConnected && !this.looping) { this.last = undefined; this.advance(); }
  }

  /** A member's scan of `booking` reached this screen: if that ad is the one playing in the loop, its scanned
   *  layers show. If the ad has gone, nothing: the shopper's phone still gets the offer. */
  scanned(booking: string, age = 0): void {
    // `age`: seconds since the scan. A scan from an earlier round of the same ad (a late login) shows nothing.
    if (this.looping && booking === this.last?.booking && ofThisPlay(this.playStarted, performance.now(), age)) this.scan?.();
  }

  connectedCallback(): void {
    if (this.stop) return;
    if (this.list) { this.shadow(); this.advance(); return; }
    const tag = this.getAttribute('tag'), slot = this.getAttribute('slot'), src = this.getAttribute('src');
    if (!tag && !slot && !src) return this.say('ad not shown: no src, tag or slot attribute');
    const at = (url: string) => new URL(url, location.href).href;
    const fail = (e: unknown) => this.say(`ad not shown: ${e instanceof Error ? e.message : e}`);
    const shadow = this.shadow();
    this.stop = () => {}; // mounting
    if (!slot) return void this.mount(shadow, tag ? () => loadAd(at(tag)) : () => loadAdJson(at(src!))).catch(fail);
    loadSlot(at(slot)).then(ads => {
      // Booked ads: one, picked per page view. The owner's reel (nothing in it booked): all of it in turn, for ever.
      const reel = ads.length > 0 && ads.every(a => a.booking === undefined);
      const turn = (i: number, corner: Corner = { floating: false, closed: false }): void => {
        if (!this.stop) return; // removed
        this.stop();
        this.stop = () => {}; // mounting
        const next = reel ? { corner, next: (c: Corner) => turn((i + 1) % ads.length, c) } : undefined;
        this.mount(shadow, async () => ads[i], undefined, next).catch(fail);
      };
      turn(reel ? 0 : Math.floor(Math.random() * ads.length));
    }, fail);
  }

  disconnectedCallback(): void { this.stop?.(); this.stop = undefined; this.looping = false; }

  private shadow(): ShadowRoot {
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    shadow.replaceChildren(Object.assign(document.createElement('style'), { textContent: CSS }));
    return shadow;
  }

  /** The playlist's next ad, or idle when the list is empty. A bad ad is skipped after a second, so a list where
   *  every ad fails can't spin. */
  private advance(): void {
    this.stop?.();
    this.stop = undefined;
    const ads = this.list ?? [];
    const i = nextIndex(ads, this.last);
    this.looping = i >= 0 && this.isConnected;
    if (!this.looping) return;
    const ad = ads[i];
    this.last = { index: i, booking: ad.booking };
    const skip = (why: unknown) => {
      this.say(`ad skipped: ${why instanceof Error ? why.message : why}`);
      this.stop?.();
      this.stop = () => {}; // waiting
      setTimeout(() => { if (this.looping) this.advance(); }, 1000);
    };
    this.stop = () => {}; // mounting
    const local = this.localize;
    this.mount(this.shadowRoot ?? this.shadow(), async () => (local ? local(ad).catch(() => ad) : ad), { index: i, booking: ad.booking, onEnd: () => this.advance(), onError: skip }).catch(skip);
  }

  private say(line: string): void { this.dispatchEvent(new CustomEvent('cuelay', { detail: line, bubbles: true })); }

  private beacon(name: string): void {
    this.say(name);
    if (this.hasAttribute('pixels')) navigator.sendBeacon?.(new URL(`px/v-${name.split(' ')[0]}`, location.href));
  }

  private async mount(
    shadow: ShadowRoot, load: () => Promise<Ad | undefined>, loop?: { index: number; booking: string | undefined; onEnd: () => void; onError: (why: unknown) => void },
    reel?: { corner: Corner; next: (corner: Corner) => void }, // a page's reel: what plays when this one ends, in place of Replay
  ): Promise<void> {
    const play = newPlayId();
    let ad: Ad | undefined;
    // Announces the playback to the host page; a web ad with a `track` URL also posts it there. Only an error
    // is raised while the page is hidden: nothing is seen then.
    const raise = (event: PlayEvent['event'], more: Partial<PlayEvent> = {}) => {
      if (event !== 'error' && document.visibilityState !== 'visible') return;
      const booking = loop ? loop.booking : ad?.booking;
      this.dispatchEvent(new CustomEvent<PlayEvent>('cuelay-play', {
        detail: { play, ...(booking !== undefined ? { booking } : {}), ...(loop ? { index: loop.index } : {}), event, ...more }, bubbles: true,
      }));
      if (!loop && ad?.track && ['impression', 'q25', 'q50', 'q75', 'complete', 'error'].includes(event)) {
        try { fetch(`${ad.track}/${play}/${event}`, { method: 'POST', credentials: 'omit', keepalive: true }).catch(() => {}); } catch { /* a beacon never breaks the ad */ }
      }
    };
    if (loop) raise('attempt');
    try { await this.run(shadow, load, loop, raise, a => { ad = a; }, reel); } catch (e) { raise('error', { reason: 'playback' }); throw e; }
  }

  private async run(
    shadow: ShadowRoot, load: () => Promise<Ad | undefined>, loop: { index: number; booking: string | undefined; onEnd: () => void; onError: (why: unknown) => void } | undefined,
    raise: (event: PlayEvent['event'], more?: Partial<PlayEvent>) => void, setAd: (ad: Ad) => void,
    reel?: { corner: Corner; next: (corner: Corner) => void },
  ): Promise<void> {
    const ad = await load();
    if (ad) setAd(ad);
    if (!this.stop) return; // removed while loading
    if (!ad) return this.say('ad not shown: nothing booked');
    // The QR encoder only when the ad draws a QR code: it registers itself on a global the Stage reads.
    if (ad.creative.layers.some(l => l.content.kind === 'qr')) await import('../qr/main');
    if (!this.stop) return; // removed while loading
    const { width: W, height: H } = ad.creative.frame;

    const box = shadow.appendChild(document.createElement('div'));
    box.className = 'box';
    box.style.aspectRatio = `${W} / ${H}`;
    const video = box.appendChild(document.createElement('video'));
    video.muted = true; // muted autoplay is the only autoplay browsers allow
    video.playsInline = true;
    video.preload = 'auto';
    const root = box.appendChild(document.createElement('div'));
    root.className = 'overlay';
    // sticky: scrolled past once started, the box floats in a corner; the spacer keeps its place in the page.
    const sticky = !loop && this.hasAttribute('sticky');
    const spacer = shadow.appendChild(document.createElement('div'));
    spacer.className = 'spacer';
    spacer.hidden = true;
    spacer.style.aspectRatio = `${W} / ${H}`;
    let floating = false, closed = reel?.corner.closed ?? false, ratio = 0;
    const float = (on: boolean) => {
      if (on && floatingNow !== dock) { floatingNow?.(); floatingNow = dock; }
      if (!on && floatingNow === dock) floatingNow = undefined;
      floating = on;
      box.classList.toggle('floating', on);
      spacer.hidden = !on;
    };
    // Back in its place, it plays only if that place is in view.
    const dock = () => { float(false); inView = ratio >= VIEW_RATIO; if (!inView) video.pause(); };
    if (sticky && reel?.corner.floating) float(true); // the reel's last ad was in the corner: this one starts there
    const sound = document.createElement('button'); // put up by `offerSound`, once the video is known to have sound
    sound.className = 'sound';
    sound.textContent = '🔇 Tap for sound';

    // In design units, so the video's place holds at any size.
    const place = (d: Dimensions) => Object.assign(video.style, {
      left: `${(d.x / W) * 100}%`, top: `${(d.y / H) * 100}%`, width: `${(d.width / W) * 100}%`, height: `${(d.height / H) * 100}%`,
    });
    const whole: Dimensions = { x: 0, y: 0, width: W, height: H };
    place(whole);

    let ended = false; // the video reached its end (a creative that stops or skips itself earlier did not complete the ad)
    let inView = false, heldByAd = false, soundOn = false, extended = false, over = false;
    let progressFrom = -1; // the position of the last progress raised
    const play = () => { if (inView && !heldByAd && !over && !video.ended) video.play()?.catch(e => this.say(`could not play: ${e instanceof Error ? e.message : e}`)); };
    const finish = () => {
      if (over) return;
      over = true;
      const corner = { floating, closed };
      float(false);
      video.pause();
      // The 5-s signals stop short of the end: one last one covers the tail since the one before.
      if (loop && video.currentTime > Math.max(0, progressFrom)) { progressFrom = video.currentTime; raise('progress', { position: video.currentTime }); }
      if (ended || (Number.isFinite(video.duration) && video.currentTime >= video.duration - 0.25)) { this.beacon('complete'); raise('complete'); }
      if (loop) return queueMicrotask(loop.onEnd);
      if (reel) return queueMicrotask(() => reel.next(corner));
      const again = box.appendChild(document.createElement('button'));
      again.className = 'replay';
      again.textContent = '↻ Replay';
      // the same ad again: loading the slot afresh could pick another of its ads
      again.onclick = () => { this.stop?.(); this.stop = () => {}; this.mount(shadow, async () => ad).catch(e => this.say(`ad not shown: ${e instanceof Error ? e.message : e}`)); };
    };

    let session!: SimidSession;
    const later = (f: () => void) => queueMicrotask(f);
    const player = new FakePlayer({
      post: data => later(() => session.handle({ data })),
      // A playlist is a store screen, which can't open links; a page slot is the web, where the overlay does.
      // adHandles: the overlay opens the click-through itself, inside the viewer's tap.
      env: { creativeDimensions: whole, videoDimensions: whole, navigationSupport: loop ? 'notSupported' : 'adHandles', fullscreenAllowed: false, muted: true },
      onLog: line => this.say(`overlay: ${line}`),
      onGranted: (type, args) => {
        switch (type) {
          case 'Creative:requestPause': heldByAd = true; video.pause(); break;
          case 'Creative:requestPlay': heldByAd = false; play(); break;
          case 'Creative:requestResize': place(args.mediaDimensions as Dimensions); break;
          // A mute's end goes back to what the viewer chose: unmuting without their tap would stop the video.
          case 'Creative:requestChangeVolume': video.muted = args.muted === true || !soundOn; break;
          case 'Creative:requestChangeAdDuration': extended = true; break;
          case 'Creative:requestStop': case 'Creative:requestSkip': finish(); break;
          case 'Creative:clickThru': this.beacon(`click ${String(args.url ?? '')}`); break;
        }
      },
    });
    const overlay = mountOverlay({
      root,
      read: () => JSON.parse(JSON.stringify(ad.creative)),
      connect: h => (session = new SimidSession({ post: data => later(() => player.handle({ data })) }, h)),
    });

    sound.onclick = () => { // a toggle: the viewer can turn the sound off again
      soundOn = !soundOn;
      video.muted = !soundOn;
      sound.textContent = soundOn ? '🔊 Tap to mute' : '🔇 Tap for sound';
      this.beacon(soundOn ? 'unmute' : 'mute');
    };
    // Not on a video without sound (a slide show's). Asked again as it plays: sound may decode after the first frame.
    const offerSound = () => { if (!loop && !sound.isConnected && hasSound(video)) box.appendChild(sound); };
    video.addEventListener('loadeddata', offerSound);
    video.addEventListener('timeupdate', offerSound);
    video.addEventListener('error', () => {
      if (over) return;
      over = true;
      float(false);
      raise('error', { reason: errorReason(video.error?.code) });
      loop?.onError('the video did not load');
    });
    // The first presented frame is the impression; `playing` stands in where frames can't be told.
    let shown = false, stopped = false;
    const impression = () => { if (!shown && !stopped) { shown = true; raise('impression'); } };
    const frameId = 'requestVideoFrameCallback' in video ? video.requestVideoFrameCallback(impression) : undefined;
    if (frameId === undefined) video.addEventListener('playing', impression);
    const fired = new Set<string>();
    let lastTime = 0;
    video.addEventListener('timeupdate', () => {
      for (const q of crossed(lastTime, video.currentTime, video.duration)) if (!fired.has(q)) { fired.add(q); raise(q); }
      lastTime = video.currentTime;
    });
    video.addEventListener('timeupdate', () => player.timeupdate(video.currentTime));
    video.addEventListener('play', () => player.notify('Media:play'));
    video.addEventListener('pause', () => player.notify('Media:pause'));
    video.addEventListener('durationchange', () => player.notify('Media:durationchange', { duration: video.duration }));
    video.addEventListener('ended', () => { ended = true; player.notify('Media:ended'); if (!extended) finish(); });

    // Plays only while half of it is on screen; a view is 2 continuous seconds of that.
    // In a loop, a video that stops moving while it should play is skipped: one stuck ad mustn't hold the screen.
    let progressAt = Date.now();
    let started = false, seen = 0, viewed = false, still = 0, at = -1;
    const io = new IntersectionObserver(([e]) => {
      ratio = e.intersectionRatio;
      if (sticky && !closed && !over && (started || floating)) float(ratio < VIEW_RATIO); // a floating one docks even before it plays
      inView = ratio >= VIEW_RATIO || floating;
      if (inView) play(); else if (!video.paused) video.pause();
    }, { threshold: [0, VIEW_RATIO, 1] });
    if (sticky) {
      const close = box.appendChild(document.createElement('button'));
      close.className = 'close';
      close.textContent = '✕';
      close.setAttribute('aria-label', 'Close');
      close.onclick = () => { closed = true; dock(); };
    }
    const viewing = setInterval(() => {
      const playing = inView && !video.paused;
      if (playing && !started) { started = true; this.beacon('start'); }
      seen = playing ? seen + 0.1 : 0;
      if (!viewed && seen >= VIEW_SECONDS) {
        viewed = true;
        this.beacon('view');
        raise('view');
        // A store screen's page uploads its plays from the `cuelay-play` events. fetch, not sendBeacon: a beacon always sends cookies. cors (the default), so the page's Origin always goes.
        if (!loop && ad.views) fetch(ad.views, { method: 'POST', credentials: 'omit', keepalive: true }).catch(() => {});
      }
      const moved = video.currentTime !== at;
      at = video.currentTime;
      still = loop && inView && !heldByAd && !over && !video.ended && !moved ? still + 1 : 0;
      if (loop && playing && Date.now() - progressAt >= PROGRESS_MS) {
        progressAt = Date.now();
        if (video.currentTime !== progressFrom) { progressFrom = video.currentTime; raise('progress', { position: video.currentTime }); }
      }
      if (loop && still >= STALL_S * 10) { over = true; raise('error', { reason: 'playback' }); loop.onError('the video stalled'); }
    }, 100);

    if (loop) { this.scan = overlay.scanned; this.playStarted = performance.now(); }
    this.stop = () => {
      stopped = true;
      if (frameId !== undefined) video.cancelVideoFrameCallback?.(frameId);
      this.scan = this.playStarted = undefined;
      io.disconnect();
      clearInterval(viewing);
      overlay.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load(); // lets go of the download
      float(false);
      box.remove();
      spacer.remove();
    };

    video.src = ad.videoUrl;
    await session.start();
    await player.init(withVars(ad.adParameters, this.vars), ad.clickThrough);
    await player.startCreative();
    this.beacon('loaded');
    if (!stopped) io.observe(this); // skipped while it mounted: observing now would never be undone
  }
}

if (!customElements.get('cuelay-video')) customElements.define('cuelay-video', CuelayVideo);
