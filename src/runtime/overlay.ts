// Wires the creative, the stage, the clock and the Player track to a SIMID session.
import { parseCreative, type Creative, type Layer } from '../creative/creative';
import type { InitArgs } from '../protocol/messages';
import type { SessionHandlers, SimidSession } from '../protocol/session';
import { PlayerTrack } from './player-track';
import { Stage } from './stage';
import { MediaClock } from './timing';

/** A brand-lift answer: the card and the choice, nothing that identifies the viewer. */
export type Answer = { card: string; choice: number | 'skip' };

export type OverlayOptions = {
  root: HTMLElement;
  /** Returns the creative JSON. Called inside `init`, so a throw rejects init instead of hanging it. */
  read: () => unknown;
  connect: (h: SessionHandlers) => SimidSession;
  openWindow?: (url: string) => void;
  /** Where answers go. Default is the §8 stub: a Creative:log line. */
  onAnswer?: (a: Answer, session: SimidSession) => void;
  now?: () => number;
};

const FRAME_MS = 50;

export function mountOverlay(opts: OverlayOptions): { destroy(): void } {
  const now = opts.now ?? (() => performance.now());
  const openWindow = opts.openWindow ?? ((url: string) => { window.open(url, '_blank', 'noopener'); });
  const onAnswer = opts.onAnswer ?? ((a: Answer, s: SimidSession) => s.log(`answer ${a.card} ${a.choice}`));
  const clock = new MediaClock();
  let creative: Creative | undefined;
  let init: InitArgs | undefined;
  let stage: Stage | undefined;
  let track: PlayerTrack | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let videoDuration: number | undefined;

  const frame = () => {
    if (!stage || !track) return;
    const t = clock.time(now());
    track.tick(t);
    stage.update(t, id => track!.phase(id, t));
  };

  const click = (layer: Layer, e: MouseEvent) => {
    const url = layer.click?.url ?? init?.creativeData.clickThruUrl;
    const nav = session.env?.environmentData.navigationSupport;
    if (!url || !nav || nav === 'notSupported') return;
    if (nav === 'adHandles') openWindow(url); // synchronously, inside the viewer's gesture
    void session.request('Creative:clickThru', { x: e.clientX, y: e.clientY, playerHandles: nav === 'playerHandles', url });
  };

  const answer = (layer: Layer, choice: number | 'skip') => {
    stage?.dismiss(layer.id);
    onAnswer({ card: layer.id, choice }, session);
    if ('event' in layer.timing) track?.resume(layer.timing.event);
  };

  const destroy = () => {
    clearInterval(interval);
    track?.destroy();
    stage?.destroy();
    stage = track = undefined;
    session.dispose();
  };

  const session: SimidSession = opts.connect({
    init: args => {
      const c = parseCreative(opts.read());
      creative = c;
      init = args;
      stage = new Stage(c, opts.root, { click, answer });
      const tr = new PlayerTrack(c.events, { session, clock, now, videoDuration: () => videoDuration ?? c.duration });
      track = tr;
      // Render only: no track.tick here. session.env is set once init resolves, and events fire after start.
      stage.update(0, id => tr.phase(id, 0));
    },
    startCreative: () => { interval = setInterval(frame, FRAME_MS); },
  });

  session.on('Media:timeupdate', ({ currentTime }) => { clock.sync(currentTime, now()); frame(); });
  session.on('Media:pause', () => clock.pause(now()));
  session.on('Media:play', () => clock.play(now()));
  session.on('Media:durationchange', ({ duration }) => { videoDuration = duration; });
  session.on('Media:ended', () => track?.ended());
  session.on('Player:adStopped', destroy);
  session.on('Player:adSkipped', destroy);
  session.on('Player:fatalError', destroy);

  return { destroy };
}
