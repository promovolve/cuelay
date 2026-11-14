import html from '../../probe/overlay.html?raw';
import { parseCreative } from '../creative/creative';

test('probe sample creative parses', () => {
  const json = /<script type="application\/json" id="cuelay-creative">([\s\S]*?)<\/script>/.exec(html)?.[1];
  expect(json).toBeDefined();
  const c = parseCreative(JSON.parse(json!));
  expect(c.events.map(e => e.type)).toEqual(['shrink', 'pause', 'mute', 'fullscreen', 'extend']);
  expect(c.layers.map(l => l.id)).toEqual(['logo', 'side', 'c1', 'muted', 'fs', 'cta', 'thanks']);
});
