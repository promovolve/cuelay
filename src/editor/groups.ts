// Groups (§6.1): layers that select, move and reorder together. Pure functions over the project, like
// actions.ts, which keeps the groups whole when layers are deleted, duplicated or reordered.
// ponytail: groups don't nest; give Group a `parent` if designers ask for nesting.
// ponytail: the timeline has one bar per layer and none per group; add group rows there if designers
// want to move a group in time.
import { hasPlace } from '../creative/bands';
import { contentsOf } from '../creative/boxes';
import type { Layer } from '../creative/creative';
import type { Group, Project } from '../project/project';
import { bindLayer, boxesFor, cardGroups, moveBlock, nextNumber, putInBox, withLayers } from './actions';
import { w } from './words';

export const groupOf = (p: Project, layerId: string): Group | undefined => p.groups.find(g => g.layers.includes(layerId));

/** The shrink a panel belongs to (its squeezeback); undefined for any other layer. */
export const panelOf = (l: Layer | undefined): string | undefined => (l?.band && 'event' in l.timing ? l.timing.event : undefined);

/** What a press on the canvas selects: a squeezeback's panels together (those its layout places), the layer's whole group, top first, or the layer alone. */
export function pressSelection(p: Project, layerId: string): string[] {
  const shrink = panelOf(p.creative.layers.find(l => l.id === layerId));
  if (shrink) return p.creative.layers.filter(l => panelOf(l) === shrink && hasPlace(p.creative, l)).map(l => l.id).reverse();
  const g = groupOf(p, layerId);
  return g ? p.creative.layers.filter(l => g.layers.includes(l.id)).map(l => l.id).reverse() : [layerId];
}

/** A Shift press or click on `ids` (a layer, or a group's layers): adds them, or removes them when all are selected already. */
export const toggleSelection = (selection: string[], ids: string[]): string[] =>
  ids.every(id => selection.includes(id)) ? selection.filter(id => !ids.includes(id)) : [...selection, ...ids.filter(id => !selection.includes(id))];

/** The group whose layers are exactly `ids`, in any order. */
export function wholeGroup(p: Project, ids: string[]): Group | undefined {
  const g = ids.length ? groupOf(p, ids[0]) : undefined;
  return g && g.layers.length === new Set(ids).size && ids.every(id => g.layers.includes(id)) ? g : undefined;
}

/** The topmost of `ids` stays where it is and the others move right below it, keeping their order. */
export function groupLayers(p: Project, picked: string[]): { project: Project; id: string } | { error: string } {
  const { layers } = p.creative;
  // A card is grouped whole: a box brings what is in it, and nothing in a box is grouped without it.
  if (layers.some(l => picked.includes(l.id) && l.inBox && !picked.includes(l.inBox))) return { error: w("What is in a box can't be grouped without its box.") };
  const ids = [...picked, ...layers.filter(l => l.inBox && picked.includes(l.inBox) && !picked.includes(l.id)).map(l => l.id)];
  const members = layers.filter(l => ids.includes(l.id) && !l.band); // a squeezeback's bands stay under everything: never in a group
  if (members.length < 2) return { error: w('Select two or more layers to group.') };
  // They stay at the bottom, under every other layer, so a group of them can't be one run with others.
  if (members.some(l => l.throughL) && members.some(l => !l.throughL)) return { error: w('A layer seen through the L can only be grouped with others seen through it.') };
  if (members.some(l => groupOf(p, l.id))) return { error: w("A layer in a group can't be grouped again: groups don't nest.") };
  const rest = layers.filter(l => !ids.includes(l.id));
  const below = layers.indexOf(members[members.length - 1]) - (members.length - 1); // layers under the block
  const n = nextNumber(p.groups);
  const group: Group = { id: `group-${n}`, name: w('Group {n}', { n }), layers: members.map(l => l.id) };
  return {
    project: { ...withLayers(p, [...rest.slice(0, below), ...members, ...rest.slice(below)]), groups: [...p.groups, group] },
    id: group.id,
  };
}

/** The layers stay where they are. */
export function ungroup(p: Project, groupId: string): Project {
  return { ...p, groups: p.groups.filter(g => g.id !== groupId) };
}

export function renameGroup(p: Project, groupId: string, name: string): Project {
  return name.trim() ? { ...p, groups: p.groups.map(g => (g.id === groupId ? { ...g, name } : g)) } : p;
}

/** A row of the layers panel. */
export type Row = { layer: string } | { group: string };

/**
 * Moves `source` to just above or below `target`, as the layers panel shows them (above = towards the viewer).
 * A group row moves its whole group and lands beside the target's group, never inside it. A layer row leaves
 * its group and joins the target layer's group, or the target group when dropped on the lower half of its row.
 * `in` (on a box's row) or beside a content row, a layer goes into that box, if a box can hold it; else it lands
 * beside the card. A content row dropped outside its card leaves it, keeping the box's timing.
 * Returns `p` itself when nothing would change.
 */
export function moveRow(p: Project, source: Row, target: Row, place: 'above' | 'below' | 'in'): Project {
  const { layers } = p.creative;
  const find = (r: Row) => ('layer' in r ? layers.find(l => l.id === r.layer) : undefined);
  const from = find(source), onto = find(target);
  const into = place === 'in' ? onto?.id : onto?.inBox;
  if (from && into && into !== from.inBox && boxesFor(p.creative, from).some(b => b.id === into)) {
    const r = putInBox(p, from.id, into);
    return 'error' in r ? p : moveRow(r.project, source, target, place === 'in' ? 'below' : place); // now among its contents
  }
  if (from?.inBox) {
    // Among its box's contents: onto a sibling's row, or under its box's row (their top).
    if (onto?.id === from.inBox && place !== 'above') [target, place] = [{ layer: contentsOf(layers, from.inBox).at(-1)!.id }, 'above'];
    else if (onto?.inBox !== from.inBox) {
      const out = bindLayer(p, from.id, 'event' in from.timing ? from.timing.event : null);
      return out.creative.layers.find(l => l.id === from.id)!.inBox ? p : moveRow(out, source, target, place);
    }
  } else if (onto?.inBox) {
    // Onto a content row, but not what a box can hold: it lands beside the card, under it from below its last row
    // (the card's rows are its box, then its contents top first), over it otherwise.
    place = place === 'below' && contentsOf(layers, onto.inBox)[0] === onto ? 'below' : 'above';
    target = { layer: onto.inBox };
  }
  const ids = layers.map(l => l.id);
  const rowLayers = (r: Row): string[] =>
    'group' in r ? (p.groups.find(g => g.id === r.group)?.layers ?? []) : ids.includes(r.layer) ? [r.layer] : [];
  const moving = rowLayers(source);
  const targetLayers = rowLayers(target);
  if (!moving.length || !targetLayers.length) return p;

  let anchor: string[]; // the rows the source lands next to
  let joins: Group | undefined; // the group a moved layer ends up in
  let up = place !== 'below';
  if ('group' in source) {
    anchor = 'layer' in target ? (groupOf(p, target.layer)?.layers ?? targetLayers) : targetLayers;
  } else if ('group' in target) {
    anchor = targetLayers;
    joins = place === 'below' ? groupOf(p, targetLayers[0]) : undefined;
    up = true; // either way it lands on top of the group's block; only the membership differs
  } else {
    anchor = targetLayers;
    joins = groupOf(p, target.layer);
  }
  const rest = layers.filter(l => !moving.includes(l.id));
  const left = anchor.filter(id => !moving.includes(id));
  if (!left.length || ('group' in source && left.length < anchor.length)) return p; // dropped on itself
  const where = left.map(id => rest.findIndex(l => l.id === id));
  const at = up ? Math.max(...where) + 1 : Math.min(...where);
  const moved = layers.filter(l => moving.includes(l.id));
  const next = [...rest.slice(0, at), ...moved, ...rest.slice(at)];

  const groups = 'group' in source ? p.groups : p.groups
    .map(g => {
      const kept = g.layers.filter(id => id !== source.layer);
      return { ...g, layers: g.id === joins?.id ? [...kept, source.layer] : kept };
    })
    .filter(g => g.layers.length);
  const key = (q: Project) => JSON.stringify([q.creative.layers.map(l => l.id), q.groups.map(g => [g.id, [...g.layers].sort()])]);
  const q = cardGroups({ ...withLayers(p, next), groups }); // a card's rows stay in its box's group
  return key(q) === key(p) ? p : q;
}

/** Past the layer or the whole group next to it. */
export function reorderGroup(p: Project, groupId: string, to: 'up' | 'down'): Project {
  const g = p.groups.find(x => x.id === groupId);
  return g ? moveBlock(p, g.layers[0], to) : p;
}
