// A Tag is one place the creative runs (§5.2), and the snapshot checks against the reference video (§6.4).
// Checks warn; they never block export.
import type { Creative } from '../creative/creative';
import { NAME, usedVariables } from '../creative/variables';
import { answerLinkProblem, urlProblem } from '../creative/ad-parameters';
import type { Snapshot } from './snapshot';
import { clickUrlOk, playableMedia } from './vast';

export type Tag = {
  /** File name of the exported VAST: `vast/{id}.xml`. Matches /^[a-z0-9][a-z0-9-]*$/. */
  id: string;
  name: string;
  snapshot: Snapshot;
  /** Overrides the agency's ClickThrough; the agency's ClickTracking always stays. */
  clickThrough?: string;
  /** The Tag's extra tracking URLs, written as extra <Impression>s. */
  extraImpressions: string[];
  /** Text variables (§5.2): `{name}` in the creative's strings becomes the value in this tag's VAST. */
  variables?: Record<string, string>;
  /** The answer link (survey answers design): written into this tag's AdParameters as `answers`. */
  answers?: string;
  /** Where the ad's QR codes go in this tag (over the ad's): written into its AdParameters as `qr`. */
  qr?: string;
  /** Where the ad's other clickable layers go in this tag (over the ad's): written into its AdParameters as `click`. */
  click?: string;
};

/** The click-through a tag's VAST carries: the designer's override, else the agency's. */
export const tagClickThrough = (tag: Tag): string | undefined => tag.clickThrough ?? tag.snapshot.linear.clickThrough;

export type Check = { code: 'duration' | 'aspect' | 'beyond-end' | 'variable' | 'note'; message: string };

const DURATION_TOLERANCE = 1; // s: VAST durations are often whole seconds
const ASPECT_TOLERANCE = 0.02;

export function checkTag(s: Snapshot, c: Creative, variables: Record<string, string> = {}): Check[] {
  const out: Check[] = [];
  const d = s.linear.duration;
  if (Math.abs(d - c.duration) > DURATION_TOLERANCE) {
    out.push({ code: 'duration', message: `the tag's video is ${d} s; the creative was designed on ${c.duration} s` });
  }
  const sized = s.linear.mediaFiles.find(f => Number(f.attrs.width) > 0 && Number(f.attrs.height) > 0);
  if (sized) {
    const tag = Number(sized.attrs.width) / Number(sized.attrs.height);
    const ref = c.frame.width / c.frame.height;
    if (Math.abs(tag / ref - 1) > ASPECT_TOLERANCE) {
      out.push({ code: 'aspect', message: `the tag's video is ${sized.attrs.width}×${sized.attrs.height}; the creative frame is ${c.frame.width}×${c.frame.height}` });
    }
  }
  for (const l of c.layers) {
    if ('out' in l.timing && l.timing.out > d) out.push({ code: 'beyond-end', message: `layers.${l.id} ends at ${l.timing.out} s, after the video (${d} s)` });
  }
  for (const e of c.events) {
    if ('at' in e && e.at + e.duration > d) out.push({ code: 'beyond-end', message: `events.${e.id} ends at ${e.at + e.duration} s, after the video (${d} s)` });
  }
  for (const name of usedVariables(c)) {
    if (!Object.hasOwn(variables, name)) out.push({ code: 'variable', message: `the creative uses {${name}}; this tag has no value for it` });
  }
  for (const n of s.notes) out.push({ code: 'note', message: n });
  return out;
}

export class TagError extends Error {}

type Obj = Record<string, unknown>;
const fail = (path: string, problem: string): never => { throw new TagError(`${path}: ${problem}`); };
const obj = (v: unknown, p: string): Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : fail(p, 'must be an object');
const str = (v: unknown, p: string): string => (typeof v === 'string' ? v : fail(p, 'must be a string'));
/** Agency URLs keep their macros (`[CACHEBUSTING]`), so they are not URL-parsed: writeVast puts them in CDATA. */
const url = (v: unknown, p: string): string => str(v, p) || fail(p, 'must not be empty');
const list = (v: unknown, p: string, each: (x: unknown, p: string) => unknown): void => {
  if (!Array.isArray(v)) return fail(p, 'must be an array');
  v.forEach((x, i) => each(x, `${p}[${i}]`));
};
const optional = (o: Obj, k: string, check: (v: unknown, p: string) => unknown, p: string): void => {
  if (o[k] !== undefined) check(o[k], `${p}.${k}`);
};
const seconds = (v: unknown, p: string, min: number): void => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) fail(p, `must be a number >= ${min}`);
};

/** writeVast joins these into the exported VAST as they are, so each must be one <Verification> element and nothing else. */
function verification(v: unknown, p: string): void {
  const s = str(v, p);
  let doc: Document | undefined;
  try { doc = new DOMParser().parseFromString(s, 'text/xml'); } catch { /* some parsers throw instead of returning a parsererror */ }
  const ok = doc && !doc.getElementsByTagName('parsererror').length && doc.childNodes.length === 1
    && doc.documentElement.localName === 'Verification' && !s.trimStart().startsWith('<?');
  if (!ok) fail(p, 'must be a single <Verification> element');
}

/** Validates a tag read from a project file (untrusted); throws TagError `<path>: <problem>`. */
export function parseTag(v: unknown, path: string): Tag {
  const t = obj(v, path);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(str(t.id, `${path}.id`))) fail(`${path}.id`, 'must be lower-case letters, digits and dashes');
  str(t.name, `${path}.name`);
  // Ours, typed by the designer (the agency's own ClickThrough is kept verbatim): a prefix test, so macros survive.
  optional(t, 'clickThrough', (x, p) => { if (!/^https?:\/\//i.test(str(x, p))) fail(p, 'must be an http(s) URL'); }, path);
  list(t.extraImpressions, `${path}.extraImpressions`, url);
  optional(t, 'answers', (x, p) => { const why = answerLinkProblem(str(x, p)); if (why) fail(p, why); }, path);
  for (const k of ['qr', 'click']) optional(t, k, (x, p) => { const why = urlProblem(str(x, p)); if (why) fail(p, why); }, path);
  optional(t, 'variables', (x, p) => {
    for (const [k, val] of Object.entries(obj(x, p))) {
      if (!NAME.test(k)) fail(p, `"${k}" is not a variable name`);
      str(val, `${p}.${k}`);
    }
  }, path);

  const sp = `${path}.snapshot`;
  const s = obj(t.snapshot, sp);
  const source = obj(s.source, `${sp}.source`);
  if (source.pasted !== true) url(source.url, `${sp}.source.url`);
  str(s.takenAt, `${sp}.takenAt`);
  list(s.notes, `${sp}.notes`, str);

  const lp = `${sp}.linear`;
  const l = obj(s.linear, lp);
  for (const k of ['adId', 'adServingId']) optional(l, k, str, lp);
  str(l.adSystem, `${lp}.adSystem`);
  str(l.adTitle, `${lp}.adTitle`);
  optional(l, 'universalAdId', (x, p) => { const u = obj(x, p); str(u.registry, `${p}.registry`); str(u.value, `${p}.value`); }, lp);
  seconds(l.duration, `${lp}.duration`, 0);
  optional(l, 'skipOffset', (x, p) => seconds(x, p, 0), lp);
  optional(l, 'clickThrough', (x, p) => { url(x, p); if (!clickUrlOk(x as string)) fail(p, 'must be an http(s) URL'); }, lp);
  list(l.mediaFiles, `${lp}.mediaFiles`, (x, p) => {
    const f = obj(x, p);
    url(f.url, `${p}.url`);
    for (const [k, val] of Object.entries(obj(f.attrs, `${p}.attrs`))) {
      // writeVast writes the name as it is.
      if (!/^[A-Za-z_][\w.:-]*$/.test(k)) fail(`${p}.attrs`, `"${k}" is not an attribute name`);
      str(val, `${p}.attrs.${k}`);
    }
    // The same rule readVast keeps files by: a file may not bring back a VPAID script as a "video".
    const a = f.attrs as Record<string, string>;
    if (!playableMedia(a.type, a.apiFramework)) fail(p, 'must be a playable video file (VPAID and non-video files are dropped)');
  });
  if (!(l.mediaFiles as unknown[]).length) fail(`${lp}.mediaFiles`, 'must have a video file');

  const mp = `${sp}.m`;
  const m = obj(s.m, mp);
  for (const k of ['impressions', 'errors', 'clickTracking']) list(m[k], `${mp}.${k}`, url);
  list(m.tracking, `${mp}.tracking`, (x, p) => {
    const tr = obj(x, p);
    str(tr.event, `${p}.event`);
    optional(tr, 'offset', str, p);
    url(tr.url, `${p}.url`);
  });
  const view = obj(m.viewable, `${mp}.viewable`);
  for (const k of ['viewable', 'notViewable', 'undetermined']) list(view[k], `${mp}.viewable.${k}`, url);
  list(m.verifications, `${mp}.verifications`, verification);
  return v as Tag;
}
