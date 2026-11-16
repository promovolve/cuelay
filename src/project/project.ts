// The project file (.cuelay, §5.2): one creative, its tags and its assets. Opening one is a trust
// boundary: parseProject validates all of it before the editor uses any of it.
import { CreativeError, parseCreative, type Creative } from '../creative/creative';
import { isHttpUrl } from '../protocol/messages';
import { parseTag, TagError, type Tag } from '../vast/tag';
import { assetProblem } from './assets';
import { fromBase64, toBase64 } from './base64';

/** Referenced, never embedded. Without `url` it is a local file the user picks again after opening. */
export type ReferenceVideo = { name: string; width: number; height: number; duration: number; url?: string };
/** Asset keys are `assets/<name>`. `baseUrl` is '' until export setup. */
export type Project = {
  version: 1; name: string; baseUrl: string; reference: ReferenceVideo | null;
  creative: Creative; tags: Tag[]; assets: Record<string, Uint8Array>;
};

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
    tags: [], assets: {},
  };
}

function reference(v: unknown): ReferenceVideo | null {
  if (v === null) return null;
  const r = obj(v, 'reference');
  const out: ReferenceVideo = {
    name: str(r.name, 'reference.name'), width: pos(r.width, 'reference.width'),
    height: pos(r.height, 'reference.height'), duration: pos(r.duration, 'reference.duration'),
  };
  if (r.url !== undefined) out.url = isHttpUrl(r.url) ? r.url : fail('reference.url', 'must be an http(s) URL');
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
  const creative = within('creative.', () => parseCreative(obj(p.creative, 'creative')));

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
  return { version: 1, name, baseUrl, reference: ref, creative, tags, assets };
}

/** The file text: JSON with the assets as base64. `parseProject(serializeProject(p))` deep-equals `p`. */
export function serializeProject(p: Project): string {
  return JSON.stringify({ ...p, assets: Object.fromEntries(Object.entries(p.assets).map(([k, b]) => [k, toBase64(b)])) });
}
