import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listExports } from './exports';

test('lists every file, nested, relative and sorted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'exports-'));
  mkdirSync(join(dir, 'vast'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'vast/tag-2.xml'), '');
  writeFileSync(join(dir, 'ad.json'), '');
  writeFileSync(join(dir, 'assets/a.ttf'), '');
  expect(listExports(dir)).toEqual(['ad.json', 'assets/a.ttf', 'vast/tag-2.xml']);
});

test('a missing folder lists nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'exports-'));
  expect(listExports(join(dir, 'nope'))).toEqual([]);
});
