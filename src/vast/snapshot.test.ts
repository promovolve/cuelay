// @vitest-environment jsdom
import { FetchError, MAX_WRAPPERS, snapshot } from './snapshot';
import { VastError } from './vast';
import { INLINE, INLINE_URL, WRAPPER } from './fixtures';

const TAG = 'https://dsp.example/w.xml';
const wrapperTo = (next: string) => WRAPPER.replace(INLINE_URL, next);

function fetcher(docs: Record<string, string>) {
  const fetched: string[] = [];
  const fetchText = async (url: string) => {
    fetched.push(url);
    if (!(url in docs)) throw new Error('HTTP 404');
    return docs[url];
  };
  return { fetched, fetchText };
}
const now = () => new Date('2026-11-15T00:00:00Z');

test('merges every level', async () => {
  const f = fetcher({ [TAG]: WRAPPER, [INLINE_URL]: INLINE });
  const s = await snapshot({ url: TAG }, { fetchText: f.fetchText, now });
  expect(s.source).toEqual({ url: TAG });
  expect(s.takenAt).toBe('2026-11-15T00:00:00.000Z');
  expect(s.linear.adTitle).toBe('Spring campaign');
  expect(s.m.impressions).toEqual(['https://dsp.example/imp', 'https://track.agency.example/imp?cb=[CACHEBUSTING]&a=1', 'https://third.example/imp']);
  expect(s.m.clickTracking).toEqual(['https://dsp.example/click', 'https://track.agency.example/click']);
  expect(s.m.tracking.filter(t => t.event === 'start').map(t => t.url)).toEqual(['https://dsp.example/start', 'https://track.agency.example/start']);
  expect(s.m.verifications.map(v => /vendor="([^"]+)"/.exec(v)?.[1])).toEqual(['wrapper-vendor', 'inline-vendor']);
});

test('pasted xml', async () => {
  const f = fetcher({ [INLINE_URL]: INLINE });
  const s = await snapshot({ xml: WRAPPER }, { fetchText: f.fetchText, now });
  expect(s.source).toEqual({ pasted: true });
  expect(f.fetched).toEqual([INLINE_URL]);
  expect(s.m.impressions).toHaveLength(3);
});

test('cache-busting in fetch URLs only', async () => {
  const next = 'https://agency.example/inline.xml?cb=[CACHEBUSTING]';
  const f = fetcher({});
  const fetchText = async (url: string) => { f.fetched.push(url); return url.startsWith(INLINE_URL) ? INLINE : wrapperTo(next); };
  const s = await snapshot({ url: TAG }, { fetchText, now });
  expect(f.fetched[1]).toMatch(/^https:\/\/agency\.example\/inline\.xml\?cb=\d{8}$/);
  expect(s.m.impressions[1]).toContain('[CACHEBUSTING]');
});

describe('rejects', () => {
  const rejects = async (docs: Record<string, string>, msg: RegExp, source: { url: string } | { xml: string } = { url: TAG }) => {
    const p = snapshot(source, { fetchText: fetcher(docs).fetchText, now });
    await expect(p).rejects.toThrow(VastError);
    await expect(p).rejects.toThrow(msg);
  };
  test('fetch failure names the URL', () => rejects({ [TAG]: WRAPPER }, /inline\.xml.*404/));
  test('loop', () => rejects({ [TAG]: wrapperTo('https://b.example/'), 'https://b.example/': wrapperTo(TAG) }, /loop/));
  test('too deep', () => {
    const docs: Record<string, string> = { [TAG]: wrapperTo('https://w.example/1') };
    for (let i = 1; i <= MAX_WRAPPERS + 1; i++) docs[`https://w.example/${i}`] = wrapperTo(`https://w.example/${i + 1}`);
    return rejects(docs, /more than 5/);
  });
  test('html page', () => rejects({ [TAG]: '<html><body>Bad gateway</body></html>' }, /w\.xml.*not a VAST/));
});

test('pasted inner level keeps the outer levels', async () => {
  const f = fetcher({ [TAG]: WRAPPER });
  const s = await snapshot({ url: TAG }, { fetchText: f.fetchText, now, pasted: { [INLINE_URL]: INLINE } });
  expect(f.fetched).toEqual([TAG]);
  expect(s.m.impressions).toHaveLength(3);
  expect(s.m.impressions[0]).toBe('https://dsp.example/imp');
});

test('a failed fetch says the XML can be pasted', async () => {
  await expect(snapshot({ url: TAG }, { fetchText: fetcher({ [TAG]: WRAPPER }).fetchText, now })).rejects.toThrow(/paste/);
});

test('exactly 5 wrappers is fine', async () => {
  const docs: Record<string, string> = { [TAG]: wrapperTo('https://w.example/2') };
  for (let i = 2; i <= MAX_WRAPPERS; i++) docs[`https://w.example/${i}`] = wrapperTo(i === MAX_WRAPPERS ? INLINE_URL : `https://w.example/${i + 1}`);
  docs[INLINE_URL] = INLINE;
  const s = await snapshot({ url: TAG }, { fetchText: fetcher(docs).fetchText, now });
  expect(s.m.impressions).toHaveLength(MAX_WRAPPERS + 2);
});

test('notes from every level are kept', async () => {
  const ad = /<Ad id="dsp-ad">[\s\S]*<\/Ad>/.exec(WRAPPER)![0];
  const pod = WRAPPER.replace('</Ad>', `</Ad>${ad}`);
  const s = await snapshot({ url: TAG }, { fetchText: fetcher({ [TAG]: pod, [INLINE_URL]: INLINE }).fetchText, now });
  expect(s.notes).toEqual([expect.stringMatching(/2 ads/)]);
});

test('a blocked fetch names its URL, and pasting it resumes the chain', async () => {
  const fetchText = (url: string) => (url === TAG ? Promise.resolve(WRAPPER) : Promise.reject(new Error('Failed to fetch')));
  const e = await snapshot({ url: TAG }, { fetchText }).catch(x => x);
  expect(e).toBeInstanceOf(FetchError);
  expect(e).toBeInstanceOf(VastError);
  expect(e.url).toBe(INLINE_URL);
  expect(e.message).toBe(`fetch ${INLINE_URL}: Failed to fetch (paste its XML to continue)`);
  const s = await snapshot({ url: TAG }, { fetchText, pasted: { [INLINE_URL]: INLINE } });
  expect(s.m.impressions).toContain('https://dsp.example/imp'); // the wrapper's, kept
});

test('a blocked fetch names the URL as the VAST wrote it, macros unfilled', async () => {
  const next = 'https://agency.example/inline.xml?cb=[CACHEBUSTING]';
  const fetchText = (url: string) => (url === TAG ? Promise.resolve(wrapperTo(next)) : Promise.reject(new Error('Failed to fetch')));
  const e = await snapshot({ url: TAG }, { fetchText }).catch(x => x);
  expect(e.url).toBe(next);
  expect((await snapshot({ url: TAG }, { fetchText, pasted: { [e.url]: INLINE } })).m.impressions).toHaveLength(3);
});

test('pasting resumes a wrapper that names a new inner URL on every fetch, without asking the agency again', async () => {
  let calls = 0;
  const fetchText = (url: string) => (url === TAG ? Promise.resolve(wrapperTo(`https://agency.example/inline.xml?rid=${++calls}`)) : Promise.reject(new Error('Failed to fetch')));
  const pasted: Record<string, string> = {};
  const e = await snapshot({ url: TAG }, { fetchText, pasted }).catch(x => x);
  expect(e.url).toBe('https://agency.example/inline.xml?rid=1');
  pasted[e.url] = INLINE;
  const s = await snapshot({ url: TAG }, { fetchText, pasted });
  expect(calls).toBe(1);
  expect(s.m.impressions).toHaveLength(3);
});

test('an XML problem is not a FetchError', async () => {
  const e = await snapshot({ xml: '<VAST version="4.2"/>' }).catch(x => x);
  expect(e).toBeInstanceOf(VastError);
  expect(e).not.toBeInstanceOf(FetchError);
});
