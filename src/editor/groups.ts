// Groups (§6.1): layers that select, move and reorder together. Pure functions over the project, like
// actions.ts, which keeps the groups whole when layers are deleted, duplicated or reordered.
// ponytail: groups don't nest; give Group a `parent` if designers ask for nesting.
// ponytail: the timeline has one bar per layer and none per group; add group rows there if designers
// want to move a group in time.
import type { Group, Project } from '../project/project';
import { moveBlock, nextNumber } from './actions';

export const groupOf = (p: Project, layerId: string): Group | undefined => p.groups.find(g => g.layers.includes(layerId));

/** What a press on the canvas selects: the layer's whole group, top first, or the layer alone. */
export function pressSelection(p: Project, layerId: string): string[] {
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
export function groupLayers(p: Project, ids: string[]): { project: Project; id: string } | { error: string } {
  const { layers } = p.creative;
  const members = layers.filter(l => ids.includes(l.id));
  if (members.length < 2) return { error: 'Select two or more layers to group' };
  if (members.some(l => groupOf(p, l.id))) return { error: "A layer in a group can't be grouped again: groups don't nest" };
  const rest = layers.filter(l => !ids.includes(l.id));
  const below = layers.indexOf(members[members.length - 1]) - (members.length - 1); // layers under the block
  const n = nextNumber(p.groups);
  const group: Group = { id: `group-${n}`, name: `Group ${n}`, layers: members.map(l => l.id) };
  return {
    project: { ...p, creative: { ...p.creative, layers: [...rest.slice(0, below), ...members, ...rest.slice(below)] }, groups: [...p.groups, group] },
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

/** Past the layer or the whole group next to it. */
export function reorderGroup(p: Project, groupId: string, to: 'up' | 'down'): Project {
  const g = p.groups.find(x => x.id === groupId);
  return g ? moveBlock(p, g.layers[0], to) : p;
}
