// A real unzip reads what src/export/zip.ts writes. Skipped when `unzip` is not on PATH.
// Outside src/ (not typechecked): it needs node:fs and a child process, and the project carries no Node types.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zip } from '../src/export/zip';

let hasUnzip = true;
try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); } catch { hasUnzip = false; }

test.skipIf(!hasUnzip)('unzip -t accepts it', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cuelay-zip-')), 'export.zip');
  writeFileSync(file, zip(new Map<string, string | Uint8Array>([
    ['overlay.html', '<p>é</p>'], ['vast/tag-1.xml', '<VAST/>'], ['assets/ロゴ.png', new Uint8Array([0, 255, 7])], ['README.txt', ''],
  ])));
  const out = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
  expect(out).toContain('No errors detected');
  expect(out).toContain('vast/tag-1.xml');
});
