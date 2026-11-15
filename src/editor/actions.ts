// Every change the editor makes to a project: pure functions that return a new project and share
// what did not change (undo keeps the old one).
import type { Box, Content, Layer } from '../creative/creative';
import type { Project, ReferenceVideo } from '../project/project';

export const MIN_SIZE = 8;
const DUPLICATE_OFFSET = 16;

const withLayers = (p: Project, layers: Layer[]): Project => ({ ...p, creative: { ...p.creative, layers } });

/** One past the highest number any layer id ends with, so an id is never handed out twice. */
const nextNumber = (layers: Layer[]): number =>
  1 + Math.max(0, ...layers.map(l => Number(/-(\d+)$/.exec(l.id)?.[1] ?? 0)));

const DEFAULTS = {
  text: { name: 'Text', width: 240, height: 60 },
  box: { name: 'Box', width: 200, height: 120 },
  image: { name: 'Image', width: 200, height: 200 },
};

function newContent(kind: 'text' | 'box' | 'image', src: string): Content {
  switch (kind) {
    case 'box': return { kind };
    case 'text': return { kind, text: 'Text', style: { family: 'system-ui, sans-serif', size: 32, weight: 700, color: '#ffffff', align: 'center', lineHeight: 1.2 } };
    case 'image': return { kind, src, fit: 'contain' };
  }
}

/** A new layer on top, centred in the frame, shown for the whole video. */
export function addLayer(p: Project, kind: 'text' | 'box' | 'image', o: { src?: string; width?: number; height?: number } = {}): { project: Project; id: string } {
  const { frame, duration, layers } = p.creative;
  const n = nextNumber(layers);
  const d = DEFAULTS[kind];
  const width = Math.max(MIN_SIZE, Math.round(o.width ?? d.width));
  const height = Math.max(MIN_SIZE, Math.round(o.height ?? d.height));
  const layer: Layer = {
    id: `${kind}-${n}`, name: `${d.name} ${n}`,
    box: { x: Math.round((frame.width - width) / 2), y: Math.round((frame.height - height) / 2), width, height, h: 'start', v: 'start' },
    timing: { in: 0, out: duration }, enter: 'fade', exit: 'fade',
    style: kind === 'box' ? { fill: '#2563eb', radius: 8 } : {},
    content: newContent(kind, o.src ?? ''),
  };
  return { project: withLayers(p, [...layers, layer]), id: layer.id };
}

export function updateLayer(p: Project, id: string, f: (l: Layer) => Layer): Project {
  return withLayers(p, p.creative.layers.map(l => (l.id === id ? f(l) : l)));
}

/** Whole pixels, and never smaller than MIN_SIZE. */
export function setBox(p: Project, id: string, box: Partial<Box>): Project {
  return updateLayer(p, id, l => {
    const b = { ...l.box, ...box };
    return { ...l, box: { ...b, x: Math.round(b.x), y: Math.round(b.y), width: Math.max(MIN_SIZE, Math.round(b.width)), height: Math.max(MIN_SIZE, Math.round(b.height)) } };
  });
}

export function moveLayers(p: Project, ids: string[], dx: number, dy: number): Project {
  return withLayers(p, p.creative.layers.map(l =>
    ids.includes(l.id) ? { ...l, box: { ...l.box, x: Math.round(l.box.x + dx), y: Math.round(l.box.y + dy) } } : l));
}

export function deleteLayers(p: Project, ids: string[]): Project {
  return withLayers(p, p.creative.layers.filter(l => !ids.includes(l.id)));
}

/** Each copy sits right above its source, offset so it can be seen. */
export function duplicateLayers(p: Project, ids: string[]): { project: Project; ids: string[] } {
  let n = nextNumber(p.creative.layers);
  const made: string[] = [];
  const layers = p.creative.layers.flatMap(l => {
    if (!ids.includes(l.id)) return [l];
    const id = `${l.content.kind}-${n++}`;
    made.push(id);
    return [l, { ...l, id, name: `${l.name} copy`, box: { ...l.box, x: l.box.x + DUPLICATE_OFFSET, y: l.box.y + DUPLICATE_OFFSET } }];
  });
  return { project: withLayers(p, layers), ids: made };
}

/** Layers are bottom-to-top: `up` is towards the viewer. */
export function reorder(p: Project, id: string, to: 'up' | 'down' | 'top' | 'bottom'): Project {
  const layers = p.creative.layers;
  const from = layers.findIndex(l => l.id === id);
  if (from < 0) return p;
  const last = layers.length - 1;
  const target = { up: Math.min(from + 1, last), down: Math.max(from - 1, 0), top: last, bottom: 0 }[to];
  if (target === from) return p;
  const rest = layers.filter(l => l.id !== id);
  return withLayers(p, [...rest.slice(0, target), layers[from], ...rest.slice(target)]);
}

/** The creative is designed against this video: it takes its frame and duration, and no layer outlasts it. */
export function setReference(p: Project, r: ReferenceVideo): Project {
  const layers = p.creative.layers.map(l => {
    if (!('out' in l.timing) || l.timing.out <= r.duration) return l;
    // A layer that started after the new end keeps a last 0.1 s rather than an empty window.
    return { ...l, timing: { in: Math.max(0, Math.min(l.timing.in, r.duration - 0.1)), out: r.duration } };
  });
  return { ...p, reference: r, creative: { ...p.creative, frame: { width: r.width, height: r.height }, duration: r.duration, layers } };
}

export function addAsset(p: Project, path: string, bytes: Uint8Array): Project {
  return { ...p, assets: { ...p.assets, [path]: bytes } };
}
