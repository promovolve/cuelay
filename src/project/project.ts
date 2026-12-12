// The project file (.cuelay, §5.2): one creative, its tags and its assets. Opening one is a trust
// boundary: parseProject validates all of it before the editor uses any of it.
import { syncBands } from '../creative/bands';
import { syncBoxes } from '../creative/boxes';
import { CreativeError, parseCreative, type Creative } from '../creative/creative';
import { answerLinkProblem, urlProblem } from '../creative/ad-parameters';
import { NAME } from '../creative/variables';
import { isHttpUrl } from '../protocol/messages';
import { parseTag, TagError, type Tag } from '../vast/tag';
import { assetProblem } from './assets';
import { fromBase64, toBase64 } from './base64';

/** Referenced, never embedded. Without `url` it is a local file the user picks again after opening. */
export type ReferenceVideo = { name: string; width: number; height: number; duration: number; url?: string };
/**
 * Layers the designer selects, moves and reorders together. Project data only: the creative, the
 * export and the runtime never see it. `layers` is a set of layer ids that sit next to each other in
 * `creative.layers`, which alone gives their z-order.
 */
export type Group = { id: string; name: string; layers: string[] };
/**
 * A slide show: pages each shown whole seconds (a colour, `#rrggbb`, black when absent, and an optional
 * picture drawn `cover` on it), kept only here. Rendered to the reference video
 * (`rendered` is `slidesKey` at the last render); the creative never sees it. Absent = not a slide show.
 */
export type Slide = { src?: string; color?: string; seconds: number };
export type Slides = { frame: { width: number; height: number }; items: Slide[]; rendered?: string };
export const MAX_SLIDES = 50;
export const SLIDE_FRAMES = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }];
/** Asset keys are `assets/<name>`. `baseUrl` is '' until export setup. */
export type Project = {
  version: 1; name: string; baseUrl: string; reference: ReferenceVideo | null;
  creative: Creative; tags: Tag[]; assets: Record<string, Uint8Array>; groups: Group[];
  /** Layer ids not drawn in the editor and left out of the export (and the preview). Absent when none. */
  hidden?: string[];
  /** Layer ids the canvas does not pick or move; still exported. Absent when none. */
  locked?: string[];
  /** A slide show's slides (each a colour with an optional picture); absent when the video is not made from slides. */
  slides?: Slides;
  /** The ad's own click-through, text variables and answer link (a tag's own win). Each absent when empty. */
  clickThrough?: string; variables?: Record<string, string>; answers?: string;
  /** Where the ad's QR codes go (a tag's own wins): over each QR layer's URL. */
  qr?: string;
  /** Where the ad's other clickable layers go (a tag's own wins): over each one's URL. */
  click?: string;
};
export type AdSettings = Pick<Project, 'clickThrough' | 'variables' | 'answers' | 'qr' | 'click'>;

/** The message is `<path>: <problem>`. */
export class ProjectError extends Error {}

const ASSET_KEY = /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

const fail = (path: string, problem: string): never => { throw new ProjectError(`${path}: ${problem}`); };
const obj = (v: unknown, p: string): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(p, 'must be an object');
const str = (v: unknown, p: string): string => (typeof v === 'string' ? v : fail(p, 'must be a string'));
const pos = (v: unknown, p: string): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fail(p, 'must be a number > 0');
/** Runs another module's validator under `prefix`, turning its error into a ProjectError. */
function within<T>(prefix: string, f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof CreativeError || e instanceof TagError) throw new ProjectError(prefix + e.message);
    throw e;
  }
}

export function emptyProject(): Project {
  return {
    version: 1, name: 'Untitled', baseUrl: '', reference: null,
    creative: { version: 1, frame: { width: 640, height: 360 }, duration: 30, fonts: [], layers: [], events: [] },
    tags: [], assets: {}, groups: [],
  };
}

const filled = (v: unknown, p: string): string => str(v, p) || fail(p, 'must not be empty');

/** A file from before groups has none. */
function groups(v: unknown, creative: Creative): Group[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) fail('groups', 'must be an array');
  const index = new Map(creative.layers.map((l, i) => [l.id, i]));
  const ids = new Set<string>();
  const owner = new Map<string, string>();
  return (v as unknown[]).map((raw, i) => {
    const at = `groups[${i}]`;
    const g = obj(raw, at);
    const id = filled(g.id, `${at}.id`);
    if (ids.has(id)) fail(`${at}.id`, `duplicate "${id}"`);
    ids.add(id);
    const name = filled(g.name, `${at}.name`);
    if (!Array.isArray(g.layers)) fail(`${at}.layers`, 'must be an array');
    const layers = (g.layers as unknown[]).map((l, j) => {
      const p = `${at}.layers[${j}]`;
      const layer = filled(l, p);
      if (!index.has(layer)) fail(p, `no layer "${layer}"`);
      if (owner.get(layer) === id) fail(p, `duplicate "${layer}"`);
      if (owner.has(layer)) fail(p, `"${layer}" is already in group "${owner.get(layer)}"`);
      owner.set(layer, id);
      return layer;
    });
    if (!layers.length) fail(`${at}.layers`, 'must not be empty');
    // The panel draws a group as one block of rows, so its members can't be apart in the z-order.
    const where = layers.map(l => index.get(l)!);
    if (Math.max(...where) - Math.min(...where) + 1 !== layers.length) fail(`${at}.layers`, 'must be next to each other in the layer order');
    return { id, name, layers };
  });
}

/** `hidden` or `locked`: layer ids, each once. A file from before them has neither. */
function layerList(v: unknown, at: 'hidden' | 'locked', creative: Creative): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) fail(at, 'must be an array');
  const seen = new Set<string>();
  return (v as unknown[]).map((raw, i) => {
    const id = str(raw, `${at}[${i}]`);
    if (!creative.layers.some(l => l.id === id)) fail(`${at}[${i}]`, `no layer "${id}"`);
    if (seen.has(id)) fail(`${at}[${i}]`, `duplicate "${id}"`);
    seen.add(id);
    return id;
  });
}

function reference(v: unknown): ReferenceVideo | null {
  if (v === null) return null;
  const r = obj(v, 'reference');
  const out: ReferenceVideo = {
    name: str(r.name, 'reference.name'), width: pos(r.width, 'reference.width'),
    height: pos(r.height, 'reference.height'), duration: pos(r.duration, 'reference.duration'),
  };
  if (r.url === undefined) return out;
  // The url after the name, where the editor writes it: a project opened and saved unchanged is the same text.
  const { name, ...size } = out;
  return { name, url: isHttpUrl(r.url) ? r.url : fail('reference.url', 'must be an http(s) URL'), ...size };
}

function slides(v: unknown): Slides {
  const s = obj(v, 'slides');
  const f = obj(s.frame, 'slides.frame');
  const frame = SLIDE_FRAMES.find(x => x.width === f.width && x.height === f.height)
    ?? fail('slides.frame', 'must be 1920x1080 or 1080x1920');
  if (!Array.isArray(s.items)) fail('slides.items', 'must be an array');
  if ((s.items as unknown[]).length > MAX_SLIDES) fail('slides.items', `at most ${MAX_SLIDES} slides`);
  const items = (s.items as unknown[]).map((raw, i) => {
    const at = `slides.items[${i}]`, it = obj(raw, at);
    const seconds = it.seconds as number;
    if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 30) fail(`${at}.seconds`, 'must be a whole number from 1 to 30');
    // Keys in the order the editor writes them (src, color, seconds): a project opened and saved unchanged is the same text.
    const out: Partial<Slide> = {};
    if (it.src !== undefined) out.src = isHttpUrl(it.src) ? it.src : fail(`${at}.src`, 'must be an http(s) URL');
    if (it.color !== undefined) out.color = typeof it.color === 'string' && /^#[0-9a-f]{6}$/i.test(it.color) ? it.color : fail(`${at}.color`, 'must be a colour like #ffffff');
    return { ...out, seconds };
  });
  const out: Slides = { frame: { ...frame }, items };
  if (s.rendered !== undefined) out.rendered = str(s.rendered, 'slides.rendered');
  return out;
}

/** Parses and validates a project file; throws ProjectError naming the first bad field. */
export function parseProject(text: string): Project {
  let v: unknown;
  try { v = JSON.parse(text); } catch { fail('file', 'is not JSON'); }
  const p = obj(v, 'project');
  if (p.version !== 1) fail('version', 'must be 1 (this file is from another version of Cuelay)');
  const name = str(p.name, 'name');
  const baseUrl = str(p.baseUrl, 'baseUrl');
  if (baseUrl && !isHttpUrl(baseUrl)) fail('baseUrl', 'must be empty or an http(s) URL');
  const ref = reference(p.reference);
  const read = within('creative.', () => parseCreative(obj(p.creative, 'creative')));
  // A file written by hand may hold a card out of step: made whole here, as after every edit (the canvas counts on it).
  const creative = { ...read, layers: syncBoxes(read.layers, read.layers) };

  if (!Array.isArray(p.tags)) fail('tags', 'must be an array');
  const ids = new Set<string>();
  const tags = (p.tags as unknown[]).map((t, i) => {
    const tag = within('', () => parseTag(t, `tags[${i}]`));
    // The id is the exported file name: two tags with one id would overwrite each other.
    if (ids.has(tag.id)) fail(`tags[${i}].id`, `duplicate id "${tag.id}"`);
    ids.add(tag.id);
    return tag;
  });

  const assets: Record<string, Uint8Array> = {};
  for (const [key, value] of Object.entries(obj(p.assets, 'assets'))) {
    const path = `assets[${JSON.stringify(key)}]`;
    if (!ASSET_KEY.test(key)) fail(path, 'the key must be assets/<file name>');
    try { assets[key] = fromBase64(str(value, path)); } catch (e) { if (e instanceof ProjectError) throw e; fail(path, 'is not base64'); }
    const problem = assetProblem(key, assets[key]);
    if (problem) fail(path, problem);
  }
  const out: Project = { version: 1, name, baseUrl, reference: ref, creative: syncBands(creative), tags, assets, groups: groups(p.groups, creative) };
  const hidden = layerList(p.hidden, 'hidden', creative);
  const locked = layerList(p.locked, 'locked', creative);
  if (p.clickThrough !== undefined) out.clickThrough = isHttpUrl(p.clickThrough) ? p.clickThrough : fail('clickThrough', 'must be an http(s) URL');
  if (p.answers !== undefined) out.answers = answerLinkProblem(str(p.answers, 'answers')) ? fail('answers', answerLinkProblem(p.answers as string)!) : (p.answers as string);
  for (const k of ['qr', 'click'] as const) if (p[k] !== undefined) out[k] = urlProblem(str(p[k], k)) ? fail(k, urlProblem(p[k] as string)!) : (p[k] as string);
  if (p.variables !== undefined) {
    const vars: Record<string, string> = {};
    for (const [k, val] of Object.entries(obj(p.variables, 'variables'))) {
      if (!NAME.test(k)) fail('variables', `"${k}" is not a variable name`);
      vars[k] = str(val, `variables.${k}`);
    }
    if (Object.keys(vars).length) out.variables = vars;
  }
  if (p.slides !== undefined) out.slides = slides(p.slides);
  if (hidden) out.hidden = hidden;
  if (locked) out.locked = locked;
  return out;
}

/** The file text: JSON with the assets as base64. `parseProject(serializeProject(p))` deep-equals `p`. */
export function serializeProject(p: Project): string {
  return JSON.stringify({ ...p, assets: Object.fromEntries(Object.entries(p.assets).map(([k, b]) => [k, toBase64(b)])) });
}
