// Snapshot at tag setup (§6.4): fetch the agency VAST once, follow the Wrapper chain to the InLine ad,
// and keep the measurement of every level, outermost first (wrapper tracking must still fire).
import { readVast, VastError, type Level, type Linear, type Measurement } from './vast';

export type Snapshot = {
  source: { url: string } | { pasted: true };
  takenAt: string;
  linear: Linear;
  m: Measurement;
  notes: string[];
};
export type SnapshotDeps = {
  fetchText?: (url: string) => Promise<string>;
  now?: () => Date;
  /**
   * XML the user pasted for a URL the browser could not fetch (CORS): the chain resumes there, keeping the outer levels.
   * Each level fetched is added to it, so a retry with the same map fetches nothing it already has.
   */
  pasted?: Record<string, string>;
};

/** The browser could not fetch `url` (CORS, offline, an HTTP error): the one failure pasting that URL's XML gets past. */
export class FetchError extends VastError {
  override name = 'FetchError';
  constructor(readonly url: string, message: string) { super(message); }
}

export const MAX_WRAPPERS = 5;

async function defaultFetch(url: string): Promise<string> {
  // No cookies: the designer's own ad-server cookies stay out of the snapshot.
  const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

const merge = (a: Measurement, b: Measurement): Measurement => ({
  impressions: [...a.impressions, ...b.impressions],
  errors: [...a.errors, ...b.errors],
  tracking: [...a.tracking, ...b.tracking],
  clickTracking: [...a.clickTracking, ...b.clickTracking],
  viewable: {
    viewable: [...a.viewable.viewable, ...b.viewable.viewable],
    notViewable: [...a.viewable.notViewable, ...b.viewable.notViewable],
    undetermined: [...a.viewable.undetermined, ...b.viewable.undetermined],
  },
  verifications: [...a.verifications, ...b.verifications],
});

const EMPTY: Measurement = { impressions: [], errors: [], tracking: [], clickTracking: [], viewable: { viewable: [], notViewable: [], undetermined: [] }, verifications: [] };

export async function snapshot(source: { url: string } | { xml: string }, deps: SnapshotDeps = {}): Promise<Snapshot> {
  const fetchText = deps.fetchText ?? defaultFetch;
  const now = deps.now ?? (() => new Date());
  const seen = new Set<string>();
  let m = EMPTY;
  const notes: string[] = [];
  let label = 'url' in source ? source.url : 'pasted XML';
  let xml = 'xml' in source ? source.xml : await load(source.url);

  async function load(url: string): Promise<string> {
    if (seen.has(url)) throw new VastError(`wrapper loop at ${url}`);
    seen.add(url);
    if (deps.pasted && Object.hasOwn(deps.pasted, url)) return deps.pasted[url];
    // Fill cache-busting macros in the URL we fetch only; stored URLs keep theirs for the player.
    const target = url.replaceAll('[CACHEBUSTING]', String(Math.floor(1e7 + Math.random() * 9e7))).replaceAll('[TIMESTAMP]', now().toISOString());
    try {
      const text = await fetchText(target);
      // Kept for the retry after a paste, so it replays this level instead of asking the agency again
      // (a wrapper may name a new inner URL on every response).
      if (deps.pasted) deps.pasted[url] = text;
      return text;
    } catch (e) {
      throw new FetchError(url, `fetch ${url}: ${e instanceof Error ? e.message : String(e)} (paste its XML to continue)`);
    }
  }

  for (let wrappers = 0; ; wrappers++) {
    let level: Level;
    try {
      level = readVast(xml);
    } catch (e) {
      throw e instanceof VastError ? new VastError(`${label}: ${e.message}`) : e;
    }
    m = merge(m, level.m);
    notes.push(...level.notes);
    if (level.kind === 'inline') {
      return { source: 'url' in source ? { url: source.url } : { pasted: true }, takenAt: now().toISOString(), linear: level.linear, m, notes };
    }
    if (wrappers >= MAX_WRAPPERS) throw new VastError(`${label}: more than ${MAX_WRAPPERS} wrappers`);
    label = level.next;
    xml = await load(level.next);
  }
}
