// @vitest-environment happy-dom
import { fileHash, knownFiles } from './known';

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } };
}

test('a saved hash is known after a reload', () => {
  const mem = memory();
  expect(knownFiles(mem).has('a')).toBe(false);
  knownFiles(mem).add('a');
  expect(knownFiles(mem).has('a')).toBe(true);
  expect(knownFiles(mem).has('b')).toBe(false);
});

test('only the newest 100 are kept', () => {
  const k = knownFiles(memory());
  for (let i = 0; i <= 100; i++) k.add(`h${i}`);
  expect(k.has('h0')).toBe(false);
  expect(k.has('h1')).toBe(true);
  expect(k.has('h100')).toBe(true);
});

test('saving a known file again keeps it newest', () => {
  const k = knownFiles(memory());
  k.add('first');
  for (let i = 0; i < 99; i++) k.add(`h${i}`);
  k.add('first');
  k.add('one-more');
  expect(k.has('first')).toBe(true);
  expect(k.has('h0')).toBe(false);
});

test('storage that throws knows nothing and keeps working', () => {
  const boom = () => { throw new Error('blocked'); };
  const k = knownFiles({ getItem: boom, setItem: boom });
  expect(k.has('a')).toBe(false);
  expect(() => k.add('a')).not.toThrow();
  expect(k.has('a')).toBe(false);
});

test.each(['{', '{"a":1}', '[1,"a"]', 'null'])('a corrupt entry %s is ignored', raw => {
  const mem = memory();
  mem.setItem('cuelay.saved', raw);
  const k = knownFiles(mem);
  expect(k.has('1')).toBe(false);
  k.add('b');
  expect(k.has('b')).toBe(true);
});

test('the default is localStorage, under cuelay.saved', () => {
  // Stubbed: Node's own global localStorage shadows happy-dom's and is undefined without --localstorage-file.
  const mem = memory();
  vi.stubGlobal('localStorage', mem);
  knownFiles().add('x');
  expect(JSON.parse(mem.getItem('cuelay.saved')!)).toEqual(['x']);
  expect(knownFiles().has('x')).toBe(true);
  vi.unstubAllGlobals();
});

test('fileHash is the sha-256 of the text', async () => {
  expect(await fileHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
