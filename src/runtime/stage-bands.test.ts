// @vitest-environment jsdom
// Container units (cqw/cqh) survive jsdom's style parser; happy-dom (stage.test.ts) drops them.
import { Stage } from './stage';
import { fixture } from '../creative/fixture';
import type { Layer } from '../creative/creative';

test('a band is laid out at the final size in container units, no px sizes', () => {
  const band = (id: string, piece: 'vertical' | 'horizontal' | 'corner'): Layer => ({
    ...fixture().layers[0], id, band: piece, timing: { event: 'shrink-1' },
  });
  const c = fixture({ events: [{ id: 'shrink-1', type: 'shrink', at: 1, duration: 4, scale: 0.6, corner: 'top-left', layout: 'corner', fallback: 'skip' }] });
  c.frame = { width: 1000, height: 500 };
  c.layers = [band('v', 'vertical'), band('h', 'horizontal'), band('c', 'corner')];
  const root = document.body.appendChild(document.createElement('div'));
  new Stage(c, root);
  const inner = (id: string) => root.querySelector<HTMLElement>(`[data-layer="${id}"] .cuelay-inner`)!;
  const size = (id: string) => [inner(id).style.getPropertyValue('width'), inner(id).style.getPropertyValue('height')];
  expect(size('v')).toEqual(['40cqw', '60cqh']);
  expect(size('h')).toEqual(['60cqw', '40cqh']);
  expect(size('c')).toEqual(['40cqw', '40cqh']);
  for (const id of ['v', 'h', 'c']) for (const e of [root.querySelector<HTMLElement>(`[data-layer="${id}"]`)!, inner(id)])
    for (const p of ['left', 'top', 'right', 'bottom', 'width', 'height'])
      expect(e.style.getPropertyValue(p)).not.toMatch(/(?<!^0)px$/);
});
