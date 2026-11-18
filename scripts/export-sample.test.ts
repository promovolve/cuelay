// @vitest-environment jsdom
// Writes an exported bundle of the probe sample to dist/export/ for the IMA end-to-end run (plan 3, Task 7).
// Skipped unless CUELAY_EXPORT=<base URL>, e.g.
//   CUELAY_EXPORT=http://127.0.0.1:5173/export/ npx vitest run scripts/export-sample.test.ts
// CUELAY_ANSWERS=<answer link> sets the tag's answer link, e.g. http://127.0.0.1:5173/probe/px/answer?card={card}&choice={choice}
// Outside src/ (not typechecked): it needs node:fs, and the project carries no Node types.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { snapshot } from '../src/vast/snapshot';
import { checkTag } from '../src/vast/tag';
import { exportBundle } from '../src/export/export';
import { parseCreative } from '../src/creative/creative';

const base = import.meta.env.CUELAY_EXPORT;
const answers = import.meta.env.CUELAY_ANSWERS;
const PROBE = new URL(base ?? 'http://127.0.0.1:5173/export/').origin + '/probe/';

test.skipIf(!base)('export the probe sample', async () => {
  const fetchText = async (url: string) => {
    if (!url.startsWith(PROBE)) throw new Error(`not a probe file: ${url}`);
    return readFileSync(`probe/${url.slice(PROBE.length)}`, 'utf8').replaceAll('{{BASE}}', PROBE);
  };
  const snap = await snapshot({ url: `${PROBE}agency-wrapper.xml` }, { fetchText });
  const html = readFileSync('probe/overlay.html', 'utf8');
  const creative = parseCreative(JSON.parse(/<script type="application\/json" id="cuelay-creative">([\s\S]*?)<\/script>/.exec(html)![1]));
  console.log('checks', JSON.stringify(checkTag(snap, creative)));
  const bundle = exportBundle({ baseUrl: base, creative, tags: [{ id: 'sample', name: 'Probe sample', snapshot: snap, extraImpressions: [], ...(answers ? { answers } : {}) }], assets: new Map() });
  for (const [path, content] of bundle) {
    mkdirSync(dirname(`dist/export/${path}`), { recursive: true });
    writeFileSync(`dist/export/${path}`, content);
  }
  expect([...bundle.keys()].sort()).toEqual(['README.txt', 'overlay.html', 'vast/sample.xml']);
});
