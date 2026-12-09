// What the demo found in dist/export/, and the usual mistakes, in plain words.

export type Found = { tags: string[]; adJson: boolean; problems: string[] };

const TAG = /^vast\/(.+)\.xml$/;

/** base: '<origin>/export/'. get: the text at a URL under base (fetch in the page). */
export async function inspect(files: string[], base: string, get: (url: string) => Promise<string>): Promise<Found> {
  if (!files.length) return { tags: [], adJson: false, problems: ['Nothing in dist/export/ yet: export, then unzip the zip there.'] };
  const tags = files.flatMap(f => TAG.exec(f)?.[1] ?? []);
  const adJson = files.includes('ad.json');
  const problems: string[] = [];
  if (!adJson) problems.push('No ad.json: the export left it out; its README.txt says why.');
  else {
    const { video } = JSON.parse(await get(base + 'ad.json')) as { video?: unknown };
    if (typeof video === 'string' && !/^https?:\/\//.test(video)) {
      const name = decodeURIComponent(video);
      if (!files.includes(name)) problems.push(`ad.json plays ${name}, which isn't in dist/export/: copy the video there.`);
    }
  }
  for (const id of tags) {
    const xml = new DOMParser().parseFromString(await get(`${base}vast/${id}.xml`), 'application/xml');
    // By tag and attribute, as src/vast/vast.ts reads a VAST.
    const overlay = [...xml.getElementsByTagName('InteractiveCreativeFile')]
      .find(f => f.getAttribute('apiFramework') === 'SIMID')?.textContent?.trim();
    if (overlay && !overlay.startsWith(base)) {
      problems.push(`vast/${id}.xml was exported for ${overlay.replace(/overlay\.html$/, '')}: export again with Base URL ${base}.`);
    }
  }
  return { tags, adJson, problems };
}
