import { handles } from './sw-route';

const O = 'https://endcapt.example';
const at = (path: string, origin = O) => new URL(path, origin);

test('the worker answers the screen page and its files', () => {
  expect(handles(at('/screen'), O)).toBe(true);
  expect(handles(at('/static/design/screen.js'), O)).toBe(true);
  expect(handles(at('/static/design/assets/main-abc.js'), O)).toBe(true);
});

test('never the screen’s calls, other pages, or another site', () => {
  for (const p of ['/screen/state', '/screen/events', '/screen/plays', '/screen/offline', '/screen/pair', '/slots/x', '/screen-sw.js'])
    expect(handles(at(p), O)).toBe(false);
  expect(handles(at('/screen', 'https://other.example'), O)).toBe(false);
});
