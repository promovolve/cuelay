// @vitest-environment jsdom
import { trustReport } from './trust';
import { emptyProject, type Project } from './project';
import { fixture } from '../creative/fixture';
import { INLINE, INLINE_URL, plainSnapshot, WRAPPER } from '../vast/fixtures';
import { snapshot } from '../vast/snapshot';
import type { Tag } from '../vast/tag';

/** A tag snapshotted through the wrapper to the inline ad, as the editor does it. */
async function wrapped(over: Partial<Tag> = {}): Promise<Tag> {
  const docs: Record<string, string> = { 'https://dsp.example/w.xml': WRAPPER, [INLINE_URL]: INLINE };
  const s = await snapshot({ url: 'https://dsp.example/w.xml' }, { fetchText: async u => docs[u] });
  return { id: 'tag-1', name: 'Tag 1', snapshot: s, extraImpressions: [], ...over };
}
const withTags = (...tags: Tag[]): Project => ({ ...emptyProject(), tags });

test('every URL the export sends viewers to is listed by host', async () => {
  const r = trustReport(withTags(await wrapped({ extraImpressions: ['https://extra.example/i'] })));
  expect(r.hosts).toContainEqual({ host: 'dsp.example', uses: ['impression', 'tracking', 'click tracking'] });
  expect(r.hosts).toContainEqual({ host: 'extra.example', uses: ['impression'] });
  expect(r.hosts).toContainEqual({ host: 'cdn.agency.example', uses: ['video'] });
  expect(r.hosts).toContainEqual({ host: 'verify.example', uses: ['measurement script'] });
  expect(r.hosts).toContainEqual({ host: 'track.agency.example', uses: ['impression', 'tracking', 'click tracking', 'error'] });
  expect(r.hosts).toContainEqual({ host: 'view.example', uses: ['viewability'] });
  expect(r.hosts.map(h => h.host)).toEqual([...r.hosts.map(h => h.host)].sort());
});

test('scripts name their vendor', async () => {
  const r = trustReport(withTags(await wrapped(), await wrapped({ id: 'tag-2' })));
  expect(r.scripts).toEqual([
    { vendor: 'wrapper-vendor', url: 'https://verify.example/wrapper.js' },
    { vendor: 'inline-vendor', url: 'https://verify.example/inline.js' },
  ]);
});

test("the creative's own URLs count", () => {
  const creative = fixture({ fonts: [{ family: 'X', src: 'https://fonts.example/x.woff2' }, { family: 'Y', src: 'assets/y.woff2' }] });
  creative.layers.push(
    { ...creative.layers[0], id: 'a', content: { kind: 'image', src: 'https://img.example/a.png', fit: 'contain' } },
    { ...creative.layers[0], id: 'b', content: { kind: 'image', src: 'assets/b.png', fit: 'contain' } },
  );
  expect(trustReport({ ...emptyProject(), creative })).toEqual({
    scripts: [], clicks: [],
    hosts: [{ host: 'fonts.example', uses: ['font'] }, { host: 'img.example', uses: ['image'] }],
  });
});

test('clicks', () => {
  const creative = fixture();
  creative.layers[0].click = { url: 'https://shop.example/x' };
  creative.layers.push({ ...creative.layers[0], id: 'b', click: {} }); // no url: the tag's click-through
  const tag: Tag = { id: 'tag-1', name: 'Tag 1', snapshot: plainSnapshot(), extraImpressions: [], clickThrough: 'https://brand.example/' };
  const other: Tag = { ...tag, id: 'tag-2', clickThrough: undefined, snapshot: plainSnapshot({ linear: { ...plainSnapshot().linear, clickThrough: 'https://agency-landing.example/' } }) };
  expect(trustReport({ ...emptyProject(), creative, tags: [tag, other, { ...tag, id: 'tag-3' }] }).clicks).toEqual(['agency-landing.example', 'brand.example', 'shop.example']);
});

test('a URL whose host is a macro is listed as written', () => {
  const s = plainSnapshot();
  s.m.impressions = ['https://[DOMAIN]/p'];
  const r = trustReport(withTags({ id: 'tag-1', name: 'Tag 1', snapshot: s, extraImpressions: [] }));
  expect(r.hosts).toContainEqual({ host: 'https://[DOMAIN]/p', uses: ['impression'] });
});

test('the host the exported overlay is served from is listed', () => {
  // The export writes baseUrl + overlay.html as the InteractiveCreativeFile: whoever hosts it runs code in the player.
  const r = trustReport({ ...emptyProject(), baseUrl: 'https://cdn-agency-assets.example/c/' });
  expect(r.hosts).toEqual([{ host: 'cdn-agency-assets.example', uses: ['overlay'] }]);
});

test("a verification's own pixels and executables are listed", async () => {
  const t = await wrapped();
  t.snapshot.m.verifications = ['<Verification vendor="v"><ExecutableResource>https://exe.example/e.bin</ExecutableResource><TrackingEvents><Tracking event="verificationNotExecuted">https://vne.example/p</Tracking></TrackingEvents></Verification>'];
  const r = trustReport(withTags(t));
  expect(r.scripts).toEqual([{ vendor: 'v', url: 'https://exe.example/e.bin' }]);
  expect(r.hosts).toContainEqual({ host: 'vne.example', uses: ['tracking'] });
  expect(r.hosts).toContainEqual({ host: 'exe.example', uses: ['measurement script'] });
});

test('an empty project reports nothing', () => {
  expect(trustReport(emptyProject())).toEqual({ scripts: [], hosts: [], clicks: [] });
});

test("the ad's click-through, video and answer link are listed like a tag's", () => {
  const p: Project = {
    ...emptyProject(), clickThrough: 'https://brand.example/x', answers: 'https://ans.example/?c={card}&x={choice}',
    reference: { name: 'v.mp4', url: 'https://cdn.video.example/v.mp4', width: 640, height: 360, duration: 30 },
  };
  const r = trustReport(p);
  expect(r.clicks).toEqual(['brand.example']);
  expect(r.hosts).toContainEqual({ host: 'cdn.video.example', uses: ['video'] });
  expect(r.hosts).toContainEqual({ host: 'ans.example', uses: ['answers'] });
  expect(trustReport({ ...emptyProject(), reference: { name: 'v.mp4', width: 1, height: 1, duration: 1 } }).hosts).toEqual([]);
});
