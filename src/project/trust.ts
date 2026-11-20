// What a project would put in front of publishers and viewers once exported (§6.4): shown for review before a
// file from elsewhere opens. It lists; it never removes (§3: the agency's measurement stays as it is).
import { isHttpUrl } from '../protocol/messages';
import { verificationSummary } from '../vast/vast';
import type { Project } from './project';

const USES = ['overlay', 'video','impression', 'tracking', 'click tracking', 'viewability', 'error', 'answers', 'measurement script', 'image', 'font'] as const;
export type Use = typeof USES[number];
export type TrustReport = {
  /** Scripts the exported VAST asks players to run on publishers' pages. Deduped by url, in tag order. */
  scripts: { vendor: string; url: string }[];
  /** Hosts viewers' browsers will contact. Sorted by host; `uses` in the order of Use above, each once. */
  hosts: { host: string; uses: Use[] }[];
  /** Hosts a viewer's click opens (tag click-through, else the snapshot's; layer click urls). Sorted, deduped. */
  clicks: string[];
};

/** The URL as written when it has no host to parse (a macro such as `https://[DOMAIN]/p`). */
function host(u: string): string {
  try { return new URL(u).host || u; } catch { return u; }
}

export function trustReport(p: Project): TrustReport {
  const scripts = new Map<string, string>();
  const hosts = new Map<string, Set<Use>>();
  const clicks = new Set<string>();
  const add = (use: Use, urls: string[]): void => {
    for (const u of urls) hosts.set(host(u), (hosts.get(host(u)) ?? new Set()).add(use));
  };

  // The export names baseUrl + overlay.html as the creative: whoever hosts it runs code in the player.
  if (p.baseUrl) add('overlay', [p.baseUrl]);
  // The ad's own URLs: ad.json plays the reference video, a click opens clickThrough, an answer loads the link.
  add('video', [p.reference?.url].filter(isHttpUrl));
  if (p.clickThrough) clicks.add(host(p.clickThrough));
  add('answers', [p.answers].filter((u): u is string => !!u));
  for (const t of p.tags) {
    const { linear, m } = t.snapshot;
    add('video', linear.mediaFiles.map(f => f.url));
    add('impression', [...m.impressions, ...t.extraImpressions]);
    add('tracking', m.tracking.map(x => x.url));
    add('click tracking', m.clickTracking);
    add('viewability', [...m.viewable.viewable, ...m.viewable.notViewable, ...m.viewable.undetermined]);
    add('error', m.errors);
    add('answers', [t.answers].filter((u): u is string => !!u));
    for (const v of m.verifications) {
      const s = verificationSummary(v);
      for (const url of s.scripts) if (!scripts.has(url)) scripts.set(url, s.vendor);
      add('tracking', s.tracking);
    }
    const click = t.clickThrough ?? linear.clickThrough;
    if (click) clicks.add(host(click));
  }
  add('measurement script', [...scripts.keys()]);
  for (const l of p.creative.layers) {
    if (l.content.kind === 'image') add('image', [l.content.src].filter(isHttpUrl));
    if (l.click?.url) clicks.add(host(l.click.url));
  }
  add('font', p.creative.fonts.map(f => f.src).filter(isHttpUrl));

  return {
    scripts: [...scripts].map(([url, vendor]) => ({ vendor, url })),
    hosts: [...hosts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([h, uses]) => ({ host: h, uses: USES.filter(u => uses.has(u)) })),
    clicks: [...clicks].sort(),
  };
}
