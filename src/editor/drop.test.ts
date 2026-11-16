// @vitest-environment happy-dom
import { mountDrop } from './drop';

let target: HTMLElement;
let child: HTMLElement;
let got: { files: File[]; at: { clientX: number; clientY: number } }[];
let cleanup: () => void;

beforeEach(() => {
  target = document.body.appendChild(document.createElement('div'));
  child = target.appendChild(document.createElement('span'));
  got = [];
  cleanup = mountDrop(target, (files, at) => { got.push({ files, at }); });
});
afterEach(() => { cleanup(); target.remove(); });

const png = new File([new Uint8Array([1])], 'logo.png', { type: 'image/png' });
function fire(type: string, el: EventTarget, o: { types?: string[]; files?: File[]; clientX?: number; clientY?: number } = {}) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const data = { types: o.types ?? ['Files'], files: o.files ?? [], dropEffect: 'none' };
  Object.defineProperties(e, { dataTransfer: { value: data }, clientX: { value: o.clientX ?? 0 }, clientY: { value: o.clientY ?? 0 } });
  el.dispatchEvent(e);
  return { prevented: e.defaultPrevented, data };
}
const dropping = () => target.hasAttribute('data-dropping');

test('a file drop on the target hands over the files and where they landed', () => {
  fire('dragenter', target);
  expect(dropping()).toBe(true);
  const over = fire('dragover', child);
  expect(over.prevented).toBe(true);
  expect(over.data.dropEffect).toBe('copy');
  const drop = fire('drop', child, { files: [png], clientX: 40, clientY: 30 });
  expect(drop.prevented).toBe(true);
  expect(got).toEqual([{ files: [png], at: { clientX: 40, clientY: 30 } }]);
  expect(dropping()).toBe(false);
  fire('dragenter', target);
  fire('dragleave', target);
  expect(dropping()).toBe(false); // the count started again from 0
});

test('the outline stays while the pointer crosses children', () => {
  fire('dragenter', target);
  fire('dragenter', child);
  fire('dragleave', target);
  expect(dropping()).toBe(true);
  fire('dragleave', child);
  expect(dropping()).toBe(false);
});

test('a drag without files is ignored', () => {
  const text = { types: ['text/plain'] };
  fire('dragenter', target, text);
  expect(dropping()).toBe(false);
  expect(fire('dragover', target, text).prevented).toBe(false);
  expect(fire('drop', target, { ...text, files: [png] }).prevented).toBe(false);
  expect(fire('dragover', document.body, text).prevented).toBe(false);
  expect(got).toEqual([]);
});

test('a file dropped anywhere else on the page is not opened by the browser', () => {
  const over = fire('dragover', document.body);
  expect(over.prevented).toBe(true);
  expect(over.data.dropEffect).toBe('none');
  expect(fire('drop', document.body, { files: [png] }).prevented).toBe(true);
  expect(got).toEqual([]);
});

test('cleanup removes every listener', () => {
  cleanup();
  fire('dragenter', target);
  expect(dropping()).toBe(false);
  expect(fire('dragover', target).prevented).toBe(false);
  expect(fire('drop', document.body, { files: [png] }).prevented).toBe(false);
  expect(got).toEqual([]);
  cleanup = () => {};
});
