// <cuelay-video src="…/ad.json"> plays an exported ad.json; tag="…/vast/tag-1.xml" and slot="…" are the other sources
// (precedence: slot, tag, src). Cuelay's own player, as one HTML element. For a tag it plays the files an export
// already writes (the tag's VAST for the video and click-through, overlay.html for the creative JSON) with no IMA
// and no iframe. <cuelay-video slot="…/slot/<id>"> plays one of the ads booked in that slot today instead. The overlay runtime talks SIMID in-process to a player that is this element, as the editor preview
// does (src/editor/preview.ts), so every event and fallback behaves as in a real player. Its Shadow DOM keeps the
// page's CSS out of the ad and the ad's out of the page.
// Prototype: it fires a `cuelay` event per beacon (detail: the line) and, only with a `pixels` attribute, sends px/v-<name> to the page's own dev server.
import { withVars } from '../creative/ad-parameters';
import { parseCreative } from '../creative/creative';
import { FakePlayer } from '../protocol/fake-player';
import type { Dimensions } from '../protocol/messages';
import { SimidSession } from '../protocol/session';
import { mountOverlay } from '../runtime/overlay';
import { loadAdJson, nextIndex, ofThisPlay, pickAd, type Ad } from './slot';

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

/** One of the ads booked in a slot today (their files' URLs are already absolute), or none. */
async function loadSlot(slotUrl: string): Promise<Ad | undefined> {
  const r = await fetch(slotUrl);
  if (!r.ok) throw new Error(`${slotUrl}: HTTP ${r.status}`);
  return pickAd(await r.json(), Math.random());
}

const CSS = `
:host { display: block; }
.box { position: relative; width: 100%; overflow: hidden; background: #000; border-radius: inherit; }
video { position: absolute; object-fit: contain; }
.overlay { position: absolute; inset: 0; }
.box > button { position: absolute; z-index: 2; border: 0; border-radius: 16px; padding: 6px 12px;
  font: 600 13px system-ui, sans-serif; background: rgba(0,0,0,.7); color: #fff; cursor: pointer; }
.sound { left: 8px; bottom: 8px; }
.replay { left: 50%; top: 50%; transform: translate(-50%, -50%); font-size: 16px; padding: 10px 18px; }`;

/** Video ad measurement's bar: half the player on screen for 2 continuous seconds of play. */
const VIEW_RATIO = 0.5;
const VIEW_SECONDS = 2;
const STALL_S = 15; // a loop skips a video that has not moved for this long while it should play

/** Whether a loaded video has sound, as its browser tells it (Firefox, Safari, Chrome in turn); one that doesn't say counts as having it. */
function hasSound(video: HTMLVideoElement): boolean {
  const v = video as HTMLVideoElement & { mozHasAudio?: boolean; audioTracks?: { length: number }; webkitAudioDecodedByteCount?: number };
  return v.mozHasAudio ?? (v.audioTracks ? v.audioTracks.length > 0 : (v.webkitAudioDecodedByteCount ?? 1) > 0);
}

class CuelayVideo extends HTMLElement {
  private stop: (() => void) | undefined;
  /** The page's values for the creative's {variables}, over the tag's own (its defaults, e.g. for a signed-out
   *  shopper). Filled in this browser as text, so a logged-in shopper's name never leaves the page. Read when
   *  the ad starts: set it before then, e.g. right after the element. */
  vars: Record<string, string> = {};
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
    const load = slot ? () => loadSlot(at(slot)) : tag ? () => loadAd(at(tag)) : () => loadAdJson(at(src!));
    const shadow = this.shadow();
    this.stop = () => {}; // mounting
    this.mount(shadow, load).catch(e => this.say(`ad not shown: ${e instanceof Error ? e.message : e}`));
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
    this.mount(this.shadowRoot ?? this.shadow(), async () => ad, { onEnd: () => this.advance(), onError: skip }).catch(skip);
  }

  private say(line: string): void { this.dispatchEvent(new CustomEvent('cuelay', { detail: line, bubbles: true })); }

  private beacon(name: string): void {
    this.say(name);
    if (this.hasAttribute('pixels')) navigator.sendBeacon?.(new URL(`px/v-${name.split(' ')[0]}`, location.href));
  }

  private async mount(
    shadow: ShadowRoot, load: () => Promise<Ad | undefined>, loop?: { onEnd: () => void; onError: (why: unknown) => void },
  ): Promise<void> {
    const ad = await load();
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
    const sound = document.createElement('button'); // put up by `offerSound`, once the video is known to have sound
    sound.className = 'sound';
    sound.textContent = '🔇 Tap for sound';

    // In design units, so the video's place holds at any size.
    const place = (d: Dimensions) => Object.assign(video.style, {
      left: `${(d.x / W) * 100}%`, top: `${(d.y / H) * 100}%`, width: `${(d.width / W) * 100}%`, height: `${(d.height / H) * 100}%`,
    });
    const whole: Dimensions = { x: 0, y: 0, width: W, height: H };
    place(whole);

    let inView = false, heldByAd = false, soundOn = false, extended = false, over = false;
    const play = () => { if (inView && !heldByAd && !over) video.play()?.catch(e => this.say(`could not play: ${e instanceof Error ? e.message : e}`)); };
    const finish = () => {
      if (over) return;
      over = true;
      video.pause();
      this.beacon('complete');
      if (loop) return queueMicrotask(loop.onEnd);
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
      // adHandles: the overlay opens the click-through itself, inside the viewer's tap. Fullscreen needs a tap too,
      // so it isn't offered: a fullscreen event falls back as with a player that forbids it.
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

    sound.onclick = () => { soundOn = true; video.muted = false; sound.remove(); this.beacon('unmute'); };
    // Not on a video without sound (a slide show's). Asked again as it plays: sound may decode after the first frame.
    const offerSound = () => { if (!loop && !soundOn && !sound.isConnected && hasSound(video)) box.appendChild(sound); };
    video.addEventListener('loadeddata', offerSound);
    video.addEventListener('timeupdate', offerSound);
    if (loop) video.addEventListener('error', () => { if (!over) { over = true; loop.onError('the video did not load'); } });
    video.addEventListener('timeupdate', () => player.timeupdate(video.currentTime));
    video.addEventListener('play', () => player.notify('Media:play'));
    video.addEventListener('pause', () => player.notify('Media:pause'));
    video.addEventListener('durationchange', () => player.notify('Media:durationchange', { duration: video.duration }));
    video.addEventListener('ended', () => { player.notify('Media:ended'); if (!extended) finish(); });

    // Plays only while half of it is on screen; a view is 2 continuous seconds of that.
    // In a loop, a video that stops moving while it should play is skipped: one stuck ad mustn't hold the screen.
    let started = false, seen = 0, viewed = false, still = 0, at = -1;
    const io = new IntersectionObserver(([e]) => {
      inView = e.intersectionRatio >= VIEW_RATIO;
      if (inView) play(); else if (!video.paused) video.pause();
    }, { threshold: [0, VIEW_RATIO, 1] });
    const viewing = setInterval(() => {
      const playing = inView && !video.paused;
      if (playing && !started) { started = true; this.beacon('start'); }
      seen = playing ? seen + 0.1 : 0;
      if (!viewed && seen >= VIEW_SECONDS) {
        viewed = true;
        this.beacon('view');
        // A store screen's plays are counted by the slot server itself. fetch, not sendBeacon: a beacon always sends cookies.
        if (!loop && ad.views) fetch(ad.views, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true }).catch(() => {});
      }
      const moved = video.currentTime !== at;
      at = video.currentTime;
      still = loop && inView && !heldByAd && !over && !video.ended && !moved ? still + 1 : 0;
      if (loop && still >= STALL_S * 10) { over = true; loop.onError('the video stalled'); }
    }, 100);

    if (loop) { this.scan = overlay.scanned; this.playStarted = performance.now(); }
    let stopped = false;
    this.stop = () => {
      stopped = true;
      this.scan = this.playStarted = undefined;
      io.disconnect();
      clearInterval(viewing);
      overlay.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load(); // lets go of the download
      box.remove();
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
