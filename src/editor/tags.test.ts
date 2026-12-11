// @vitest-environment happy-dom
import { html, render } from 'lit-html';
import { addLayer, addTag, updateLayer, updateTag } from './actions';
import type { Ui } from './app';
import { tagPanel, tagsList, type TagEvents, type TagSetup } from './tags';
import { emptyProject, type Project } from '../project/project';
import { plainSnapshot } from '../vast/fixtures';
import type { Snapshot } from '../vast/snapshot';
import type { Tag } from '../vast/tag';

let root: HTMLElement;
let p: Project;
let ui: Ui;
let setup: TagSetup;
let sources: unknown[];
let pastes: string[];
let references: string[];
let draw: () => void;

/** A project with one tag per snapshot (tag-1, tag-2, …), the first selected. */
function mount(snapshots: Snapshot[] = [plainSnapshot(), plainSnapshot()], project = emptyProject()): void {
  root = document.body.appendChild(document.createElement('div'));
  p = snapshots.reduce((q, s) => addTag(q, s).project, project);
  ui = { selection: [], time: 0, frame: 'design', tag: snapshots.length ? 'tag-1' : '' };
  setup = { busy: false };
  sources = [];
  pastes = [];
  references = [];
  const on: TagEvents = {
    select: tag => { ui = { ...ui, tag }; draw(); },
    commit: f => { p = f(p); draw(); },
    url: url => { setup = { ...setup, url }; draw(); },
    snapshot: source => { sources.push(source); },
    paste: xml => { pastes.push(xml); },
    useReference: url => { references.push(url); },
  };
  draw = () => render(html`
    <div class="layers">${tagsList(p, ui, on)}</div>
    <div class="properties">${ui.tag === undefined ? 'no tag' : tagPanel(p, ui, setup, on)}</div>`, root);
  draw();
}
afterEach(() => { root.remove(); });

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
const field = (name: string) => $<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${name}"]`);
const change = (name: string, value: string) => { const f = field(name); f.value = value; f.dispatchEvent(new Event('change', { bubbles: true })); };
const click = (action: string) => $(`[data-action="${action}"]`).click();
const button = (action: string) => $<HTMLButtonElement>(`[data-action="${action}"]`);
const tag = (id = 'tag-1'): Tag => p.tags.find(t => t.id === id)!;
const text = (sel: string) => $(sel).textContent!.replace(/\s+/g, ' ');

test('the answer link: committed, refused with the reason, cleared', () => {
  mount();
  const errorOf = (name: string) => field(name).closest('label')!.dataset.error;
  change('tag-answers', 'https://x/a');
  expect(errorOf('tag-answers')).toBe('must contain {choice}');
  expect('answers' in tag()).toBe(false);
  change('tag-answers', ' https://x/a?card={card}&choice={choice} ');
  expect(tag().answers).toBe('https://x/a?card={card}&choice={choice}');
  expect(errorOf('tag-answers')).toBeUndefined();
  change('tag-answers', '');
  expect('answers' in tag()).toBe(false);
  expect(text('[data-field="tag-answers-hint"]')).toContain('the card and the choice');
});

test('the QR URL: committed, refused with the reason, cleared', () => {
  mount();
  const errorOf = (name: string) => field(name).closest('label')!.dataset.error;
  change('tag-qr', 'http://x.example/');
  expect(errorOf('tag-qr')).toBe('must be https (http only for localhost)');
  expect('qr' in tag()).toBe(false);
  change('tag-qr', ' https://x.example/scan ');
  expect(tag().qr).toBe('https://x.example/scan');
  expect(errorOf('tag-qr')).toBeUndefined();
  change('tag-qr', '');
  expect('qr' in tag()).toBe(false);
});

test('the click URL: committed, refused with the reason, cleared', () => {
  mount();
  change('tag-layer-click', 'http://x.example/');
  expect(field('tag-layer-click').closest('label')!.dataset.error).toBe('must be https (http only for localhost)');
  change('tag-layer-click', 'https://x.example/tap');
  expect(tag().click).toBe('https://x.example/tap');
  change('tag-layer-click', '');
  expect('click' in tag()).toBe(false);
});

test('tag fields commit, and refuse with the reason, on the field', () => {
  mount();
  /** The reason shown under the field, as the properties' fields show theirs. */
  const errorOf = (name: string) => field(name).closest('label')!.dataset.error;
  const invalid = (name: string) => field(name).getAttribute('aria-invalid');
  change('tag-vars', 'price = ¥980 = cheap\n\nstore=Shibuya');
  expect(tag().variables).toEqual({ price: '¥980 = cheap', store: 'Shibuya' });
  expect(field('tag-vars').value).toBe('price = ¥980 = cheap\nstore = Shibuya');
  change('tag-vars', 'oops');
  expect(errorOf('tag-vars')).toBe('Line 1: write name = value');
  expect(invalid('tag-vars')).toBe('true');
  expect(tag().variables).toEqual({ price: '¥980 = cheap', store: 'Shibuya' });
  expect(field('tag-vars').value).toBe('oops'); // kept, to be fixed
  change('tag-vars', 'price = 1\n\nno equals here');
  expect(errorOf('tag-vars')).toBe('Line 3: write name = value');
  change('tag-vars', 'a b = x');
  expect(errorOf('tag-vars')).toBe('"a b" is not a variable name');
  change('tag-vars', '__proto__ = x\ntoString = y');
  expect(Object.keys(tag().variables!)).toEqual(['__proto__', 'toString']);
  expect([errorOf('tag-vars'), invalid('tag-vars')]).toEqual([undefined, null]); // fixed: the reason goes
  change('tag-vars', '  ');
  expect(tag().variables).toBeUndefined();

  change('tag-id', 'tag-2');
  expect(errorOf('tag-id')).toBe('Another tag already uses the file name vast/tag-2.xml');
  expect(field('tag-id').value).toBe('tag-1');
  change('tag-id', 'Bad Id');
  expect(errorOf('tag-id')).toBe('must be lower-case letters, digits and dashes');
  change('tag-name', 'News site');
  expect(tag().name).toBe('News site');
  expect(errorOf('tag-name')).toBeUndefined();
  change('tag-name', '  ');
  expect(errorOf('tag-name')).toBe('A tag needs a name');
  expect(field('tag-name').value).toBe('News site');

  change('tag-click', 'javascript:alert(1)');
  expect(errorOf('tag-click')).toBe('must be an http(s) URL');
  expect(field('tag-click').value).toBe('');
  change('tag-click', ' https://brand.example/x ');
  expect(tag().clickThrough).toBe('https://brand.example/x');
  change('tag-click', '');
  expect('clickThrough' in tag()).toBe(false);
  expect(field('tag-click').getAttribute('placeholder')).toBe('https://brand.example/landing');

  change('tag-impressions', ' https://a.example/i?cb=[CACHEBUSTING] \n\nhttps://b.example/i');
  expect(tag().extraImpressions).toEqual(['https://a.example/i?cb=[CACHEBUSTING]', 'https://b.example/i']);
  expect(field('tag-impressions').value).toBe('https://a.example/i?cb=[CACHEBUSTING]\nhttps://b.example/i');
});

test('renaming the file keeps the tag selected', () => {
  mount();
  change('tag-id', 'vast/news-site.xml'); // typed as the whole file name
  expect(p.tags.map(t => t.id)).toEqual(['news-site', 'tag-2']);
  expect(ui.tag).toBe('news-site');
  expect(field('tag-id').value).toBe('news-site');
  expect(field('tag-id').title).toBe('Ad ops paste this URL; renaming it after trafficking breaks it');
  expect(text('.properties')).toContain('File name');
});

test('the snapshot summary', () => {
  mount();
  const s = text('.properties');
  expect(s).toContain(`Snapshot ${new Date('2026-11-15T00:00:00.000Z').toLocaleString()} from https://agency.example/vast.xml`);
  expect(s).toContain('Spring campaign · 30 s');
  expect(s).toContain('1 video file');
  expect(s).toContain('1 impression · 1 tracking event · 0 click trackers · 0 viewability');
  expect(s).toContain('Measurement scripts this VAST loads on the publisher\'s page');
  expect(text('.scripts')).toBe('None');
});

test('measurement scripts are listed with their vendor', () => {
  // No CDATA here: happy-dom's XML parser drops it. vast.test.ts (jsdom) reads the fixture's CDATA verification.
  const s = plainSnapshot();
  s.m.verifications = [
    '<Verification vendor="v.example"><JavaScriptResource apiFramework="omid"> https://v.example/omid.js </JavaScriptResource></Verification>',
    '<Verification><JavaScriptResource>https://w.example/a.js</JavaScriptResource><JavaScriptResource>https://w.example/b.js</JavaScriptResource></Verification>',
  ];
  mount([s]);
  expect([...root.querySelectorAll('.scripts li')].map(li => li.textContent)).toEqual([
    'v.example — https://v.example/omid.js', 'unknown vendor — https://w.example/a.js', 'unknown vendor — https://w.example/b.js',
  ]);
});

test('checks show on the tag and as a count in the list', () => {
  let project = addLayer(emptyProject(), 'text').project;
  project = updateLayer(project, 'text-1', l => ({ ...l, timing: { in: 0, out: 10 }, content: { ...l.content, text: '{price}' } as typeof l.content }));
  const short = plainSnapshot();
  short.linear.duration = 20;
  mount([short, plainSnapshot()], project);
  expect([...root.querySelectorAll('.checks li')].map(li => li.textContent)).toEqual([
    "the tag's video is 20 s; the creative was designed on 30 s", 'the creative uses {price}; this tag has no value for it',
  ]);
  expect($('[data-tag="tag-1"]').dataset.warnings).toBe('2');
  expect($('[data-tag="tag-1"]').textContent).toContain('⚠ 2');
  expect($('[data-tag="tag-2"]').dataset.warnings).toBe('1');
  change('tag-vars', 'price = ¥980');
  expect($('[data-tag="tag-1"]').dataset.warnings).toBe('1');
  expect($('[data-tag="tag-2"]').dataset.warnings).toBe('1'); // each tag has its own variables

  p = { ...p, creative: emptyProject().creative, tags: p.tags.slice(1) };
  ui = { ...ui, tag: 'tag-2' };
  draw();
  expect($('[data-tag="tag-2"]').hasAttribute('data-warnings')).toBe(false);
  expect($('[data-tag="tag-2"]').textContent).not.toContain('⚠');
  expect($('.checks')).toBeNull();
});

test('the list selects a tag, and the selected one again closes it', () => {
  mount();
  expect($('[data-tag="tag-1"]').getAttribute('aria-selected')).toBe('true');
  $('[data-tag="tag-2"]').click();
  expect(ui.tag).toBe('tag-2');
  expect(text('.props-title')).toContain('Tag 2');
  $('[data-tag="tag-2"]').click();
  expect(ui.tag).toBeUndefined();
  click('add-tag');
  expect(ui.tag).toBe('');
});

test('the new-tag form takes a URL or pasted XML', () => {
  mount([]);
  expect(root.querySelector('[data-tag]')).toBeNull();
  expect(text('.properties')).toContain('or paste the VAST XML');
  change('tag-url', ' https://agency.example/vast.xml?cb=[CACHEBUSTING] ');
  click('snapshot');
  change('tag-xml', '<VAST version="4.2"/>');
  click('snapshot-xml');
  expect(sources).toEqual([{ url: 'https://agency.example/vast.xml?cb=[CACHEBUSTING]' }, { xml: '<VAST version="4.2"/>' }]);
});

test('Take snapshot waits for an http(s) URL', () => {
  mount([]);
  const input = (v: string) => { const f = field('tag-url'); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); };
  expect(button('snapshot').disabled).toBe(true); // empty
  input('agency.example/vast.xml');
  expect(button('snapshot').disabled).toBe(true);
  input('javascript:alert(1)');
  expect(button('snapshot').disabled).toBe(true);
  input(' https://agency.example/vast.xml ');
  expect(button('snapshot').disabled).toBe(false);
  expect(button('snapshot').title).toBe('');
  input('');
  expect(button('snapshot').title).toBe('Enter the agency’s VAST URL (http or https)');
});

test('a tag from a URL re-syncs with one click; a pasted one by pasting again', () => {
  mount([plainSnapshot(), plainSnapshot({ source: { pasted: true } })]);
  expect(button('resync').disabled).toBe(false);
  expect(root.querySelector('[data-field="tag-xml"]')).toBeNull();
  click('resync');
  expect(sources).toEqual([{ url: 'https://agency.example/vast.xml' }]);

  $('[data-tag="tag-2"]').click();
  expect(text('.properties')).toContain('from pasted XML');
  expect(button('resync').disabled).toBe(true);
  expect(button('resync').title).toBe('Pasted XML: paste it again to re-sync');
  change('tag-xml', '<VAST/>');
  click('snapshot-xml');
  expect(sources[1]).toEqual({ xml: '<VAST/>' });
});

test('while a snapshot runs the buttons wait; a blocked fetch asks for that XML', () => {
  mount([]);
  setup = { busy: true };
  draw();
  expect([button('snapshot').disabled, button('snapshot-xml').disabled]).toEqual([true, true]);
  expect(text('.properties')).toContain('Taking the snapshot…');
  setup = { busy: false, blocked: 'https://agency.example/inline.xml', url: 'https://agency.example/vast.xml' };
  draw();
  expect(button('snapshot').disabled).toBe(false);
  expect(text('.properties')).toContain('The browser could not fetch https://agency.example/inline.xml (blocked or offline). Paste its XML:');
  change('paste-xml', '<VAST version="4.2"/>');
  click('paste');
  expect(pastes).toEqual(['<VAST version="4.2"/>']);

  mount();
  setup = { busy: true };
  draw();
  expect(button('resync').disabled).toBe(true);
});

test('use this video as the reference: the first MP4, or the first file', () => {
  const s = plainSnapshot();
  s.linear.mediaFiles = [{ url: 'https://cdn.agency.example/a.webm', attrs: { type: 'video/webm' } }, { url: 'https://cdn.agency.example/a.mp4', attrs: { type: 'video/mp4' } }];
  const hls = plainSnapshot();
  hls.linear.mediaFiles = [{ url: 'https://cdn.agency.example/a.m3u8', attrs: { type: 'application/x-mpegURL' } }];
  mount([s, hls]);
  expect(text('.properties')).toContain('2 video files');
  click('use-reference');
  $('[data-tag="tag-2"]').click();
  click('use-reference');
  expect(references).toEqual(['https://cdn.agency.example/a.mp4', 'https://cdn.agency.example/a.m3u8']);
});

test('delete removes the tag', () => {
  mount();
  click('delete-tag');
  expect(p.tags.map(t => t.id)).toEqual(['tag-2']);
});

test('names, values and URLs are shown as text', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const s = plainSnapshot({ notes: [evil] });
  s.linear.adTitle = evil;
  mount([s]);
  p = updateTag(p, 'tag-1', t => ({ ...t, name: evil, variables: { price: evil } })) as Project;
  draw();
  expect(root.querySelector('img')).toBeNull();
  expect(text('.props-title')).toContain(evil);
  expect($('[data-tag="tag-1"]').textContent).toContain(evil);
  expect(field('tag-vars').value).toBe(`price = ${evil}`);
  expect(text('.checks')).toContain(evil);
});
