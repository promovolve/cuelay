// What the demo found in dist/export/, and the usual mistakes, in plain words.

export type Found = { tags: string[]; adJson: boolean; problems: string[] };

const TAG = /^vast\/(.+)\.xml$/;
/** An export one folder down: Finder unzips a zip into a folder of its own. */
const NESTED = /^([^/]+)\/(?:ad\.json|vast\/)/;
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** base: '<origin>/export/'. get: the text at a URL under base (fetch in the page). */
export async function inspect(files: string[], base: string, get: (url: string) => Promise<string>): Promise<Found> {
  const tags = files.flatMap(f => TAG.exec(f)?.[1] ?? []);
  const adJson = files.includes('ad.json');
  if (!tags.length && !adJson) {
    const nested = files.map(f => NESTED.exec(f)?.[1]).find(Boolean);
    return { tags, adJson, problems: [nested
      ? `The export is in dist/export/${nested}/: move what is inside it up into dist/export/.`
      : 'Nothing in dist/export/ yet: export, then unzip the zip there.'] };
  }
  const problems: string[] = [];
  if (!adJson) {
    // Left out for an ad with no video of its own (its tags still play: nothing to fix), or for a QR code
    // with no URL, which the export's README.txt says in a line of its own.
    const readme = files.includes('README.txt') ? await get(base + 'README.txt').catch(() => '') : '';
    const line = readme.split('\n').find(l => l.startsWith('ad.json was not written'));
    if (line) problems.push(line);
  } else {
    try {
      const { video } = JSON.parse(await get(base + 'ad.json')) as { video?: unknown };
      if (typeof video === 'string' && !/^https?:\/\//.test(video)) {
        // NFC both sides: macOS may keep a kana name like ビデオ in the other form.
        const name = decodeURIComponent(video).normalize('NFC');
        if (!files.some(f => f.normalize('NFC') === name)) problems.push(`ad.json plays ${name}, which isn't in dist/export/: copy the video there.`);
      }
    } catch (e) {
      problems.push(`ad.json can't be read: ${why(e)}`);
    }
  }
  for (const id of tags) {
    let xml: Document;
    try {
      xml = new DOMParser().parseFromString(await get(`${base}vast/${id}.xml`), 'application/xml');
    } catch (e) {
      problems.push(`vast/${id}.xml can't be read: ${why(e)}`);
      continue;
    }
    // By tag and attribute, as src/vast/vast.ts reads a VAST.
    const overlay = [...xml.getElementsByTagName('InteractiveCreativeFile')]
      .find(f => f.getAttribute('apiFramework') === 'SIMID')?.textContent?.trim();
    if (overlay && !overlay.startsWith(base)) {
      problems.push(`vast/${id}.xml was exported for ${overlay.replace(/overlay\.html$/, '')}: export again with Base URL ${base}.`);
    }
  }
  return { tags, adJson, problems };
}
