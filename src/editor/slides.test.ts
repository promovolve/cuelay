import { addSlide, frameSchedule, moveSlide, removeSlide, setSlideColor, setSlidePicture, setSlideSeconds, setSlidesFrame, slideColor, slideSpans, slidesKey, startSaved, startSlides, templateOf, type SlideLayout } from './slides';
import { emptyProject, parseProject, serializeProject, SLIDE_FRAMES, type Project } from '../project/project';
import type { Layer } from '../creative/creative';

const a = 'https://x.example/a.png', b = 'https://x.example/b.png';
const layer = (id: string, timing: Layer['timing'], kind: 'text' | 'qr' = 'text'): Layer => ({
  id, name: id, box: { x: 0, y: 0, width: 10, height: 10, h: 'start', v: 'start' }, timing, enter: 'none', exit: 'none', style: {},
  content: kind === 'text' ? { kind: 'text', text: 'x', style: { family: 's', size: 10, weight: 400, color: '#fff', align: 'left', lineHeight: 1 } } : { kind: 'qr', url: 'https://q.example' },
} as Layer);
const show = (...layers: Layer[]): Project => {
  const p = emptyProject();
  return { ...p, creative: { ...p.creative, layers }, slides: { frame: { width: 1920, height: 1080 }, items: [{ src: a, seconds: 8 }, { src: b, seconds: 5 }] } };
};
const times = (p: Project) => p.creative.layers.map(l => [l.id, l.timing]);

test('spans and frame schedule', () => {
  expect(slideSpans([{ src: a, seconds: 8 }, { src: b, seconds: 5 }])).toEqual([{ in: 0, out: 8 }, { in: 8, out: 13 }]);
  expect(frameSchedule([{ src: a, seconds: 2 }, { src: b, seconds: 1 }])).toEqual([
    { slide: 0, timestamp: 0, key: true }, { slide: 0, timestamp: 1_000_000, key: false },
    { slide: 1, timestamp: 2_000_000, key: true }]);
});

test('layers follow their slide', () => {
  const p = show(layer('t', { in: 9, out: 12 }), layer('q', { in: 0, out: 8 }, 'qr'), layer('s', { in: 6, out: 10 }), layer('e', { event: 'x' }));
  const m = moveSlide(p, 1, 0);
  expect(times(m)).toEqual([['t', { in: 1, out: 4 }], ['q', { in: 5, out: 13 }], ['s', { in: 6, out: 10 }], ['e', { event: 'x' }]]);
  expect(m.slides!.items.map(i => i.src)).toEqual([b, a]);
  const r = removeSlide(p, 0);
  expect(times(r)).toEqual([['t', { in: 1, out: 4 }], ['s', { in: 6, out: 10 }], ['e', { event: 'x' }]]);
  expect(r.creative.duration).toBe(5);
});

test('seconds', () => {
  const p = show(layer('t', { in: 9, out: 12 }));
  const s = setSlideSeconds(p, 0, 10) as Project;
  expect(times(s)).toEqual([['t', { in: 11, out: 14 }]]);
  expect(s.creative.duration).toBe(15);
  expect(setSlideSeconds(p, 0, 31)).toEqual({ error: 'A slide shows for 1 to 30 seconds.' });
  expect(setSlideSeconds(p, 0, 2.5)).toEqual({ error: 'A slide shows for 1 to 30 seconds.' });
});

test('addSlide, the limit, the frame and the key', () => {
  const p = addSlide(emptyProject(), a) as Project;
  expect(p.slides!.items).toEqual([{ src: a, color: '#ffffff', seconds: 8 }]);
  expect(p.creative.duration).toBe(8);
  const full = { ...p, slides: { ...p.slides!, items: Array.from({ length: 50 }, () => ({ src: a, seconds: 1 })) } };
  expect(addSlide(full, b)).toEqual({ error: 'A slide show has at most 50 slides.' });
  expect(setSlidesFrame(p, { width: 1080, height: 1920 }).slides!.frame).toEqual({ width: 1080, height: 1920 });
  expect(slidesKey(p.slides!)).toBe(slidesKey({ ...p.slides!, rendered: 'x' }));
});

test('a slide\'s new length: a layer over the whole slide takes the new span, others keep theirs, clamped', () => {
  const p = show(layer('q', { in: 0, out: 8 }, 'qr'), layer('t', { in: 1, out: 3 }), layer('l', { in: 6, out: 8 }), layer('n', { in: 9, out: 12 }));
  const shrunk = setSlideSeconds(p, 0, 5) as Project;
  expect(times(shrunk)).toEqual([['q', { in: 0, out: 5 }], ['t', { in: 1, out: 3 }], ['l', { in: 4.9, out: 5 }], ['n', { in: 6, out: 9 }]]);
  const grown = setSlideSeconds(p, 0, 10) as Project;
  expect(times(grown)).toEqual([['q', { in: 0, out: 10 }], ['t', { in: 1, out: 3 }], ['l', { in: 6, out: 8 }], ['n', { in: 11, out: 14 }]]);
});

test('blank slides, their colour and picture', () => {
  const p = addSlide(emptyProject()) as Project;
  expect(p.slides!.items).toEqual([{ color: '#ffffff', seconds: 8 }]);
  const q = setSlidePicture(setSlideColor(p, 0, '#ff0000'), 0, a);
  expect(q.slides!.items).toEqual([{ src: a, color: '#ff0000', seconds: 8 }]);
  expect(setSlidePicture(q, 0, null).slides!.items).toEqual([{ color: '#ff0000', seconds: 8 }]);
  expect(slidesKey(q.slides!)).not.toBe(slidesKey(p.slides!));
  expect(slideColor({ seconds: 1 })).toBe('#000000');
  // a slide show saved before colours: the same key as then, so its video stays current
  const old = { frame: { width: 1920, height: 1080 }, items: [{ src: a, seconds: 8 }] };
  expect(slidesKey(old)).toBe(JSON.stringify({ frame: { width: 1920, height: 1080 }, items: [{ src: a, seconds: 8 }] }));
});

test('a slide show the editor made opens to the same text it was saved as', () => {
  let p = addSlide(addSlide(addSlide(emptyProject()) as Project, a) as Project) as Project; // blank, picture, blank
  p = setSlideSeconds(setSlideColor(setSlidePicture(p, 0, b), 1, '#123abc'), 2, 9) as Project;
  // A slide saved before slides had colours, given one now.
  p = setSlideColor({ ...p, slides: { ...p.slides!, items: [...p.slides!.items, { src: a, seconds: 4 }] } }, 3, '#000000');
  const text = serializeProject(p);
  expect(serializeProject(parseProject(text))).toBe(text);
});

describe('startSlides', () => {
  const layout: SlideLayout = { slides: [{ color: '#111111', seconds: 8 }, { color: '#222222', seconds: 8 }], layers: [layer('t-1', { in: 8, out: 16 })] };

  test('a template starts a slide show with its slides and layers', () => {
    const p = startSlides({ ...emptyProject(), name: 'Mine', clickThrough: 'https://a.example/' }, SLIDE_FRAMES[1], layout);
    expect([p.name, p.clickThrough, p.reference]).toEqual(['Mine', 'https://a.example/', null]);
    expect(p.slides).toEqual({ frame: SLIDE_FRAMES[1], items: layout.slides });
    expect(p.creative).toMatchObject({ frame: SLIDE_FRAMES[1], duration: 16, layers: layout.layers });
    expect(p.creative.layers[0]).not.toBe(layout.layers[0]); // the ad's own copy
    expect(p.slides!.items[0]).not.toBe(layout.slides[0]);
    expect(() => parseProject(serializeProject(p))).not.toThrow();
  });

  test('with no template it starts with one white slide', () => {
    const p = startSlides(emptyProject(), SLIDE_FRAMES[0]);
    expect(p.slides).toEqual({ frame: SLIDE_FRAMES[0], items: [{ color: '#ffffff', seconds: 8 }] });
    expect(p.creative).toMatchObject({ frame: SLIDE_FRAMES[0], duration: 8, layers: [] });
  });
});

describe('a slide show kept as a template', () => {
  const layer: Layer = { id: 'box-1', name: 'Box', box: { x: 0, y: 0, width: 10, height: 10, h: 'start', v: 'start' }, timing: { in: 0, out: 8 }, enter: 'none', exit: 'none', style: { fill: '#fff' }, content: { kind: 'box' } };
  const started = startSlides({ ...emptyProject(), name: 'Mine', baseUrl: 'https://b.example/', clickThrough: 'https://a.example/' }, SLIDE_FRAMES[1], { slides: [{ color: '#111111', seconds: 8 }], layers: [layer] });
  const made: Project = {
    ...started, reference: { name: 'Mine.mp4', width: 1080, height: 1920, duration: 8, url: 'https://b.example/v.mp4' }, slides: { ...started.slides!, rendered: 'key' },
    groups: [{ id: 'group-1', name: 'G', layers: ['box-1'] }], hidden: ['box-1'], assets: { 'assets/logo.png': new Uint8Array([137, 80]) },
  };
  test('drops its name, address and made video, and keeps the rest', () => {
    const t = templateOf(made);
    expect([t.name, t.baseUrl, t.reference, 'rendered' in t.slides!]).toEqual(['', '', null, false]);
    expect(t).toMatchObject({ clickThrough: 'https://a.example/', groups: made.groups, hidden: made.hidden, assets: made.assets, creative: made.creative });
  });
  test('starts a slide show that is its own copy', () => {
    const t = templateOf(made), p = startSaved({ ...emptyProject(), name: 'Next', baseUrl: 'https://c.example/' }, t);
    expect([p.name, p.baseUrl, p.clickThrough]).toEqual(['Next', 'https://c.example/', 'https://a.example/']);
    expect(p.creative).toEqual(t.creative);
    expect(p.creative.layers[0]).not.toBe(t.creative.layers[0]);
    expect(p.slides!.items[0]).not.toBe(t.slides!.items[0]);
  });
});
