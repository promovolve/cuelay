// The timeline (§6.1): a ruler, the Player track and one row per layer (a shrink's panels share one), on the video's clock. Everything is
// stored in seconds; pixels exist only here. A drag is one undo step: the first move commits, the rest replace.
import { html, nothing, render } from 'lit-html';
import type { Layer, PlayerEvent } from '../creative/creative';
import type { Project } from '../project/project';
import { eventName, eventWindow, setTiming, tenth, updateEvent } from './actions';
import { panelOf, pressSelection, toggleSelection } from './groups';
import { meets, whereOf } from '../creative/orientation';
import { placeBadge, shapeBadge, viewer as viewing } from './canvas';
import type { Ui } from './app';
import type { Store } from './store';
import { w } from './words';

export type TimelineOptions = {
  store: Store<Project>; ui: () => Ui; setUi: (u: Partial<Ui>) => void;
  /** The Player row's +: an event of this type at the playhead, or a squeezeback (a shrink and its bands). */
  addEvent?: (type: Exclude<PlayerEvent['type'], 'scanned'> | 'squeezeback') => void;
  /** The playhead placed by hand: `done` false while a press on the ruler is still down, true when it is let go or a key placed it. */
  seek?: (done: boolean) => void;
};
const EVENT_TYPES = (): readonly (readonly [Exclude<PlayerEvent['type'], 'scanned'> | 'squeezeback', string])[] => [
  ['shrink', w('Shrink')], ['pause', w('Pause')], ['mute', w('Mute')], ['fullscreen', w('Fullscreen')], ['extend', w('Extend')], ['squeezeback', w('Squeezeback: shrink + bands')],
];

/** What each asks of the player, one line under its name in the menu. */
const EVENT_HINTS = (): Record<ReturnType<typeof EVENT_TYPES>[number][0], string> => ({
  shrink: w('Shrinks the video to make room for layers'), pause: w('Pauses the video while layers show'),
  mute: w('Mutes the sound for a while'), fullscreen: w('Asks the player to go fullscreen'),
  extend: w('Keeps the ad on after the video ends'), squeezeback: w('Shrinks the video and fills the space with bands'),
});

const LABELS = 120; // px, the column of row names
const DRAG = 3; // screen px before a press becomes a drag
const SNAP = 6; // screen px within which an edge takes the playhead's time
const PAST = 8; // px: the least a span past the video's end is drawn with, pinned to the track's end
const EXTEND = 48; // px: about how wide an extend's "+N s" chip is drawn, for packing lanes
type Gesture = {
  pointer: number; x: number;
  /** The project when the gesture began: every move is computed from it, not from the last move. */
  base: Project;
  on: 'ruler' | 'bar' | 'event' | 'empty'; id?: string; edge?: 'in' | 'out'; shift: boolean;
  dragged: boolean; committed: boolean;
};

export function mountTimeline(host: HTMLElement, o: TimelineOptions): { update(): void; destroy(): void } {
  const { store } = o;
  const el = host.appendChild(document.createElement('div'));
  el.className = 'timeline';
  let gesture: Gesture | null = null;
  /** Why the event being dragged can't go where it was pulled. */
  let refusal: { id: string; message: string } | undefined;

  /** Pixels per second. A host with no size yet (or in a test DOM) gets a 600 px track. */
  const scale = (): number => {
    const width = host.clientWidth - LABELS;
    return (width > 0 ? width : 600) / store.state.creative.duration;
  };

  /** A squeezeback's panels are one row, and are selected together. */
  const selectLayer = (id: string, shift: boolean): void => {
    const ids = panelOf(store.state.creative.layers.find(l => l.id === id)) ? pressSelection(store.state, id) : [id];
    o.setUi({ selection: shift ? toggleSelection(o.ui().selection, ids) : ids, event: undefined });
  };
  const selectEvent = (id: string): void => o.setUi({ selection: [], event: id });

  function update(): void {
    const { layers, events, duration } = store.state.creative;
    const ui = o.ui();
    const k = scale();
    const px = (s: number): string => `${Math.round(s * k * 100) / 100}px`;
    const past = (w: { out: number }): boolean => w.out > duration + 1e-9;
    /** A span past the end of a shorter reference video is pinned to the track's end, so it can still be seen and pressed. */
    const span = (w: { in: number; out: number }): string => {
      if (!past(w)) return `left:${px(w.in)};width:${px(w.out - w.in)}`;
      const end = duration * k;
      const left = Math.max(0, Math.min(w.in * k, end - PAST));
      return `left:${Math.round(left * 100) / 100}px;width:${Math.round((end - left) * 100) / 100}px`;
    };

    // Events that overlap on the track each get a lane, so none hides another. Packed by drawn pixels
    // (a span past the end is pinned there; an extend sits at the end, about EXTEND px wide).
    const drawn = events.map(e => {
      if (e.type === 'extend') return { left: duration * k - EXTEND, right: duration * k };
      const w = eventWindow(store.state, e);
      return past(w) ? { left: Math.max(0, Math.min(w.in * k, duration * k - PAST)), right: duration * k } : { left: w.in * k, right: w.out * k };
    });
    const ends: number[] = [];
    const laneOf = new Map<string, number>();
    for (const i of events.map((_, i) => i).sort((a, b) => drawn[a].left - drawn[b].left)) {
      let lane = ends.findIndex(end => end <= drawn[i].left + 1e-6);
      if (lane < 0) lane = ends.length;
      ends[lane] = drawn[i].right;
      laneOf.set(events[i].id, lane);
    }

    // On a frame size that shows one viewer's ad, what is for the other shape is greyed (still there to change).
    const viewer = viewing(ui);
    const badges = (x: Layer | PlayerEvent) => { const w = whereOf(store.state.creative, x); return html`${shapeBadge(w.orientation)}${placeBadge(w.placement)}`; };
    const other = (x: Layer | PlayerEvent): boolean => !meets(whereOf(store.state.creative, x), viewer);
    const event = (e: PlayerEvent) => {
      const chip = e.type === 'extend'; // no span on the track: a chip at its end
      const beyond = !chip && past(eventWindow(store.state, e));
      return html`
        <div class="tl-event ${chip ? 'tl-extend' : ''} ${ui.event === e.id ? 'selected' : ''}" data-event=${e.id} ?data-beyond=${beyond} ?data-refused=${refusal?.id === e.id} ?data-other-shape=${other(e)}
          role="button" tabindex="0" title=${beyond ? w('{event}: past the end of the video', { event: eventName(e) }) : eventName(e)} aria-label=${eventName(e)}
          style="${chip ? 'right:0px' : span(eventWindow(store.state, e))};--lane:${laneOf.get(e.id)}"
          @keydown=${(key: KeyboardEvent) => { if (key.key === 'Enter') selectEvent(e.id); }}>${badges(e)}${e.type === 'extend'
            ? w('+{n} s', { n: e.by }) // its length is set in the properties, and it sits at the end
            : e.type === 'scanned' ? w('On scan · {n} s', { n: e.duration }) // follows its QR code: set in the code's panel
            : html`${eventName(e)}<i data-edge="in"></i><i data-edge="out"></i>`}</div>`;
    };
    /** Beside the refused event, in its lane: what stopped it. */
    const refusalNote = () => {
      const e = refusal && events.find(x => x.id === refusal!.id);
      if (!e || !refusal) return nothing;
      const i = events.indexOf(e);
      return html`<span class="tl-refusal" role="status" style="left:${Math.round(Math.max(0, Math.min(drawn[i].right + 4, duration * k - 220)) * 100) / 100}px;--lane:${laneOf.get(e.id)}">${refusal.message}</span>`;
    };
    const row = (l: Layer, name = l.name) => {
      const t = l.timing;
      const bound = 'event' in t ? events.find(e => e.id === t.event) : undefined;
      const w = 'event' in t ? bound && eventWindow(store.state, bound) : t;
      return html`
        <div class="tl-row" data-row=${l.id} ?inert=${!!ui.preview} ?data-other-shape=${other(l)}>
          <span class="tl-label" title=${name}>${badges(l)}${name}</span>
          <div class="tl-track">${w ? html`
            <div class="tl-bar ${ui.selection.includes(l.id) ? 'selected' : ''}" data-bar=${l.id} ?data-bound=${'event' in t} ?data-beyond=${past(w)} style=${span(w)}>
              ${'event' in t ? nothing : html`<i data-edge="in"></i><i data-edge="out"></i>`}
            </div>` : nothing}</div>
        </div>`;
    };

    render(html`
      <div class="tl-row">
        <output class="tl-label tl-time">${w('{time} / {duration} s', { time: ui.time.toFixed(1), duration: duration.toFixed(1) })}</output>
        <div class="tl-track tl-ruler" data-ruler role="slider" tabindex="0" aria-label=${w('Playhead')}
          aria-valuemin="0" aria-valuemax=${duration} aria-valuenow=${ui.time} aria-valuetext=${w('{time} of {duration} s', { time: ui.time.toFixed(1), duration: duration.toFixed(1) })}
          @keydown=${seekKey}>${Array.from({ length: Math.floor(duration) + 1 }, (_, s) => html`<i style="left:${px(s)}">${s % 5 ? nothing : s}</i>`)}</div>
      </div>
      <div class="tl-row" data-row="player" style="--lanes:${Math.max(1, ends.length)}" ?inert=${!!ui.preview}>
        <span class="tl-label">
          <button class="tl-add" data-menu="add-event" popovertarget="tl-events" aria-haspopup="true" title=${w('Add a Player event at the playhead')}>＋ ${w('Player event')}</button>
          <div class="menu" id="tl-events" popover
            @toggle=${(e: Event) => {
              // over its button: the timeline is the bottom of the window
              if ((e as Event & { newState?: string }).newState !== 'open') return;
              const at = el.querySelector('[popovertarget="tl-events"]')!.getBoundingClientRect();
              const pop = e.target as HTMLElement;
              Object.assign(pop.style, { top: `${Math.max(8, at.top - pop.offsetHeight - 4)}px`, left: `${at.left}px` });
            }}>
            ${EVENT_TYPES().map(([v, text]) => html`<button data-add-event=${v} popovertarget="tl-events" popovertargetaction="hide" @click=${() => o.addEvent?.(v)}><span>${text}</span><small>${EVENT_HINTS()[v]}</small></button>`)}
          </div></span>
        <div class="tl-track">${events.map(event)}${refusalNote()}</div>
      </div>
      ${[...layers].reverse().map((l, i, top) => {
        // A shrink's panels: one row, at its topmost panel, named for the shrink.
        const shrink = panelOf(l);
        if (!shrink) return row(l);
        if (top.findIndex(x => panelOf(x) === shrink) !== i) return nothing;
        const e = events.find(x => x.id === shrink);
        return row(l, w('{event} panels', { event: e ? eventName(e) : w('Shrink') }));
      })}
      <div class="tl-playhead" data-playhead style="left:${LABELS + Math.round(ui.time * k * 100) / 100}px"></div>
    `, el);
  }

  /** The ruler as a slider: arrows a tenth of a second (Shift: a second), Home and End. Not an undo step. */
  function seekKey(e: KeyboardEvent): void {
    const { duration } = store.state.creative;
    const now = o.ui().time;
    const step = e.shiftKey ? 1 : 0.1;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? duration
      : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? now + step
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? now - step : undefined;
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation(); // not a nudge of the selection
    o.setUi({ time: Math.max(0, Math.min(tenth(to), duration)) });
    o.seek?.(true);
  }

  function scrub(e: PointerEvent): void {
    const x = e.clientX - el.querySelector('[data-ruler]')!.getBoundingClientRect().left;
    o.setUi({ time: Math.max(0, Math.min(tenth(x / scale()), store.state.creative.duration)) });
  }

  function onDown(e: PointerEvent): void {
    if (e.button !== 0 || gesture) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('select, input, button')) return; // the Player row's +: its own control, not a gesture
    if (o.ui().preview && !target?.closest('[data-ruler]')) return; // while the preview plays, only the playhead moves
    if (refusal) { refusal = undefined; update(); }
    const data = (name: string): string | undefined => target?.closest<HTMLElement>(`[data-${name}]`)?.dataset[name];
    const bar = data('bar');
    const event = data('event');
    gesture = {
      pointer: e.pointerId, x: e.clientX, base: store.state, shift: e.shiftKey, dragged: false, committed: false,
      on: target?.closest('[data-ruler]') ? 'ruler' : bar ? 'bar' : event ? 'event' : 'empty',
      id: bar ?? event, edge: data('edge') as Gesture['edge'],
    };
    // A captured pointer keeps reporting outside the timeline and the window. Synthetic pointers can't be captured.
    try { el.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
    if (gesture.on === 'ruler') { o.seek?.(false); scrub(e); }
  }

  function onMove(e: PointerEvent): void {
    const g = gesture;
    if (!g || e.pointerId !== g.pointer) return;
    if (g.on === 'ruler') return scrub(e);
    if (!g.dragged && Math.abs(e.clientX - g.x) < DRAG) return; // a click (with jitter) is not an edit
    g.dragged = true;
    const k = scale();
    const dt = (e.clientX - g.x) / k;
    const { time } = o.ui();
    /** The playhead's time, when `s` is within reach of it. */
    const snap = (s: number): number => (Math.abs(s - time) * k <= SNAP ? time : s);
    const { layers, events, duration } = g.base.creative;

    let next: Project | { error: string } | undefined;
    if (g.on === 'bar') {
      const t = layers.find(l => l.id === g.id)?.timing;
      if (!t || 'event' in t) return; // bound: it moves with its event
      if (g.edge === 'in') {
        next = setTiming(g.base, g.id!, { in: Math.min(snap(tenth(t.in + dt)), t.out - 0.1), out: t.out });
      } else if (g.edge === 'out') {
        next = setTiming(g.base, g.id!, { in: t.in, out: Math.max(snap(tenth(t.out + dt)), t.in + 0.1) });
      } else {
        const length = t.out - t.in;
        const v = tenth(t.in + dt);
        const start = Math.max(0, Math.min(snap(v) !== v ? time : snap(v + length) - length, duration - length));
        next = setTiming(g.base, g.id!, { in: start, out: start + length });
      }
    } else if (g.on === 'event') {
      const old = events.find(x => x.id === g.id);
      if (!old || old.type === 'extend' || old.type === 'scanned') return; // edited in the properties
      const end = tenth(old.at + old.duration);
      let at = old.at;
      let length = old.duration;
      if (g.edge === 'in') {
        at = Math.max(0, Math.min(snap(tenth(old.at + dt)), tenth(end - 0.1)));
        length = tenth(end - at); // the end stays
      } else if (g.edge === 'out') {
        length = tenth(Math.max(snap(tenth(end + dt)), tenth(at + 0.1)) - at);
        // As far as the video goes; one that starts after a shorter video's end is refused below, with the reason.
        if (at + length > duration && duration - at >= 0.1) length = tenth(duration - at);
      } else {
        at = tenth(snap(Math.max(0, tenth(old.at + dt))));
      }
      next = updateEvent(g.base, old.id, x => (x.type === 'extend' ? x : { ...x, at, duration: length }));
    }
    // A refused place (an overlap, past the end) is not applied: the event stays at the last valid one, and
    // says why on itself, until the next press.
    if (next && 'error' in next) {
      if (refusal?.message !== next.error) { refusal = { id: g.id!, message: next.error }; update(); }
      return;
    }
    if (!next) return;
    if (refusal) { refusal = undefined; update(); }
    const project = next;
    if (g.committed) store.replace(() => project); else store.commit(() => project);
    g.committed = true;
  }

  /** pointerup, pointercancel and a lost capture all end the gesture. Only a release without a drag selects. */
  function end(e: PointerEvent): void {
    const g = gesture;
    if (!g || e.pointerId !== g.pointer) return;
    gesture = null;
    try { el.releasePointerCapture(g.pointer); } catch { /* already released */ }
    if (g.on === 'ruler') o.seek?.(true); // a cancelled press too: the playhead is where it was dragged to
    if (e.type !== 'pointerup' || g.dragged || g.on === 'ruler') return;
    if (g.on === 'bar') selectLayer(g.id!, g.shift);
    else if (g.on === 'event') selectEvent(g.id!);
    else o.setUi({ selection: [], event: undefined });
  }

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, end);
  const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => update());
  resize?.observe(host);
  update();

  return {
    update,
    destroy() {
      resize?.disconnect();
      el.remove();
    },
  };
}
