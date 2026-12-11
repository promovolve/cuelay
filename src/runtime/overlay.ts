// Wires the creative, the stage, the clock and the Player track to a SIMID session.
import { answerLinkProblem, fillAnswerLink, parseAdParameters, type Answer } from '../creative/ad-parameters';
import { parseCreative, type Creative, type Layer } from '../creative/creative';
import { fillVariables } from '../creative/variables';
import { forPlayer, playerPlacement, playerShape } from '../creative/orientation';
import type { InitArgs } from '../protocol/messages';
import type { SessionHandlers, SimidSession } from '../protocol/session';
import { PlayerTrack } from './player-track';
import { clickUrl } from './qr';
import { Stage } from './stage';
import { MediaClock } from './timing';

/** A brand-lift answer: the card and the choice, nothing that identifies the viewer. */
export type { Answer };

export type OverlayOptions = {
  root: HTMLElement;
  /** Returns the creative JSON. Called inside `init`, so a throw rejects init instead of hanging it. */
  read: () => unknown;
  connect: (h: SessionHandlers) => SimidSession;
  openWindow?: (url: string) => void;
  /** Where answers go. Default is the §8 stub: a Creative:log line. */
  onAnswer?: (a: Answer, session: SimidSession) => void;
  /** Loads the filled answer link. Default: a fetch without cookies that outlives the ad; the preview logs instead. */
  send?: (url: string) => Promise<unknown> | void;
  now?: () => number;
};

const FRAME_MS = 50;
const DEFAULT_SKIP_OFFSET = 5;
/** How long a card's thank-you shows before the card goes (and its pause ends). */
const THANKS_MS = 2000;

/** The skip control the player hands to the creative (`skippableState: 'adHandles'`; IMA draws none). */
function skipButton(root: HTMLElement, onSkip: () => void): HTMLButtonElement {
  const b = root.appendChild(document.createElement('button'));
  b.type = 'button';
  b.dataset.cuelaySkip = '';
  Object.assign(b.style, {
    position: 'absolute', right: '0', bottom: '64px', zIndex: '1', padding: '8px 16px',
    font: '600 14px system-ui, sans-serif', color: '#fff', background: 'rgba(0,0,0,.7)',
    border: '1px solid rgba(255,255,255,.5)', borderRight: '0', cursor: 'pointer',
  });
  b.addEventListener('click', () => { if (!b.disabled) onSkip(); });
  return b;
}

export function mountOverlay(opts: OverlayOptions): { destroy(): void; scanned(): void } {
  const now = opts.now ?? (() => performance.now());
  const openWindow = opts.openWindow ?? ((url: string) => { window.open(url, '_blank', 'noopener'); });
  const onAnswer = opts.onAnswer ?? ((a: Answer, s: SimidSession) => s.log(`answer ${a.card} ${a.choice}`));
  // no-store: a replay's identical answer must reach the server, not a cached pixel.
  const send = opts.send ?? ((url: string) => fetch(url, { mode: 'no-cors', credentials: 'omit', keepalive: true, cache: 'no-store' }));
  let answerLink: string | undefined;
  let urls: { qr?: string; click?: string } = {}; // AdParameters' qr and click
  /** A link the tag carries that the ad can't use is said once, in the player's log: else it looks like no answers. */
  const ignored = (adParameters: string) => {
    let raw: unknown;
    try { raw = (JSON.parse(adParameters) as { answers?: unknown } | null)?.answers; } catch { return; }
    if (raw !== undefined) session.log(`answer link ignored: ${typeof raw === 'string' ? answerLinkProblem(raw) : 'not a string'}`);
  };
  const clock = new MediaClock();
  let creative: Creative | undefined;
  let init: InitArgs | undefined;
  let stage: Stage | undefined;
  let track: PlayerTrack | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  let videoDuration: number | undefined;
  let skip: { button: HTMLButtonElement; offset: number; label: string } | undefined;
  const thanks = new Set<ReturnType<typeof setTimeout>>();

  const updateSkip = (t: number) => {
    if (!skip) return;
    const left = Math.ceil(skip.offset - t);
    const label = left > 0 ? `Skip in ${left}` : 'Skip ›';
    if (label === skip.label) return;
    skip.label = skip.button.textContent = label;
    skip.button.disabled = left > 0;
  };

  const frame = () => {
    if (!stage || !track) return;
    const t = clock.time(now());
    track.tick(t);
    stage.update(t, id => track!.phase(id, t));
    updateSkip(t);
  };

  const requestSkip = () => {
    void session.request('Creative:requestSkip', {}).then(r => {
      if (!r.ok) session.log(`refused skip: ${r.errorCode ?? ''} ${r.message}`.trim());
    });
  };

  const click = (layer: Layer, e: MouseEvent) => {
    const url = clickUrl(layer, init?.creativeData.clickThruUrl, urls);
    const nav = session.env?.environmentData.navigationSupport;
    if (!url || !nav || nav === 'notSupported') return;
    if (nav === 'adHandles') openWindow(url); // synchronously, inside the viewer's gesture
    void session.request('Creative:clickThru', { x: e.clientX, y: e.clientY, playerHandles: nav === 'playerHandles', url });
  };

  const answer = (layer: Layer, choice: number | 'skip') => {
    const a = { card: layer.id, choice };
    onAnswer(a, session);
    // Once per card per play: the stage answers a card once, then dismisses it for the rest of the play.
    if (answerLink) {
      const url = fillAnswerLink(answerLink, a);
      // A failure never reaches the viewer: no error, no delay to the thank-you or the pause.
      void Promise.resolve().then(() => send(url))
        .catch((e: unknown) => session.log(`answer link failed: ${e instanceof Error ? e.message : String(e)}`));
    }
    const done = () => {
      stage?.dismiss(layer.id);
      if ('event' in layer.timing) track?.resume(layer.timing.event);
    };
    if (choice === 'skip' || layer.content.kind !== 'card' || layer.content.thanks === undefined) return done();
    stage?.thank(layer.id); // the video stays paused under the thank-you
    thanks.add(setTimeout(done, THANKS_MS));
  };

  const destroy = () => {
    clearInterval(interval);
    for (const t of thanks) clearTimeout(t);
    track?.destroy();
    stage?.destroy();
    skip?.button.remove();
    stage = track = skip = undefined;
    session.dispose();
  };

  const session: SimidSession = opts.connect({
    init: args => {
      const params = parseAdParameters(args.creativeData.adParameters);
      answerLink = params.answers;
      urls = { qr: params.qr, click: params.click };
      if (!answerLink) ignored(args.creativeData.adParameters);
      // The player's shape and whether it can open links, once, at start: what is for another is dropped for the whole ad.
      const c = forPlayer(fillVariables(parseCreative(opts.read()), params.vars ?? {}), {
        orientation: playerShape(args.environmentData?.videoDimensions),
        placement: playerPlacement(args.environmentData?.navigationSupport),
      });
      creative = c;
      init = args;
      stage = new Stage(c, opts.root, { click, answer, log: line => session.log(line) }, { clickThrough: args.creativeData.clickThruUrl, ...urls });
      const tr = new PlayerTrack(c.events, { session, clock, now, videoDuration: () => videoDuration ?? c.duration, onVideo: (id, s) => stage?.video(id, s) });
      track = tr;
      if (args.environmentData.skippableState === 'adHandles') {
        const offset = params.skipOffset ?? DEFAULT_SKIP_OFFSET;
        skip = { button: skipButton(opts.root, requestSkip), offset, label: '' };
      }
      // Render only, every layer in its enter pose: the first frame after start shows those from 0 s entering.
      // No track.tick here: session.env is set once init resolves, and events fire after start.
      updateSkip(0);
    },
    startCreative: () => { interval = setInterval(frame, FRAME_MS); },
  });

  session.on('Media:timeupdate', ({ currentTime }) => { clock.sync(currentTime, now()); frame(); });
  session.on('Media:pause', () => clock.pause(now()));
  session.on('Media:play', () => clock.play(now()));
  session.on('Media:durationchange', ({ duration }) => {
    if (!(duration > 0) || duration === videoDuration) return;
    videoDuration = duration;
    track?.durationChanged();
  });
  session.on('Media:ended', () => track?.ended());
  session.on('Player:adStopped', destroy);
  session.on('Player:adSkipped', destroy);
  session.on('Player:fatalError', destroy);

  // A scan of this ad reached the host: its scanned events' layers show (nothing before the ad has started).
  return { destroy, scanned: () => track?.scanned() };
}
