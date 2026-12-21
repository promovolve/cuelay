import { addLayer, addSqueezeback, bindLayer, putInBox, seeThroughL, setMemberScan } from './actions';
import { groupLayers, groupOf, moveRow, pressSelection, renameGroup, reorderGroup, ungroup, wholeGroup, type Row } from './groups';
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
    const refused = { error: 'Select two or more layers to group.' };
    expect(groupLayers(lettered('abc'), ['b'])).toEqual(refused);
    expect(groupLayers(lettered('abc'), [])).toEqual(refused);
    expect(groupLayers(lettered('abc'), ['b', 'zz'])).toEqual(refused);
  });

  test("groups don't nest", () => {
    expect(groupLayers(lettered('abcde', [cd]), ['c', 'e']))
      .toEqual({ error: "A layer in a group can't be grouped again: groups don't nest." });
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

describe('moveRow', () => {
  const G: Group = { id: 'g', name: 'G', layers: ['b', 'c'] };
  const p = lettered('abcde', [G]);
  /** Moves, checks the result survives a save, and gives its order and each group's layers in z-order. */
  const move = (q: Project, source: Row, target: Row, place: 'above' | 'below') => {
    const r = moveRow(q, source, target, place);
    expect(parseProject(serializeProject(r))).toEqual(r);
    const z = (ids: string[]) => r.creative.layers.map(l => l.id).filter(id => ids.includes(id)).join(' ');
    return { order: order(r), groups: Object.fromEntries(r.groups.map(g => [g.id, z(g.layers)])) };
  };

  test('a loose layer onto a loose layer', () => {
    expect(move(p, { layer: 'a' }, { layer: 'e' }, 'above')).toEqual({ order: 'b c d e a', groups: { g: 'b c' } });
  });
  test('onto a member joins its group', () => {
    expect(move(p, { layer: 'e' }, { layer: 'b' }, 'below')).toEqual({ order: 'a e b c d', groups: { g: 'e b c' } });
  });
  test('onto a group row, above: outside the group', () => {
    expect(move(p, { layer: 'a' }, { group: 'g' }, 'above')).toEqual({ order: 'b c a d e', groups: { g: 'b c' } });
  });
  test('onto a group row, below: into the group, at its top', () => {
    expect(move(p, { layer: 'e' }, { group: 'g' }, 'below')).toEqual({ order: 'a b c e d', groups: { g: 'b c e' } });
  });
  test('a member dragged out leaves its group', () => {
    expect(move(p, { layer: 'b' }, { layer: 'e' }, 'above')).toEqual({ order: 'a c d e b', groups: { g: 'c' } });
  });
  test('moving the last layer out removes the group', () => {
    const q = lettered('abcde', [G, { id: 'h', name: 'H', layers: ['d'] }]);
    expect(move(q, { layer: 'd' }, { layer: 'a' }, 'below')).toEqual({ order: 'd a b c e', groups: { g: 'b c' } });
  });
  test('a member moved inside its own group stays in it', () => {
    expect(move(p, { layer: 'b' }, { layer: 'c' }, 'above')).toEqual({ order: 'a c b d e', groups: { g: 'c b' } });
    expect(move(p, { layer: 'b' }, { group: 'g' }, 'below')).toEqual({ order: 'a c b d e', groups: { g: 'c b' } });
    expect(move(p, { layer: 'b' }, { group: 'g' }, 'above')).toEqual({ order: 'a c b d e', groups: { g: 'c' } });
  });
  test('a group row moves its whole block', () => {
    expect(move(p, { group: 'g' }, { layer: 'e' }, 'above')).toEqual({ order: 'a d e b c', groups: { g: 'b c' } });
  });
  test("a group onto another group's member lands beside that group", () => {
    const q = lettered('abcde', [G, { id: 'k', name: 'K', layers: ['d', 'e'] }]);
    expect(move(q, { group: 'g' }, { layer: 'd' }, 'below')).toEqual({ order: 'a b c d e', groups: { g: 'b c', k: 'd e' } });
    expect(move(q, { group: 'g' }, { layer: 'e' }, 'above')).toEqual({ order: 'a d e b c', groups: { g: 'b c', k: 'd e' } });
  });
  test('no-ops return the same project', () => {
    expect(moveRow(p, { layer: 'd' }, { layer: 'd' }, 'above')).toBe(p);
    expect(moveRow(p, { group: 'g' }, { layer: 'c' }, 'below')).toBe(p);
    expect(moveRow(p, { group: 'g' }, { group: 'g' }, 'above')).toBe(p);
    expect(moveRow(p, { layer: 'nope' }, { layer: 'd' }, 'above')).toBe(p);
    expect(moveRow(p, { layer: 'a' }, { group: 'nope' }, 'above')).toBe(p);
  });
});

describe('cards and groups', () => {
  /** a, box b holding c, d. */
  const withCard = (): Project => {
    const p = lettered('abcd');
    return deepFreeze({ ...p, creative: { ...p.creative, layers: p.creative.layers.map(l => (l.id === 'c' ? { ...l, inBox: 'b', content: { kind: 'text', text: 'x', style: { family: 'sans-serif', size: 16, weight: 400, color: '#fff', align: 'left', lineHeight: 1.2 } } } : l)) } });
  };
  test('grouping a box groups its contents with it', () => {
    const r = groupLayers(withCard(), ['b', 'd']);
    if ('error' in r) throw new Error(r.error);
    expect(r.project.groups[0].layers.sort()).toEqual(['b', 'c', 'd']);
  });
  test('a row goes into a box, out of it, and among what is in it; what a box cannot hold lands beside the card', () => {
    /** a, box b holding c and d, e: the rows, top first, are e, b, d, c, a. */
    const two = (groups: Group[] = []): Project => {
      const p = withCard();
      const c = p.creative.layers.find(l => l.id === 'c')!;
      return deepFreeze({ ...p, creative: { ...p.creative, layers: [...p.creative.layers.slice(0, 3), { ...c, id: 'd', name: 'd' }, { ...p.creative.layers[3], id: 'e', name: 'e' }] }, groups });
    };
    const p = two();
    /** The order, and what is in a box. */
    const where = (q: Project) => `${order(q)} | ${q.creative.layers.filter(l => l.inBox).map(l => `${l.id} in ${l.inBox}`).join(', ')}`;
    // a and e are boxes, which no box holds
    expect(order(moveRow(p, { layer: 'e' }, { layer: 'c' }, 'below'))).toBe('a e b c d'); // under the card's last row: under the card
    expect(order(moveRow(p, { layer: 'a' }, { layer: 'd' }, 'above'))).toBe('b c d a e'); // anywhere else on it: over the card
    expect(order(moveRow(p, { layer: 'a' }, { layer: 'c' }, 'above'))).toBe('b c d a e');
    // out, beside the row it was dropped on
    const out = moveRow(p, { layer: 'c' }, { layer: 'e' }, 'above');
    expect(where(out)).toBe('a b d e c | d in b');
    expect(where(moveRow(p, { layer: 'd' }, { layer: 'b' }, 'above'))).toBe('a b c d e | c in b');
    // in: on the box's row at its top, on a content row where it was dropped
    expect(where(moveRow(out, { layer: 'c' }, { layer: 'b' }, 'in'))).toBe('a b d c e | d in b, c in b');
    expect(where(moveRow(out, { layer: 'c' }, { layer: 'd' }, 'below'))).toBe('a b c d e | c in b, d in b');
    expect(where(moveRow(out, { layer: 'c' }, { layer: 'b' }, 'below'))).toBe('a c b d e | d in b'); // the box row's lower edge: beside it
    expect(where(moveRow(p, { layer: 'c' }, { layer: 'e' }, 'in'))).toBe('a b d e c | d in b, c in e'); // from one box to another
    expect(order(moveRow(p, { layer: 'd' }, { layer: 'c' }, 'below'))).toBe('a b d c e'); // a sibling: inside the card
    expect(order(moveRow(p, { layer: 'c' }, { layer: 'b' }, 'below'))).toBe('a b d c e'); // under its box's row: the top of the card
    expect(moveRow(p, { layer: 'd' }, { layer: 'b' }, 'below')).toBe(p); // there already
    const g = moveRow(two([{ id: 'g', name: 'G', layers: ['b', 'c', 'd'] }]), { layer: 'e' }, { layer: 'c' }, 'below');
    expect([order(g), [...g.groups[0].layers].sort().join(' ')]).toEqual(['a e b c d', 'b c d e']); // and into the card's group
  });
  test('a layer dragged out of a box shown with an event stays with the event', () => {
    let p = addLayer(addLayer(addLayer(emptyProject(), 'box').project, 'text').project, 'qr').project; // box-1, text-2, qr-3
    const boxed = putInBox(p, 'text-2', 'box-1');
    if ('error' in boxed) throw new Error(boxed.error);
    const scan = setMemberScan(boxed.project, 'qr-3', true);
    if ('error' in scan) throw new Error(scan.error);
    p = bindLayer(scan.project, 'box-1', scan.id);
    const text = moveRow(p, { layer: 'text-2' }, { layer: 'qr-3' }, 'above').creative.layers.find(l => l.id === 'text-2')!;
    expect([text.inBox, text.timing]).toEqual([undefined, { event: scan.id }]);
    expect(moveRow(p, { layer: 'qr-3' }, { layer: 'text-2' }, 'above').creative.layers.some(l => l.id === 'qr-3' && l.inBox)).toBe(false); // it would hide the code
  });
  test('what is in a box cannot be grouped apart from it', () => {
    expect(groupLayers(withCard(), ['c', 'd'])).toHaveProperty('error');
  });
});

describe('groups and the L', () => {
  const made = (): Project => {
    let p = addLayer(addLayer(addLayer(emptyProject(), 'text').project, 'box').project, 'text').project; // text-1, box-2, text-3
    const r = addSqueezeback(p, 5);
    if ('error' in r) throw new Error(r.error);
    return r.project;
  };
  const shrink = (p: Project) => p.creative.events.find(e => e.type === 'shrink')!.id;
  test('I4: a grouped layer seen through the L leaves its group', () => {
    const g = grouped(made(), ['box-2', 'text-3']);
    const q = seeThroughL(g, 'text-3', shrink(g));
    if ('error' in q) throw new Error(q.error);
    expect(q.groups.flatMap(x => x.layers)).not.toContain('text-3');
  });
  test('I4: a layer dragged onto a row of the other kind does not join its group', () => {
    const p = made();
    let q = seeThroughL(p, 'text-1', shrink(p)) as Project;
    q = seeThroughL(q, 'text-3', shrink(p)) as Project;
    q = grouped(q, ['text-1', 'text-3']);
    const r = moveRow(q, { layer: 'box-2' }, { layer: 'text-1' }, 'above');
    expect(r.groups.find(x => x.layers.includes('text-1'))!.layers).not.toContain('box-2');
  });
});
