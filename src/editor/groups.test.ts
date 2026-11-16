import { addLayer } from './actions';
import { groupLayers, groupOf, pressSelection, renameGroup, reorderGroup, ungroup, wholeGroup } from './groups';
import { emptyProject, parseProject, serializeProject, type Group, type Project } from '../project/project';

function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !ArrayBuffer.isView(v)) { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
}
/** A frozen project whose layers are named by the letters of `order`, bottom to top. */
function lettered(order: string, groups: Group[] = []): Project {
  const p = emptyProject();
  const box = addLayer(p, 'box').project.creative.layers[0];
  return deepFreeze({ ...p, creative: { ...p.creative, layers: [...order].map(id => ({ ...box, id, name: id })) }, groups });
}
const order = (p: Project) => p.creative.layers.map(l => l.id).join(' ');
const grouped = (p: Project, ids: string[]): Project => {
  const r = groupLayers(p, ids);
  if ('error' in r) throw new Error(r.error);
  return deepFreeze(r.project);
};
const cd: Group = { id: 'group-1', name: 'Group 1', layers: ['c', 'd'] };

describe('groupLayers', () => {
  test('grouping makes the members a block where the topmost was, in their order', () => {
    const r = groupLayers(lettered('abcde'), ['e', 'b']);
    if ('error' in r) throw new Error(r.error);
    expect(order(r.project)).toBe('a c d b e');
    expect(r.id).toBe('group-1');
    expect(r.project.groups).toEqual([{ id: 'group-1', name: 'Group 1', layers: ['b', 'e'] }]);
    expect(parseProject(serializeProject(r.project))).toEqual(r.project);
  });

  test('a block lands under its topmost layer, between other layers', () => {
    expect(order(grouped(lettered('abcde'), ['a', 'c', 'd']))).toBe('b a c d e');
  });

  test('grouping needs two layers', () => {
    const refused = { error: 'Select two or more layers to group' };
    expect(groupLayers(lettered('abc'), ['b'])).toEqual(refused);
    expect(groupLayers(lettered('abc'), [])).toEqual(refused);
    expect(groupLayers(lettered('abc'), ['b', 'zz'])).toEqual(refused);
  });

  test("groups don't nest", () => {
    expect(groupLayers(lettered('abcde', [cd]), ['c', 'e']))
      .toEqual({ error: "A layer in a group can't be grouped again: groups don't nest" });
  });

  test('ids keep counting', () => {
    const two = grouped(grouped(lettered('abcde'), ['a', 'b']), ['c', 'd']);
    expect(two.groups.map(g => g.id)).toEqual(['group-1', 'group-2']);
    const r = groupLayers(ungroup(two, 'group-1'), ['a', 'b']);
    expect(r).toMatchObject({ id: 'group-3', project: { groups: [{ id: 'group-2' }, { id: 'group-3', name: 'Group 3' }] } });
  });
});

test('ungroup leaves the layers where they are', () => {
  const p = lettered('abcde', [cd]);
  const q = ungroup(p, 'group-1');
  expect(order(q)).toBe('a b c d e');
  expect(q.creative).toBe(p.creative);
  expect(q.groups).toEqual([]);
});

test('renameGroup', () => {
  const p = lettered('abcde', [cd]);
  expect(renameGroup(p, 'group-1', 'Logo lockup').groups).toEqual([{ ...cd, name: 'Logo lockup' }]);
  expect(renameGroup(p, 'group-1', '')).toBe(p);
  expect(renameGroup(p, 'group-1', '  ')).toBe(p);
});

test('a group moves past its neighbour, layer or block', () => {
  const p = lettered('abcde', [cd]);
  expect(order(reorderGroup(p, 'group-1', 'up'))).toBe('a b e c d');
  expect(order(reorderGroup(p, 'group-1', 'down'))).toBe('a c d b e');
  const two = lettered('abcde', [cd, { id: 'group-2', name: 'Group 2', layers: ['a', 'b'] }]);
  expect(order(reorderGroup(two, 'group-1', 'down'))).toBe('c d a b e');
  expect(order(reorderGroup(two, 'group-2', 'up'))).toBe('c d a b e');
  expect(reorderGroup(two, 'group-2', 'down')).toBe(two);
  const top = lettered('abcd', [cd]);
  expect(reorderGroup(top, 'group-1', 'up')).toBe(top);
  expect(reorderGroup(top, 'nope', 'up')).toBe(top);
});

test('pressSelection gives the members of the group, top first, or the layer alone', () => {
  const p = lettered('abcde', [{ ...cd, layers: ['d', 'c'] }]);
  expect(pressSelection(p, 'c')).toEqual(['d', 'c']);
  expect(pressSelection(p, 'd')).toEqual(['d', 'c']);
  expect(pressSelection(p, 'a')).toEqual(['a']);
  expect(groupOf(p, 'c')?.id).toBe('group-1');
  expect(groupOf(p, 'a')).toBeUndefined();
});

test('wholeGroup matches exactly', () => {
  const p = lettered('abcde', [cd]);
  expect(wholeGroup(p, ['d', 'c'])).toBe(p.groups[0]);
  expect(wholeGroup(p, ['c'])).toBeUndefined();
  expect(wholeGroup(p, ['c', 'd', 'e'])).toBeUndefined();
  expect(wholeGroup(p, [])).toBeUndefined();
});
