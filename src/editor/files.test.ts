// @vitest-environment happy-dom
import { download } from './files';

test('download hands the browser a blob of the data, with its type', async () => {
  const blobs: Blob[] = [];
  const names: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { blobs.push(b as Blob); return 'blob:x'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  download('a.cuelay', '{"é":1}');
  download('a.zip', new Uint8Array([80, 75, 0, 255]), 'application/zip');
  expect(names).toEqual(['a.cuelay', 'a.zip']);
  expect(blobs.map(b => b.type)).toEqual(['application/json', 'application/zip']);
  expect(await blobs[0].text()).toBe('{"é":1}');
  expect([...new Uint8Array(await blobs[1].arrayBuffer())]).toEqual([80, 75, 0, 255]);
  vi.restoreAllMocks();
});
