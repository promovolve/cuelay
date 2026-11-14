import type { Creative } from './creative';

/** A valid 640×360, 30 s creative with one text layer `t1` shown 1–2 s. A fresh object per call. */
export function fixture(over: Partial<Creative> = {}): Creative {
  return {
    version: 1,
    frame: { width: 640, height: 360 },
    duration: 30,
    fonts: [],
    layers: [{
      id: 't1',
      name: 'Title',
      box: { x: 40, y: 20, width: 160, height: 40, h: 'start', v: 'start' },
      timing: { in: 1, out: 2 },
      enter: 'fade',
      exit: 'fade',
      style: {},
      content: {
        kind: 'text', text: 'Hello',
        style: { family: 'sans-serif', size: 24, weight: 700, color: '#fff', align: 'left', lineHeight: 1.2 },
      },
    }],
    events: [],
    ...over,
  };
}
