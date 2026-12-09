// @vitest-environment jsdom
import { inspect } from './checks';

const base = 'http://127.0.0.1:5173/export/';
const vast = (overlay?: string) => overlay === undefined
  ? '<VAST version="4.2"/>'
  : `<VAST version="4.2"><Ad><InLine><Creatives><Creative><Linear><MediaFiles>
      <InteractiveCreativeFile type="text/html" apiFramework="SIMID"><![CDATA[ ${overlay} ]]></InteractiveCreativeFile>
    </MediaFiles></Linear></Creative></Creatives></InLine></Ad></VAST>`;
/** The export as files at base. */
const host = (files: Record<string, string>) => async (url: string) => {
  const text = files[url.slice(base.length)];
  if (text === undefined) throw new Error(`404 ${url}`);
  return text;
};
const adJson = (video: string) => JSON.stringify({ video, creative: {}, adParameters: '{}' });

test('an empty folder says what to do', async () => {
  expect(await inspect([], base, host({}))).toEqual({ tags: [], adJson: false, problems: ['Nothing in dist/export/ yet: export, then unzip the zip there.'] });
});

test('tags and ad.json, all good', async () => {
  const files = { 'ad.json': adJson('cafe.mp4'), 'cafe.mp4': '', 'overlay.html': '', 'vast/tag-1.xml': vast(base + 'overlay.html') };
  expect(await inspect(Object.keys(files), base, host(files))).toEqual({ tags: ['tag-1'], adJson: true, problems: [] });
});

test('no ad.json for an ad with no video of its own: its tags play, nothing to fix', async () => {
  const files = { 'README.txt': 'Cuelay export. Base URL: …', 'overlay.html': '', 'vast/tag-1.xml': vast(base + 'overlay.html') };
  expect(await inspect(Object.keys(files), base, host(files))).toEqual({ tags: ['tag-1'], adJson: false, problems: [] });
});

test('no ad.json because of a QR code: the README.txt line says so', async () => {
  const why = 'ad.json was not written: QR "Code" has no URL. Give the layer a click URL or the ad a click-through.';
  const files = { 'README.txt': `${why}\n\nCuelay export. Base URL: …`, 'overlay.html': '', 'vast/tag-1.xml': vast(base + 'overlay.html') };
  expect((await inspect(Object.keys(files), base, host(files))).problems).toEqual([why]);
});

test('a local video not copied, its name decoded', async () => {
  const files = { 'ad.json': adJson(encodeURIComponent('店 1.mp4')) };
  expect((await inspect(Object.keys(files), base, host(files))).problems).toEqual(["ad.json plays 店 1.mp4, which isn't in dist/export/: copy the video there."]);
});

test('an https video needs no copy', async () => {
  const files = { 'ad.json': adJson('https://cdn.example/v.mp4') };
  expect((await inspect(Object.keys(files), base, host(files))).problems).toEqual([]);
});

test('a tag exported for another Base URL', async () => {
  const files = { 'ad.json': adJson('https://cdn.example/v.mp4'), 'vast/tag-1.xml': vast('https://bucket.example/ad/overlay.html') };
  expect((await inspect(Object.keys(files), base, host(files))).problems)
    .toEqual(['vast/tag-1.xml was exported for https://bucket.example/ad/: export again with Base URL http://127.0.0.1:5173/export/.']);
});

test('a tag with no SIMID file is listed, no problem', async () => {
  const files = { 'ad.json': adJson('https://cdn.example/v.mp4'), 'vast/tag-1.xml': vast() };
  expect(await inspect(Object.keys(files), base, host(files))).toEqual({ tags: ['tag-1'], adJson: true, problems: [] });
});
