// @vitest-environment happy-dom
import { Stage, STAGE_CSS } from './stage';
import { boxCss } from './layout';
import { renderQr } from '../qr/draw';
import { fixture } from '../creative/fixture';
import { PRESETS, type Creative, type Layer } from '../creative/creative';

const EVIL = '<img src=x onerror=alert(1)>';
const textStyle = { family: 'sans-serif', size: 16, weight: 400, color: '#000', align: 'left' as const, lineHeight: 1.2 };

function cardLayer(over: Partial<Extract<Layer['content'], { kind: 'card' }>> = {}): Layer {
  return {
    ...fixture().layers[0],
    id: 'c1',
    timing: { in: 0, out: 10 },
    content: { kind: 'card', question: 'Q?', choices: ['A', 'B'], text: textStyle, choice: { fill: '#eee', color: '#000', radius: 4 }, ...over },
  };
}

let root: HTMLElement;
beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  root = document.body.appendChild(document.createElement('div'));
});

const el = (id: string) => root.querySelector<HTMLElement>(`[data-layer="${id}"]`)!;
const never = () => 'before' as const;

test('renders layers in order with constraint css', () => {
  const c = fixture();
  c.layers.push({ ...c.layers[0], id: 't2', box: { ...c.layers[0].box, x: 100, h: 'end' } });
  new Stage(c, root);
  expect([...root.querySelectorAll<HTMLElement>('[data-layer]')].map(e => e.dataset.layer)).toEqual(['t1', 't2']);
  expect(el('t1').style.left).toBe(boxCss(c.layers[0].box, c.frame).left);
  expect(el('t2').style.right).toBe(boxCss(c.layers[1].box, c.frame).right);
});

test('a design pixel is the frame fitted into the player (a 640×360 QR at x 402 stays on a 361px iPhone player)', () => {
  const c = fixture();
  new Stage(c, root);
  const stage = root.querySelector<HTMLElement>('.cuelay-stage')!;
  expect(stage.style.getPropertyValue('--u')).toBe(`min(calc(100cqw / ${c.frame.width}), calc(100cqh / ${c.frame.height}))`);
  expect(el('t1').style.width).toBe(`calc(${c.layers[0].box.width} * var(--u, 1px))`);
});

test('in a shadow root the rules go in it too, and the font faces stay in the document', () => {
  const shadow = root.attachShadow({ mode: 'open' });
  const host = shadow.appendChild(document.createElement('div'));
  const s = new Stage(fixture(), host);
  expect(shadow.querySelector('style')?.textContent).toContain('.cuelay-stage{');
  expect(document.head.querySelector('style')?.textContent).toContain('.cuelay-stage{');
  s.destroy();
  expect(shadow.querySelector('style')).toBeNull();
});

test('text is never HTML', () => {
  const c = fixture();
  const t = c.layers[0];
  if (t.content.kind === 'text') t.content.text = EVIL;
  c.layers.push(cardLayer({ question: EVIL, choices: [EVIL, 'B'], skip: EVIL }));
  new Stage(c, root);
  expect(root.querySelector('img')).toBeNull();
  expect(el('t1').textContent).toBe(EVIL);
  expect(el('c1').querySelector('p')!.textContent).toBe(EVIL);
  expect(el('c1').querySelector('button')!.textContent).toBe(EVIL);
});

test('a text keeps its line breaks', () => {
  const c = fixture();
  const t = c.layers[0];
  if (t.content.kind === 'text') t.content.text = 'Lunch\n11:00–14:00';
  new Stage(c, root);
  const inner = el('t1').querySelector<HTMLElement>('.cuelay-inner')!;
  expect(inner.textContent).toBe('Lunch\n11:00–14:00');
  expect(getComputedStyle(inner).whiteSpace).toBe('pre-wrap');
});

test('update sets phases', () => {
  const c = fixture({ events: [{ id: 'p', type: 'pause', at: 1, duration: 2, fallback: 'skip' }] });
  c.layers.push({ ...c.layers[0], id: 'b1', timing: { event: 'p' } });
  const s = new Stage(c, root);
  const phases = (t: number, e: 'before' | 'on' | 'after') => {
    s.update(t, () => e);
    return [el('t1').dataset.phase, el('b1').dataset.phase];
  };
  expect(phases(0, 'on')).toEqual(['before', 'on']);
  expect(phases(1, 'after')).toEqual(['on', 'after']);
  expect(phases(2, 'before')).toEqual(['after', 'before']);
});

test('a layer shown again enters from its enter pose, not its exit pose', () => {
  const s = new Stage(fixture({ layers: [{ ...fixture().layers[0], timing: { event: 'x' } }] }), root);
  s.update(0, () => 'on');
  s.update(0, () => 'after');
  const seen = new MutationObserver(() => {});
  seen.observe(el('t1'), { attributeFilter: ['data-phase'], attributeOldValue: true });
  s.update(0, () => 'on');
  expect(seen.takeRecords().map(m => m.oldValue)).toEqual(['after', 'before']);
  expect(el('t1').dataset.phase).toBe('on');
});

test('dismiss keeps a layer after', () => {
  const s = new Stage(fixture(), root);
  s.dismiss('t1');
  s.update(1.5, never);
  expect(el('t1').dataset.phase).toBe('after');
});

test('click only when on and clickable', () => {
  const c = fixture();
  c.layers[0].click = { url: 'https://example.com/' };
  c.layers.push({ ...c.layers[0], id: 't2', click: undefined });
  const clicked: string[] = [];
  const s = new Stage(c, root, { click: l => clicked.push(l.id) });
  el('t1').click();
  s.update(1.5, never);
  el('t1').click();
  el('t2').click();
  expect(clicked).toEqual(['t1']);
});

test('clickable layers work from the keyboard', () => {
  const c = fixture();
  c.layers[0].click = { url: 'https://example.com/' };
  const clicked: string[] = [];
  const s = new Stage(c, root, { click: l => clicked.push(l.id) });
  s.update(1.5, never);
  expect(el('t1').tabIndex).toBe(0);
  el('t1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(clicked).toEqual(['t1']);
});

test('card answers', () => {
  const c = fixture();
  c.layers = [cardLayer({ skip: 'Skip' }), { ...cardLayer(), id: 'c2' }];
  const answers: [string, number | 'skip'][] = [];
  const s = new Stage(c, root, { answer: (l, choice) => answers.push([l.id, choice]) });
  s.update(1, never);
  const buttons = el('c1').querySelectorAll('button');
  expect([...buttons].map(b => b.textContent)).toEqual(['A', 'B', 'Skip']);
  // Skip is not an answer, and does not look like one: no choice fill, the card's own text colour.
  expect([buttons[2].className, buttons[2].style.background, buttons[0].className]).toEqual(['cuelay-skip', '', '']);
  expect(buttons[0].style.background).not.toBe('');
  buttons[1].click();
  buttons[2].click();
  expect(answers).toEqual([['c1', 1], ['c1', 'skip']]);
  expect(el('c2').querySelectorAll('button')).toHaveLength(2);
});

test('a card with a thank-you swaps to it; once thanked, its buttons answer nothing', () => {
  const c = fixture();
  c.layers = [cardLayer({ thanks: 'Thank you!' }), { ...cardLayer(), id: 'c2' }];
  const answers: string[] = [];
  const s = new Stage(c, root, { answer: l => answers.push(l.id) });
  s.update(1, never);
  const card = el('c1').querySelector<HTMLElement>('.cuelay-card')!;
  expect(card.querySelector('.cuelay-thanks')!.textContent).toBe('Thank you!');
  expect(card.hasAttribute('data-thanks')).toBe(false);
  expect(el('c2').querySelector('.cuelay-thanks')).toBeNull();
  s.thank('c1');
  expect(card.hasAttribute('data-thanks')).toBe(true);
  card.querySelector('button')!.click();
  expect(answers).toEqual([]);
  expect(STAGE_CSS).toMatch(/\[data-thanks\]/);
});

test('stylesheet covers every preset', () => {
  for (const p of PRESETS) expect(STAGE_CSS).toContain(p);
});

test('fonts become @font-face', () => {
  const c: Creative = fixture({ fonts: [{ family: 'Brand Sans', src: 'assets/brand.woff2' }] });
  new Stage(c, root);
  const css = [...document.head.querySelectorAll('style')].map(s => s.textContent).join('');
  expect(css).toContain('@font-face');
  expect(css).toContain('"Brand Sans"');
  expect(css).toContain('"assets/brand.woff2"');
});

test("a font's weight range reaches @font-face", () => {
  new Stage(fixture({ fonts: [{ family: 'Inter', src: 'assets/font-inter-0a1b2c3d.ttf', weights: [100, 900] }, { family: 'Plain', src: 'p.woff2' }] }), root);
  const css = [...document.head.querySelectorAll('style')].map(s => s.textContent).join('');
  expect(css).toContain('@font-face{font-family:"Inter";src:url("assets/font-inter-0a1b2c3d.ttf");font-weight:100 900}');
  expect(css).toContain('@font-face{font-family:"Plain";src:url("p.woff2")}');
});

test('images get alt text and object-fit', () => {
  const c = fixture();
  c.layers[0].content = { kind: 'image', src: 'assets/logo.png', fit: 'contain' };
  new Stage(c, root);
  const img = el('t1').querySelector('img')!;
  expect(img.getAttribute('src')).toBe('assets/logo.png');
  expect(img.alt).toBe('Title');
  expect(img.style.objectFit).toBe('contain');
});

test('a contained image is rounded on the picture, not on the empty space beside it', () => {
  const c = fixture();
  c.layers[0].content = { kind: 'image', src: 'assets/round-1.png', fit: 'contain' };
  c.layers[0].style = { radius: 12 };
  new Stage(c, root);
  const img = el('t1').querySelector('img')!;
  const inner = img.parentElement!;
  // Not known yet: the picture fills the frame (contained), no centring that would stretch it.
  expect(inner.style.getPropertyValue('--r')).toBe('');
  Object.defineProperties(img, { naturalWidth: { value: 400 }, naturalHeight: { value: 200 } });
  img.dispatchEvent(new Event('load'));
  // Sized to the picture's own shape (2:1) inside the frame, with the frame's corners.
  expect(inner.style.getPropertyValue('--r')).toBe('2');
  expect(img.style.width).toBe(''); // the stylesheet sizes it, not an inline 100%
  expect(STAGE_CSS).toContain('.cuelay-inner>img{width:100%;height:100%;display:block}');
  expect(STAGE_CSS).toContain('.cuelay-inner[style*="--r"]{container-type:size;display:grid;place-items:center}');
  expect(STAGE_CSS).toContain('.cuelay-inner[style*="--r"]>img{width:min(100cqw,calc(100cqh * var(--r)));height:min(100cqh,calc(100cqw / var(--r)));border-radius:inherit}');
});

test('drawn again (as on every move of a drag), a picture whose shape is known is right at once', () => {
  const c = fixture();
  c.layers[0].content = { kind: 'image', src: 'assets/round-2.png', fit: 'contain' };
  new Stage(c, root);
  const img = el('t1').querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 300 }, naturalHeight: { value: 600 } });
  img.dispatchEvent(new Event('load'));
  root.innerHTML = '';
  new Stage(c, root);
  expect(el('t1').querySelector<HTMLElement>('.cuelay-inner')!.style.getPropertyValue('--r')).toBe('0.5'); // no load needed
});

test('a turned layer is drawn turned about its centre', () => {
  new Stage(fixture({ layers: [{ ...fixture().layers[0], rotate: 30 }] }), root);
  expect(el('t1').style.rotate).toBe('30deg');
});

test('entrances and exits use translate and scale, so they compose with a turn', () => {
  expect(STAGE_CSS).not.toMatch(/\.cuelay-layer\[[^{]*\{[^}]*transform/); // no layer rule moves it by transform
  expect(STAGE_CSS).toContain('translate:var(--cuelay-fx) var(--cuelay-fy)');
  expect(STAGE_CSS).toContain('scale:.8');
  expect(STAGE_CSS).toMatch(/\.cuelay-layer\{[^}]*transition:opacity var\(--cuelay-t,\.3s\),translate var\(--cuelay-t,\.3s\),scale var\(--cuelay-t,\.3s\)/);
});

test('destroy removes everything', () => {
  const s = new Stage(fixture({ fonts: [{ family: 'X', src: 'x.woff2' }] }), root);
  s.destroy();
  expect(root.innerHTML).toBe('');
  expect(document.head.querySelectorAll('style')).toHaveLength(0);
});

function marqueeLayer(text = 'Sale now on'): Layer {
  return { ...fixture().layers[0], id: 'm1', timing: { in: 10, out: 20 }, enter: 'none', exit: 'none', content: { kind: 'marquee', text, style: textStyle } };
}

test("marquee crosses once, right to left, on the video's clock", () => {
  const s = new Stage(fixture({ layers: [marqueeLayer()] }), root);
  const span = el('m1').querySelector<HTMLElement>('.cuelay-marquee > span')!;
  const at = (t: number) => { s.update(t, never); return [span.style.left, span.style.transform]; };
  expect(at(5)).toEqual(['100%', 'translateX(0%)']);
  expect(at(10)).toEqual(['100%', 'translateX(0%)']);
  expect(at(15)).toEqual(['50%', 'translateX(-50%)']);
  expect(at(20)).toEqual(['0%', 'translateX(-100%)']);
  expect(at(25)).toEqual(['0%', 'translateX(-100%)']);
  expect(at(15)).toEqual(['50%', 'translateX(-50%)']);
  expect(span.textContent).toBe('Sale now on');
  expect(el('m1').querySelector<HTMLElement>('.cuelay-inner')!.style.fontSize).toBe('calc(16 * var(--u, 1px))');
  expect(STAGE_CSS).toContain('.cuelay-marquee>span{position:absolute');
});

test('marquee text is never HTML', () => {
  new Stage(fixture({ layers: [marqueeLayer(EVIL)] }), root);
  expect(root.querySelector('img')).toBeNull();
  expect(el('m1').querySelector('span')!.textContent).toBe(EVIL);
});

describe('QR layers', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  beforeEach(() => { g.cuelayQr = renderQr; });
  afterEach(() => { delete g.cuelayQr; });
  const qr = (id: string, over: Partial<Layer> = {}): Layer => ({
    ...fixture().layers[0], id, timing: { in: 0, out: 10 },
    content: { kind: 'qr', color: '#000000', background: '#ffffff' }, ...over,
  });
  const svgs = (id: string) => el(id).querySelectorAll('.cuelay-inner svg');
  const CT = { clickThrough: 'https://brand.example/?c=tokyo' };

  test("draws the tag's QR URL, with no click-through", () => {
    new Stage(fixture({ layers: [qr('q')] }), root, {}, { qr: 'https://shop.example/scan' });
    expect(svgs('q').length).toBe(1);
  });

  test('draws the click-through, and a press is a click', () => {
    const clicked: string[] = [];
    const s = new Stage(fixture({ layers: [qr('q')] }), root, { click: l => clicked.push(l.id) }, CT);
    expect(svgs('q').length).toBe(1);
    expect(el('q').hasAttribute('data-click')).toBe(true);
    el('q').click();
    expect(clicked).toEqual([]); // not on yet
    s.update(1, never);
    el('q').click();
    expect(clicked).toEqual(['q']);
  });

  test('says why nothing is drawn, once', () => {
    const lines: string[] = [];
    new Stage(fixture({ layers: [qr('q')] }), root, { log: l => lines.push(l) });
    expect(svgs('q').length).toBe(0);
    expect(lines).toEqual(['qr q not drawn: no-url']);
    delete g.cuelayQr;
    new Stage(fixture({ layers: [qr('q')] }), root, { log: l => lines.push(l) }, CT);
    expect(lines[1]).toBe('qr q not drawn: no-encoder');
  });

  test('keeps its shape and fills its box', () => {
    const c = fixture({ layers: [qr('q', { box: { x: 0, y: 0, width: 400, height: 100, h: 'scale', v: 'scale' } })] });
    new Stage(c, root, {}, CT);
    const svg = svgs('q')[0];
    expect(svg.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['100%', '100%']);
  });

  test('the code is an image named after the layer', () => {
    new Stage(fixture({ layers: [qr('q', { name: 'Offer code' })] }), root, {}, CT);
    const svg = svgs('q')[0];
    expect([svg.getAttribute('role'), svg.getAttribute('aria-label')]).toEqual(['img', 'Offer code']);
  });

  test('each layer encodes its own URL', () => {
    new Stage(fixture({ layers: [qr('a', { click: { url: 'https://other.example/' } }), qr('b')] }), root, {}, CT);
    expect(svgs('a')[0].querySelector('path')!.getAttribute('d')).not.toBe(svgs('b')[0].querySelector('path')!.getAttribute('d'));
  });

  test('in a band, it is drawn inside the band', () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' }] });
    c.frame = { width: 1000, height: 500 };
    c.layers = [qr('q', { inBand: 'v', timing: { event: 'shrink-1' } }), { ...fixture().layers[0], id: 'v', band: 'vertical', timing: { event: 'shrink-1' } }];
    new Stage(c, root, {}, CT);
    expect(el('q').parentElement).toBe(el('v').querySelector('.cuelay-inner'));
    expect(svgs('q').length).toBe(1);
  });
});

describe('bands', () => {
  const band = (id: string, piece: 'vertical' | 'horizontal' | 'corner'): Layer => ({
    ...fixture().layers[0], id, band: piece, timing: { event: 'shrink-1' }, style: { fill: '#123456' },
  });
  const make = () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' }] });
    c.frame = { width: 1000, height: 500 };
    c.layers = [band('v', 'vertical'), band('h', 'horizontal'), band('c', 'corner')];
    return new Stage(c, root);
  };
  const box = (id: string) => ({ left: el(id).style.left, top: el(id).style.top, width: el(id).style.width, height: el(id).style.height });
  const inner = (id: string) => el(id).querySelector<HTMLElement>('.cuelay-inner')!;

  const kid = (box: Partial<Layer['box']> = {}): Layer => ({
    ...fixture().layers[0], id: 'k', inBand: 'v', timing: { event: 'shrink-1' }, enter: 'fade',
    box: { x: 700, y: 60, width: 200, height: 90, h: 'scale', v: 'scale', ...box },
  });
  const withKid = () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' }] });
    c.frame = { width: 1000, height: 500 };
    c.layers = [kid(), band('v', 'vertical')]; // listed before its band: still drawn inside it
    return new Stage(c, root);
  };
  test('a layer in a band is drawn inside it, placed in % of the band at its final size', () => {
    withKid();
    expect(el('k').parentElement).toBe(inner('v'));
    expect([el('k').style.left, el('k').style.top, el('k').style.width, el('k').style.height]).toEqual(['25%', '20%', '50%', '30%']);
  });
  test('a layer in a band has its band\'s phase, and never shows when the player refuses', () => {
    const s = withKid();
    s.update(2, () => 'on'); // refused: the event is on (showAnyway) but the video was never shrunk
    expect(el('k').dataset.phase).toBe('after');
    s.video('shrink-1', 0.8);
    s.update(2, () => 'on');
    expect(el('k').dataset.phase).toBe('on');
    s.video('shrink-1', 1);
    s.update(9, () => 'after');
    expect(el('k').dataset.phase).toBe('after');
  });
  test('a click inside a clickable band is its inner layer\'s alone, not also the band\'s', () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' }] });
    c.frame = { width: 1000, height: 500 };
    const card = cardLayer();
    c.layers = [
      { ...band('v', 'vertical'), click: { url: 'https://example.com/band' } },
      { ...kid(), click: { url: 'https://example.com/kid' } },
      { ...kid(), content: card.content, id: 'q', box: { ...kid().box, y: 200 } },
    ];
    const clicked: string[] = [], answers: string[] = [];
    const s = new Stage(c, root, { click: l => clicked.push(l.id), answer: l => answers.push(l.id) });
    s.video('shrink-1', 0.8);
    s.update(2, () => 'on');
    el('k').click();
    expect(clicked).toEqual(['k']);
    el('q').querySelector('button')!.click();
    expect(answers).toEqual(['q']);
    expect(clicked).toEqual(['k']);
    inner('v').click(); // the band itself still clicks through
    expect(clicked).toEqual(['k', 'v']);
    // Enter (a TV remote's OK) on the inner layer or a card button: the band's own Enter handler stays out.
    const enter = (t: Element) => t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    enter(el('k'));
    expect(clicked).toEqual(['k', 'v', 'k']);
    enter(el('q').querySelector('button')!);
    expect(clicked).toEqual(['k', 'v', 'k']);
    enter(el('v'));
    expect(clicked).toEqual(['k', 'v', 'k', 'v']);
  });
  test('a layer whose band is not in the creative is not drawn', () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' }] });
    c.layers = [kid()];
    const s = new Stage(c, root);
    s.update(2, () => 'on');
    s.dismiss('k');
    s.thank('k');
    expect(root.querySelector('[data-layer=k]')).toBeNull();
  });

  test('where two bands meet, one reaches 1px under the other (no hairline seam), never over the video', () => {
    const s = make(); // top-left video, layout corner
    s.video('shrink-1', 0.8);
    expect(box('v')).toEqual({ left: '80%', top: '0%', width: '20%', height: 'calc(80% + 1px)' });
    expect(box('h')).toEqual({ left: '0%', top: '80%', width: 'calc(80% + 1px)', height: '20%' });
    expect(box('c')).toEqual({ left: '80%', top: '80%', width: '20%', height: '20%' });
  });
  test('mirrored for a bottom-right video', () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'bottom-right', layout: 'corner', fallback: 'skip' }] });
    c.layers = [band('v', 'vertical'), band('h', 'horizontal')];
    new Stage(c, root).video('shrink-1', 0.8);
    expect(box('v')).toEqual({ left: '0%', top: 'calc(20% - 1px)', width: '20%', height: 'calc(80% + 1px)' });
    expect(box('h')).toEqual({ left: 'calc(20% - 1px)', top: '0%', width: 'calc(80% + 1px)', height: '20%' });
  });
  test('a band that spans the frame has no neighbour to reach under', () => {
    const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', fallback: 'skip' }] }); // vertical layout
    c.layers = [band('v', 'vertical'), band('h', 'horizontal')];
    new Stage(c, root).video('shrink-1', 0.8);
    expect(box('v')).toEqual({ left: '80%', top: '0%', width: '20%', height: '100%' });
    expect(box('h')).toEqual({ left: '0%', top: '80%', width: 'calc(80% + 1px)', height: '20%' });
  });

  test('a band is empty and before until its shrink is granted', () => {
    const s = make();
    s.update(5, () => 'before');
    expect(el('v').dataset.phase).toBe('before');
    expect(el('v').style.width).toBe('0%');
  });
  test('video() places the bands at the granted scale, in percentages', () => {
    const s = make();
    s.video('shrink-1', 0.8);
    expect(box('v')).toEqual({ left: '80%', top: '0%', width: '20%', height: 'calc(80% + 1px)' }); // +1px: see the seam test
    s.update(2, () => 'on');
    expect(el('v').dataset.phase).toBe('on');
  });
  // The cqw/cqh sizes are asserted in stage-bands.test.ts: happy-dom drops container units.
  test('a band is pinned to the far edge', () => {
    make();
    expect(inner('v').style.right).toBe('0px');
    expect(inner('v').style.top).toBe('0px');
    expect(inner('h').style.left).toBe('0px');
    expect(inner('h').style.bottom).toBe('0px');
    expect(inner('c').style.right).toBe('0px');
    expect(inner('c').style.bottom).toBe('0px');
  });
  test("a band's fill is on the band, not its content", () => {
    make();
    expect(el('v').style.background).toContain('#123456');
    expect(inner('v').style.background).toBe('');
  });
  test('back to whole: the bands go after', () => {
    const s = make();
    s.video('shrink-1', 0.8);
    s.video('shrink-1', 1);
    s.update(9, () => 'after');
    expect(el('v').dataset.phase).toBe('after');
  });
  test('a refused shrink shows no bands even with showAnyway', () => {
    const s = make();
    s.update(6, () => 'on');
    expect(el('v').dataset.phase).toBe('after');
  });
  test('the stage is a size container', () => {
    make();
    expect(STAGE_CSS).toContain('container-type:size');
  });
});

test('a layer that lasts to the video’s end starts its exit 0.3 s early, so the exit is seen', () => {
  const c = fixture();
  c.layers[0] = { ...c.layers[0], timing: { in: 0, out: c.duration } };
  c.layers.push({ ...c.layers[0], id: 'n', exit: 'none' }, { ...c.layers[0], id: 'mid', timing: { in: 0, out: 10 } });
  const s = new Stage(c, root);
  const at = (t: number) => { s.update(t, never); return ['t1', 'n', 'mid'].map(id => el(id).dataset.phase); };
  expect(at(9.8)).toEqual(['on', 'on', 'on']); // one ending before the video does exits at its End
  expect(at(c.duration - 0.5)).toEqual(['on', 'on', 'after']);
  expect(at(c.duration - 0.2)).toEqual(['after', 'on', 'after']); // with no exit it stays to the end
});

test('a layer’s transition sets how long it enters and exits, and how early one lasting to the end leaves', () => {
  const c = fixture();
  c.layers[0] = { ...c.layers[0], timing: { in: 0, out: c.duration }, transition: 1.2 };
  const s = new Stage(c, root);
  expect(el('t1').style.getPropertyValue('--cuelay-t')).toBe('1.2s');
  s.update(c.duration - 1.3, never);
  expect(el('t1').dataset.phase).toBe('on');
  s.update(c.duration - 1.1, never);
  expect(el('t1').dataset.phase).toBe('after');
  expect(STAGE_CSS).toContain('var(--cuelay-t,.3s)');
});

test('a slide comes from the layer’s from point and leaves toward its to point, fading only where it can be seen', () => {
  const c = fixture();
  c.layers.push({ ...c.layers[0], id: 't2', from: { x: -200, y: 0 }, to: { x: 30, y: -10 } });
  new Stage(c, root);
  const v = (id: string, k: string) => el(id).style.getPropertyValue(`--cuelay-${k}`);
  const px = (n: number) => `calc(${n} * var(--u, 1px))`;
  expect(['fx', 'fy', 'fa', 'tx', 'ty', 'ta'].map(k => v('t1', k))).toEqual([px(0), px(20), '0', px(0), px(-20), '0']); // absent: up, from 20 below
  expect(['fx', 'fa', 'tx', 'ta'].map(k => v('t2', k))).toEqual([px(-200), '1', px(30), '0']); // from off the frame: hidden already, no fade
  expect(PRESETS).toContain('slide');
  expect(STAGE_CSS).toContain('[data-phase=before][data-enter=slide]{opacity:var(--cuelay-fa);translate:var(--cuelay-fx) var(--cuelay-fy)}');
  expect(STAGE_CSS).toContain('[data-phase=after][data-exit=slide]{opacity:var(--cuelay-ta);translate:var(--cuelay-tx) var(--cuelay-ty)}');
});

test('Promovolve’s rise and stamp, and pop’s springy entrance', () => {
  expect(PRESETS).toEqual(expect.arrayContaining(['rise', 'stamp']));
  expect(STAGE_CSS).toContain('[data-phase=before][data-enter=rise]{opacity:var(--cuelay-fa);translate:var(--cuelay-fx) var(--cuelay-fy);scale:.96}');
  expect(STAGE_CSS).toContain('[data-phase=after][data-exit=rise]{opacity:var(--cuelay-ta);translate:var(--cuelay-tx) var(--cuelay-ty);scale:.96}'); // floats away
  expect(STAGE_CSS).toContain('[data-phase=before][data-enter=stamp]{opacity:0;scale:1.18}');
  expect(STAGE_CSS).toContain('[data-phase=on][data-enter=pop]{transition-timing-function:cubic-bezier(.34,1.56,.64,1)}');
  expect(STAGE_CSS).toContain('[data-phase=on][data-enter=stamp]{transition-timing-function:cubic-bezier(.5,0,.2,1)}');
});

describe('a card', () => {
  const base = fixture().layers[0];
  const b: Layer = { ...base, id: 'b', box: { x: 100, y: 50, width: 200, height: 100, h: 'start', v: 'start' }, timing: { in: 1, out: 5 }, content: { kind: 'box' }, style: { radius: 8 } };
  const t: Layer = { ...base, id: 't', inBox: 'b', box: { x: 120, y: 60, width: 50, height: 20, h: 'start', v: 'start' }, timing: { in: 7, out: 8 } }; // its own timing: ignored
  const q: Layer = { ...t, id: 'q', content: { kind: 'qr', color: '#000000', background: '#ffffff' }, click: { url: 'https://q.example/' } };

  test("a box's opacity is its fill's only: what is in it stays solid", () => {
    new Stage(fixture({ layers: [{ ...b, style: { fill: 'linear-gradient(#000, #333)', opacity: 0.5, radius: 8 } }, t] }), root);
    const inner = el('b').querySelector<HTMLElement>('.cuelay-inner')!;
    expect([inner.style.opacity, inner.style.background]).toEqual(['', '']);
    expect(el('b').style.getPropertyValue('--cuelay-fill')).toBe('linear-gradient(#000, #333)');
    expect(el('b').style.getPropertyValue('--cuelay-fo')).toBe('0.5');
    expect(STAGE_CSS).toContain('.cuelay-layer[data-fill]{isolation:isolate}');
    expect(STAGE_CSS).toContain(".cuelay-layer[data-fill]::before{content:'';position:absolute;inset:0;z-index:-1;background:var(--cuelay-fill);opacity:var(--cuelay-fo,1);border-radius:inherit}");
  });

  test('a pill: the round ends whatever the size', () => {
    new Stage(fixture({ layers: [{ ...b, style: { radius: 'pill' } }] }), root);
    expect(el('b').querySelector<HTMLElement>('.cuelay-inner')!.style.borderRadius).toBe('9999px');
  });

  test('an empty box still fades whole', () => {
    new Stage(fixture({ layers: [{ ...b, style: { fill: '#000', opacity: 0.5 } }] }), root);
    expect(el('b').querySelector<HTMLElement>('.cuelay-inner')!.style.opacity).toBe('0.5');
    expect(el('b').hasAttribute('data-fill')).toBe(false);
  });

  test("contents are drawn inside the box's .cuelay-inner", () => {
    new Stage(fixture({ layers: [b, t] }), root);
    expect(el('t').parentElement).toBe(el('b').querySelector('.cuelay-inner'));
  });

  test("positioned from the box's corner", () => {
    new Stage(fixture({ layers: [b, t] }), root);
    expect(el('t').style.left).toBe(boxCss({ ...t.box, x: 20, y: 10 }, b.box).left);
    expect(el('t').style.top).toBe(boxCss({ ...t.box, x: 20, y: 10 }, b.box).top);
  });

  test("the card's timing, not its own", () => {
    const s = new Stage(fixture({ layers: [b, t] }), root);
    s.update(0.5, never);
    expect([el('b').dataset.phase, el('t').dataset.phase]).toEqual(['before', 'on']);
    s.update(6, never);
    expect([el('b').dataset.phase, el('t').dataset.phase]).toEqual(['after', 'on']);
  });

  test('contents of a box not in this creative are not drawn', () => {
    new Stage(fixture({ layers: [t] }), root);
    expect(root.querySelector('[data-layer="t"]')).toBeNull();
  });

  test("a text in a clickable box is not a target; a press on it is the box's click", () => {
    const clicked: string[] = [];
    const s = new Stage(fixture({ layers: [{ ...b, click: {} }, t] }), root, { click: l => clicked.push(l.id) });
    expect(el('t').hasAttribute('data-click')).toBe(false);
    s.update(2, never);
    el('t').click();
    expect(clicked).toEqual(['b']);
  });

  test('a box holding layers clips them at its own edge, with its radius', () => {
    new Stage(fixture({ layers: [b, t] }), root);
    expect(el('b').hasAttribute('data-holds')).toBe(true);
    expect(el('b').style.borderRadius).toBe(el('b').querySelector<HTMLElement>('.cuelay-inner')!.style.borderRadius);
    expect(STAGE_CSS).toMatch(/\.cuelay-layer\[data-holds\][^{]*\{overflow:hidden\}/);
  });

  test('contents never run an entrance or exit of their own, even when the card lasts to the end', () => {
    const s = new Stage(fixture({ layers: [{ ...b, timing: { in: 0, out: 30 } }, { ...t, enter: 'slide', exit: 'slide' }] }), root);
    expect([el('t').dataset.phase, el('t').dataset.enter, el('t').dataset.exit]).toEqual(['on', 'none', 'none']);
    s.update(29.9, never);
    expect([el('b').dataset.phase, el('t').dataset.phase]).toEqual(['after', 'on']);
  });

  test('a QR code in a box is clickable only while its box is on', () => {
    const clicked: string[] = [];
    const s = new Stage(fixture({ layers: [b, q] }), root, { click: l => clicked.push(l.id) });
    s.update(0.5, never);
    el('q').click(); // before the card
    s.update(6, never);
    el('q').click(); // while it leaves
    expect(clicked).toEqual([]);
    s.update(2, never);
    el('q').click();
    expect(clicked).toEqual(['q']);
  });

  test('contents are pinned as their box is: they stretch with one pinned to scale or both', () => {
    const rel = { ...t.box, x: 20, y: 10 };
    new Stage(fixture({ layers: [{ ...b, box: { ...b.box, h: 'scale', v: 'both' } }, t] }), root);
    const css = boxCss({ ...rel, h: 'scale', v: 'both' }, b.box); // 10% across a quarter of it; 10 from its top, 70 from its bottom
    expect([el('t').style.left, el('t').style.width, el('t').style.top, el('t').style.bottom, el('t').style.height]).toEqual([css.left, css.width, css.top, css.bottom, '']);
    root.innerHTML = '';
    new Stage(fixture({ layers: [{ ...b, box: { ...b.box, h: 'end', v: 'center' } }, t] }), root); // a box that keeps its size: from its corner
    const corner = boxCss(rel, b.box);
    expect([el('t').style.left, el('t').style.width, el('t').style.top, el('t').style.height]).toEqual([corner.left, corner.width, corner.top, corner.height]);
  });

  test('a QR code in a clickable box keeps its own click', () => {
    const clicked: string[] = [];
    const s = new Stage(fixture({ layers: [{ ...b, click: {} }, q] }), root, { click: l => clicked.push(l.id) });
    s.update(2, never);
    el('q').click();
    expect(clicked).toEqual(['q']);
  });
});

describe('a layer shown with a squeezeback', () => {
  const shrink = { id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, transition: 1, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' } as const;
  const make = () => {
    const base = fixture().layers[0];
    return new Stage(fixture({ events: [shrink], layers: [{ ...base, id: 'x', timing: { event: 'shrink-1' } }] }), root);
  };
  const on = () => 'on' as const;

  test('appears only once the video has finished shrinking', () => {
    const s = make();
    s.video('shrink-1', 0.8); // on its way down
    s.update(1.5, on);
    expect(el('x').dataset.phase).toBe('before');
    s.video('shrink-1', 0.6); // there
    s.update(2, on);
    expect(el('x').dataset.phase).toBe('on');
  });

  test('leaves as soon as the video starts growing back', () => {
    const s = make();
    s.video('shrink-1', 0.6);
    s.update(2, on);
    s.update(5, () => 'after');
    expect(el('x').dataset.phase).toBe('after');
  });

  test('a player that would not shrink the video shows it for the window, as before', () => {
    const s = make(); // no resize granted: no scale known
    s.update(1.5, on);
    expect(el('x').dataset.phase).toBe('on');
  });
});

describe('seen through the L', () => {
  const shrink = { id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, transition: 1, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' } as const;
  const base = fixture().layers[0];
  const p: Layer = { ...base, id: 'p', timing: { event: 'shrink-1' }, throughL: true, enter: 'fade', exit: 'fade',
    content: { kind: 'image', src: 'assets/a.png', fit: 'cover' }, box: { x: 0, y: 0, width: 640, height: 360, h: 'start', v: 'start' } };
  const make = (layers: Layer[] = [p]) => new Stage(fixture({ events: [shrink], layers }), root);
  const holder = () => el('p').parentElement!;

  test('drawn in a full-frame holder, positioned in the frame', () => {
    make();
    expect(holder().classList.contains('cuelay-l')).toBe(true);
    expect(holder().dataset.shrink).toBe('shrink-1');
    expect(el('p').style.left).toBe(boxCss(p.box, fixture().frame).left);
  });

  test("the holder's clip is the frame minus the video", () => {
    const s = make();
    s.video('shrink-1', 0.6);
    expect(holder().style.clipPath).toContain('evenodd');
    expect(holder().style.clipPath).toContain('60%');
  });

  test('on while the video is smaller, like a band', () => {
    const s = make();
    s.video('shrink-1', 0.8);
    s.update(1.5, () => 'on');
    expect(el('p').dataset.phase).toBe('on');
    s.video('shrink-1', 1);
    s.update(6, () => 'after');
    expect(el('p').dataset.phase).toBe('after');
  });

  test('never on when the player refused the shrink', () => {
    const s = make();
    s.update(2, () => 'on');
    expect(el('p').dataset.phase).not.toBe('on'); // as a band's: 'after' while the refused window runs
    expect(holder().style.clipPath).toBe('inset(50%)');
  });

  test('no entrance or exit of its own', () => {
    make();
    expect([el('p').dataset.enter, el('p').dataset.exit]).toEqual(['none', 'none']);
  });

  test('a box seen through the L keeps its contents inside it', () => {
    make([{ ...p, id: 'pb', content: { kind: 'box' } }, { ...base, id: 't', inBox: 'pb', timing: { event: 'shrink-1' } }]);
    expect(el('t').parentElement).toBe(el('pb').querySelector('.cuelay-inner'));
    expect(el('pb').parentElement!.classList.contains('cuelay-l')).toBe(true);
  });
});

test('I1: a refused squeezeback that has bands still shows its layers for the window', () => {
  const shrink = { id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, transition: 1, corner: 'top-left', layout: 'corner', fallback: 'showAnyway' } as const;
  const base = fixture().layers[0];
  const s = new Stage(fixture({ events: [shrink], layers: [
    { ...base, id: 'bv', band: 'vertical', timing: { event: 'shrink-1' }, content: { kind: 'box' } },
    { ...base, id: 'x', timing: { event: 'shrink-1' } },
  ] }), root);
  s.update(2, () => 'on');
  expect(el('x').dataset.phase).toBe('on');
});

test('a shape in a box: drawn once, by its own picture; its element has no fill or border, only the opacity', () => {
  const c = fixture(), box = { ...c.layers[0], id: 'b', content: { kind: 'box' as const } };
  c.layers = [box, { ...box, id: 's', inBox: 'b', style: { fill: '#ff0000', borderWidth: 4, opacity: 0.5 }, content: { kind: 'shape', shape: 'oval' } }];
  new Stage(c, root);
  const inner = el('s').querySelector<HTMLElement>('.cuelay-inner')!, path = inner.querySelector('path')!;
  expect([inner.style.background, inner.style.border, inner.style.opacity]).toEqual(['', '', '0.5']);
  expect(['fill', 'stroke', 'stroke-width'].map(a => path.getAttribute(a))).toEqual(['#ff0000', '#ffffff', '4']);
  expect(el('b').contains(el('s'))).toBe(true);
});

test('an outline: the letters all round, in em, with room at the edge of the box; none without a width', () => {
  const c = fixture(), at = (over: object) => ({ ...c.layers[0], content: { kind: 'text' as const, text: 'A', style: { ...textStyle, size: 40, ...over } } });
  c.layers = [{ ...at({ outlineWidth: 4, outlineColor: '#ff0000' }), id: 'on' }, { ...at({ outlineWidth: 0, outlineColor: '#ff0000' }), id: 'off' }, { ...at({ outlineWidth: 30 }), id: 'wide' }];
  new Stage(c, root);
  const style = (id: string) => el(id).querySelector<HTMLElement>('.cuelay-inner')!.style;
  const ring = style('on').textShadow.split(',');
  expect([ring.length, ring[0], ring[8], ring[32]]).toEqual([40, '0.1em 0em 0 #ff0000', '0em 0.1em 0 #ff0000', '0.05em 0em 0 #ff0000']);
  expect([style('on').clipPath, style('on').overflow]).toEqual(['inset(-0.1em)', 'visible']);
  expect([style('wide').textShadow.split(',')[0], style('wide').clipPath]).toEqual(['0.2em 0em 0 #000000', 'inset(-0.2em)']);
  expect([style('off').textShadow, style('off').clipPath, style('off').overflow]).toEqual(['', '', '']);
});

test('a shadow: under the whole layer, straight down the frame also when it is turned; none at 0', () => {
  const c = fixture(), l = c.layers[0];
  c.layers = [{ ...l, id: 'on', style: { shadow: 8 } }, { ...l, id: 'turned', rotate: 90, style: { shadow: 8, shadowColor: '#ffffff' } }, { ...l, id: 'off', style: { shadow: 0 } }];
  new Stage(c, root);
  const px = (id: string) => [...el(id).style.filter.matchAll(/calc\((-?[\d.]+) /g)].map(m => +m[1]);
  expect([px('on'), px('turned'), el('off').style.filter]).toEqual([[0, 4, 8], [4, 0, 8], '']);
  expect([el('on').style.filter, el('turned').style.filter].map(f => f.match(/#\w+/)![0])).toEqual(['#000000', '#ffffff']);
});
