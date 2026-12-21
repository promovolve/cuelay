// The preview (§6.1): the reference video under the real overlay runtime, talking SIMID to a fake player in
// the same page. What the fake player grants is applied to the <video>; what it refuses, the runtime's
// fallbacks handle, exactly as in a real player.
import type { Creative, Placement } from '../creative/creative';
import { FakePlayer } from '../protocol/fake-player';
import type { Dimensions } from '../protocol/messages';
import { SimidSession } from '../protocol/session';
import { mountOverlay } from '../runtime/overlay';
import { eventName } from './actions';
import { fitFrame } from './canvas';

export type PreviewOptions = {
  /** `screen`: the player can't open links (SIMID's `notSupported`), so the ad shows its screen layers. Default: the web's. */
  placement?: Placement;
  /** With every src already a URL the page can load (see `shownCreative`). */
  creative: Creative;
  videoUrl: string;
  /** One line per thing the player granted and per Creative:log message. */
  log: (line: string) => void;
  /** The tag config the VAST would carry (its skip offset and text variables). Default `'{}'`: no tag. */
  adParameters?: string;
  /** Where a click goes (the tag in view's click-through): what a QR layer's code encodes. Default none: no code is drawn. */
  clickThrough?: string;
  /** Each time the player tells the creative (Media:timeupdate), the same number, for the editor's playhead. */
  time?: (t: number) => void;
  /** The ad is over, once: the video ended (unless an extend was granted), or a stop or skip was granted. */
  ended?: () => void;
  /** Seconds into the video to start at (the playhead), so a late event is checked without waiting for it. */
  start?: number;
  /** The player's size, in px. Default: the design frame. */
  size?: { width: number; height: number };
};

/** The runtime's own log lines (player-track.ts, overlay.ts), said in the designer's words. */
function describeLog(c: Creative, line: string): string {
  const refused = /^refused (end )?(\S+) (\S+?):/.exec(line);
  const e = refused && c.events.find(x => x.id === refused[3]);
  if (refused && e && e.type !== 'scanned') {
    return refused[1] ? `Player refused to end ${eventName(e)}`
      : `Player refused ${eventName(e)}: ${e.fallback === 'skip' ? 'its layers are skipped' : 'its layers show anyway, over the full video'}`;
  }
  if (line.startsWith('refused skip')) return 'Player refused to skip the ad';
  const answer = /^answer (\S+) (\S+)$/.exec(line);
  const card = answer && c.layers.find(l => l.id === answer[1])?.content;
  if (answer && card?.kind === 'card') {
    return answer[2] === 'skip' ? `Viewer skipped “${card.question}”` : `Viewer answered “${card.question}”: ${card.choices[Number(answer[2])] ?? answer[2]}`;
  }
  return line;
}

export function mountPreview(host: HTMLElement, o: PreviewOptions): { refuse(on: boolean): void; scan(): void; destroy(): void } {
  const frame = o.size ?? o.creative.frame; // the player's size: the layers' constraints place them in it
  const el = host.appendChild(document.createElement('div'));
  el.className = 'cuelay-preview';
  const video = el.appendChild(document.createElement('video'));
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = o.placement === 'screen'; // a store screen is silent: its player never offers sound
  const place = (d: Dimensions): void => {
    Object.assign(video.style, { left: `${d.x}px`, top: `${d.y}px`, width: `${d.width}px`, height: `${d.height}px` });
  };
  const whole: Dimensions = { x: 0, y: 0, width: frame.width, height: frame.height };
  place(whole);
  const root = el.appendChild(document.createElement('div'));
  root.className = 'cuelay-preview-overlay';
  fitFrame(host, el, frame);
  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => fitFrame(host, el, frame));
  resize?.observe(host);

  let dead = false;
  const log = (line: string): void => { if (!dead) o.log(line); };
  const play = (): void => { video.play()?.catch((e: unknown) => log(`the video could not play: ${e instanceof Error ? e.message : e}`)); };
  /** Like postMessage: delivered later, and never after the preview is gone. */
  const later = (f: () => void): void => queueMicrotask(() => { if (!dead) f(); });

  // A granted extend keeps the ad on past the video: the creative stops it when its extra time is up.
  let extended = false;
  let over = false;
  const finish = (): void => {
    if (over) return;
    over = true;
    later(() => o.ended?.()); // after the handler that saw the end, which may still be using the preview
  };

  let session!: SimidSession;
  /** Each line says when, by the video's time, and what happened, in words. */
  const say = (what: string, t = video.currentTime): void => log(`${t.toFixed(1)} s · ${what}`);
  // A shrink with a transition is a resize a frame: one line for the run, at the size it reached.
  // A run ends 100 ms after its last step, or when the video turns (a shrink, then its restore).
  let resizing: { t: number; to: Dimensions; dir: number; timer: ReturnType<typeof setTimeout> } | undefined;
  let size: Dimensions = whole;
  const sayResize = (): void => {
    if (!resizing) return;
    const { t, to } = resizing;
    clearTimeout(resizing.timer);
    resizing = undefined;
    if (to.width >= frame.width && to.height >= frame.height) return say('Player put the video back to full size', t);
    const corner = `${to.y > 0 ? 'bottom' : 'top'} ${to.x > 0 ? 'right' : 'left'}`;
    say(`Player shrank the video to ${Math.round((to.width / frame.width) * 100)}%, ${corner}`, t);
  };
  const player = new FakePlayer({
    post: data => later(() => session.handle({ data })),
    env: { creativeDimensions: whole, videoDimensions: whole, ...(o.placement === 'screen' ? { navigationSupport: 'notSupported' as const, muted: true } : {}) },
    onLog: line => say(describeLog(o.creative, line)),
    onGranted: (type, args) => {
      const name = type.slice('Creative:'.length);
      if (name !== 'requestResize') sayResize(); // a run ends before the next thing is said
      switch (name) {
        case 'requestPause': video.pause(); say('Player paused the video'); break;
        case 'requestPlay': play(); say('Player played the video again'); break;
        case 'requestResize': {
          const to = args.mediaDimensions as Dimensions;
          const dir = Math.sign(to.width - size.width);
          place((size = to));
          if (resizing && dir !== resizing.dir) sayResize();
          if (resizing) clearTimeout(resizing.timer);
          resizing = { t: resizing?.t ?? video.currentTime, to, dir, timer: setTimeout(sayResize, 100) };
          break;
        }
        case 'requestChangeVolume':
          video.muted = args.muted === true || o.placement === 'screen';
          say(o.placement === 'screen' ? 'A screen has no sound' : video.muted ? 'Player muted the sound' : 'Player turned the sound back on');
          break;
        case 'requestStop': video.pause(); say('The ad ended'); finish(); break;
        case 'requestSkip': video.pause(); say('The ad was skipped'); finish(); break;
        case 'requestChangeAdDuration': {
          extended = true;
          const past = Math.round((Number(args.duration) - o.creative.duration) * 10) / 10;
          say(past > 0 ? `Player let the ad run ${past} s past the video` : `Player let the ad run to ${Number(args.duration).toFixed(1)} s`);
          break;
        }
        default: say(`Player allowed ${name}`);
      }
    },
  });
  const overlay = mountOverlay({
    root,
    read: () => JSON.parse(JSON.stringify(o.creative)), // the runtime's own copy, as from overlay.html
    connect: h => (session = new SimidSession({ post: data => later(() => player.handle({ data })) }, h)),
    send: url => say(`Answer link, not loaded while designing: ${url}`), // no counts from designing
  });

  const notify = (type: 'Media:play' | 'Media:pause' | 'Media:ended') => (): void => player.notify(type);
  video.addEventListener('timeupdate', () => {
    if (dead) return;
    player.timeupdate(video.currentTime);
    o.time?.(video.currentTime);
  });
  video.addEventListener('play', notify('Media:play'));
  video.addEventListener('pause', notify('Media:pause'));
  video.addEventListener('ended', () => {
    player.notify('Media:ended');
    if (!extended) finish();
  });
  video.addEventListener('durationchange', () => player.notify('Media:durationchange', { duration: video.duration }));
  video.src = o.videoUrl;
  if (o.start) video.currentTime = o.start; // before it loads: where it starts playing

  let started = false;
  let asked = false; // a scan before the ad has started: shown once it has
  const scan = (): void => {
    if (dead) return;
    if (!started) { asked = true; return; }
    overlay.scanned();
    for (const e of o.creative.events) if (e.type === 'scanned') log(`A member scanned: the reply shows for ${e.duration} s`);
  };

  void (async () => {
    await session.start();
    if (!dead) await player.init(o.adParameters ?? '{}', o.clickThrough);
    if (!dead) await player.startCreative();
    if (dead) return;
    play();
    started = true;
    if (asked) scan();
  })();

  return {
    refuse(on) { player.refuseAll = on; },
    /** What a store screen does when a member scans this ad's QR code (src/player/cuelay-video.ts). */
    scan,
    destroy() {
      if (dead) return;
      dead = true;
      if (resizing) clearTimeout(resizing.timer);
      resize?.disconnect();
      overlay.destroy(); // its timers, its stylesheet and the session, now
      video.pause();
      video.removeAttribute('src');
      video.load(); // lets go of the download
      el.remove();
    },
  };
}
