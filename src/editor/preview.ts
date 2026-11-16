// The preview (§6.1): the reference video under the real overlay runtime, talking SIMID to a fake player in
// the same page. What the fake player grants is applied to the <video>; what it refuses, the runtime's
// fallbacks handle, exactly as in a real player.
import type { Creative } from '../creative/creative';
import { FakePlayer } from '../protocol/fake-player';
import type { Dimensions } from '../protocol/messages';
import { SimidSession } from '../protocol/session';
import { mountOverlay } from '../runtime/overlay';
import { fitFrame } from './canvas';

export type PreviewOptions = {
  /** With every src already a URL the page can load (see `shownCreative`). */
  creative: Creative;
  videoUrl: string;
  /** One line per thing the player granted and per Creative:log message. */
  log: (line: string) => void;
  /** The tag config the VAST would carry (its skip offset and text variables). Default `'{}'`: no tag. */
  adParameters?: string;
  /** Each time the player tells the creative (Media:timeupdate), the same number, for the editor's playhead. */
  time?: (t: number) => void;
  /** The ad is over, once: the video ended (unless an extend was granted), or a stop or skip was granted. */
  ended?: () => void;
};

export function mountPreview(host: HTMLElement, o: PreviewOptions): { refuse(on: boolean): void; destroy(): void } {
  const { frame } = o.creative;
  const el = host.appendChild(document.createElement('div'));
  el.className = 'cuelay-preview';
  const video = el.appendChild(document.createElement('video'));
  video.playsInline = true;
  video.preload = 'auto';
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
  let lastResize = -Infinity;
  const player = new FakePlayer({
    post: data => later(() => session.handle({ data })),
    env: { creativeDimensions: whole, videoDimensions: whole },
    onLog: log,
    onGranted: (type, args) => {
      const name = type.slice('Creative:'.length);
      // A shrink with a transition is a resize a frame: one line for the run, not one per step.
      const run = name === 'requestResize' && Date.now() - lastResize < 100;
      if (name === 'requestResize') lastResize = Date.now();
      if (!run) log(`granted ${name}`);
      switch (name) {
        case 'requestPause': video.pause(); break;
        case 'requestPlay': play(); break;
        case 'requestResize': place(args.mediaDimensions as Dimensions); break;
        case 'requestChangeVolume': video.muted = args.muted === true; break;
        case 'requestStop': case 'requestSkip': video.pause(); log('ad stopped'); finish(); break;
        case 'requestChangeAdDuration': extended = true; break;
        case 'requestFullscreen': log('fullscreen (not shown in the preview)'); break;
      }
    },
  });
  const overlay = mountOverlay({
    root,
    read: () => JSON.parse(JSON.stringify(o.creative)), // the runtime's own copy, as from overlay.html
    connect: h => (session = new SimidSession({ post: data => later(() => player.handle({ data })) }, h)),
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

  void (async () => {
    await session.start();
    if (!dead) await player.init(o.adParameters ?? '{}');
    if (!dead) await player.startCreative();
    if (!dead) play();
  })();

  return {
    refuse(on) { player.refuseAll = on; },
    destroy() {
      if (dead) return;
      dead = true;
      resize?.disconnect();
      overlay.destroy(); // its timers, its stylesheet and the session, now
      video.pause();
      video.removeAttribute('src');
      video.load(); // lets go of the download
      el.remove();
    },
  };
}
