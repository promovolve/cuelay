// Slide shows: a list of slides (each a colour with an optional picture) kept in the project. Text and QR layers sit on their slide's seconds,
// so changing the slides carries them along. Never touches `reference` (the render sets it).
import type { Layer } from '../creative/creative';
import { MAX_SLIDES, type Project, type Slide, type Slides } from '../project/project';
import { deleteLayers, refit } from './actions';
import { w } from './words';

const DEFAULT_SECONDS = 8;
/** A new slide's colour; a slide saved without one is black, as the video drew behind its picture. */
export const NEW_SLIDE_COLOR = '#ffffff';
export const slideColor = (s: Slide): string => s.color ?? '#000000';

/** Stable text of what a render depends on; `slides.rendered` equals it while the video is current. */
export const slidesKey = (s: Slides): string => JSON.stringify({ frame: { width: s.frame.width, height: s.frame.height }, items: s.items.map(i => ({ src: i.src, color: i.color, seconds: i.seconds })) });

export function slideSpans(items: Slide[]): { in: number; out: number }[] {
  let t = 0;
  return items.map(i => ({ in: t, out: (t += i.seconds) }));
}

/** The slide at `time` (the last one after the end); -1 when there are none. */
export function slideAt(items: Slide[], time: number): number {
  const i = slideSpans(items).findIndex(s => time < s.out);
  return i < 0 ? items.length - 1 : i;
}

/** One frame per second; the first of each slide is a keyframe. Timestamps in microseconds. */
export function frameSchedule(items: Slide[]): { slide: number; timestamp: number; key: boolean }[] {
  const out: { slide: number; timestamp: number; key: boolean }[] = [];
  let t = 0;
  items.forEach((it, slide) => { for (let k = 0; k < it.seconds; k++) out.push({ slide, timestamp: (t + k) * 1_000_000, key: k === 0 }); t += it.seconds; });
  return out;
}

const slidesOf = (p: Project): Slides => p.slides ?? { frame: { width: 1920, height: 1080 }, items: [] };

/**
 * The project with `items` in place of its slides. `to[i]` is where old slide i went (null = removed):
 * its layers go with it. One over the whole slide takes its new span; others move by the change in the
 * slide's start, kept within it (at least 0.1 s). A layer across slides stays.
 */
function relayout(p: Project, items: Slide[], to: (number | null)[]): Project {
  const before = slideSpans(slidesOf(p).items), after = slideSpans(items);
  const owner = (l: Layer): number => 'event' in l.timing ? -1 : before.findIndex(s => (l.timing as { in: number }).in >= s.in && (l.timing as { out: number }).out <= s.out);
  const gone = p.creative.layers.filter(l => to[owner(l)] === null).map(l => l.id);
  const layers = p.creative.layers.map(l => {
    const o = owner(l), n = to[o];
    if (n == null || !('in' in l.timing)) return l;
    const was = before[o], span = after[n];
    if (l.timing.in === was.in && l.timing.out === was.out) return { ...l, timing: { ...span } }; // the whole slide stays the whole slide
    const d = span.in - was.in, out = Math.min(l.timing.out + d, span.out);
    return { ...l, timing: { in: Math.min(Math.max(l.timing.in + d, span.in), out - 0.1), out } };
  });
  const q = gone.length ? deleteLayers(p, gone) : p;
  const kept = new Map(layers.map(l => [l.id, l]));
  return {
    ...q, slides: { ...slidesOf(p), items },
    creative: { ...q.creative, duration: items.reduce((t, i) => t + i.seconds, 0), layers: q.creative.layers.map(l => kept.get(l.id)!) },
  };
}
/** A template's look in one shape: its slides, and the layers over them. */
export type SlideLayout = { slides: Slide[]; layers: Layer[] };
/** What a slide show can start from, laid out apart for each shape. `name` and `group` (the
 *  picker's buttons, in the order they first appear) are already in the host's language. */
export type SlideTemplate = { id: string; name: string; group?: string; landscape: SlideLayout; portrait: SlideLayout };

/** A slide show started in `frame`, for an ad with no layers: the layout's slides and layers (the ad's own copy), or one blank slide. */
export function startSlides(p: Project, frame: { width: number; height: number }, layout?: SlideLayout): Project {
  const { slides: items, layers } = layout ? structuredClone(layout) : { slides: [{ color: NEW_SLIDE_COLOR, seconds: DEFAULT_SECONDS }], layers: refit(p.creative, frame) };
  return {
    ...p, slides: { frame: { width: frame.width, height: frame.height }, items },
    creative: { ...p.creative, frame: { width: frame.width, height: frame.height }, duration: items.reduce((t, i) => t + i.seconds, 0), layers },
  };
}
/** What is kept of a slide show as a template: all of it but its name, its address and the made video. */
export const templateOf = (p: Project): Project => ({ ...p, name: '', baseUrl: '', reference: null, slides: { frame: p.slides!.frame, items: p.slides!.items } });
/** `p` started from a kept one: its own copy, under `p`'s name and address. */
export const startSaved = (p: Project, kept: Project): Project => ({ ...structuredClone(kept), name: p.name, baseUrl: p.baseUrl, reference: null });
const same = (n: number) => Array.from({ length: n }, (_, i) => i);

/** A blank page at the end, or one with `src` as its picture. */
export function addSlide(p: Project, src?: string): Project | { error: string } {
  const items = slidesOf(p).items;
  if (items.length >= MAX_SLIDES) return { error: w('A slide show has at most {n} slides.', { n: MAX_SLIDES }) };
  return relayout(p, [...items, { ...(src === undefined ? {} : { src }), color: NEW_SLIDE_COLOR, seconds: DEFAULT_SECONDS }], same(items.length));
}

/** Slide `i` changed in place: its seconds and layers stay, the video becomes stale by its key. */
const setItem = (p: Project, i: number, f: (s: Slide) => Slide): Project => {
  const s = slidesOf(p);
  return s.items[i] ? { ...p, slides: { ...s, items: s.items.map((it, k) => (k === i ? f(it) : it)) } } : p;
};
export const setSlideColor = (p: Project, i: number, color: string): Project => setItem(p, i, ({ seconds, ...s }) => ({ ...s, color, seconds })); // seconds last, as the file has it
/** `null` takes the picture away. */
export const setSlidePicture = (p: Project, i: number, src: string | null): Project =>
  setItem(p, i, ({ src: _, ...s }) => (src === null ? s : { src, ...s }));

export function removeSlide(p: Project, i: number): Project {
  const items = slidesOf(p).items;
  return relayout(p, items.filter((_, k) => k !== i), same(items.length).map(k => (k === i ? null : k < i ? k : k - 1)));
}

export function moveSlide(p: Project, from: number, to: number): Project {
  const items = [...slidesOf(p).items];
  if (!items[from] || to < 0 || to >= items.length) return p;
  const order = same(items.length);
  order.splice(to, 0, ...order.splice(from, 1)); // order[new] = old
  return relayout(p, order.map(o => items[o]), order.map((_, old) => order.indexOf(old)));
}

export function setSlideSeconds(p: Project, i: number, seconds: number): Project | { error: string } {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 30) return { error: w('A slide shows for 1 to 30 seconds.') };
  const items = slidesOf(p).items;
  if (!items[i]) return p;
  return relayout(p, items.map((it, k) => (k === i ? { ...it, seconds } : it)), same(items.length));
}

export const setSlidesFrame = (p: Project, frame: { width: number; height: number }): Project =>
  ({ ...p, slides: { ...slidesOf(p), frame: { width: frame.width, height: frame.height } } });
