import { Store } from './store';

const inc = (n: number) => n + 1;

test('commit / undo / redo', () => {
  const s = new Store(0);
  expect([s.canUndo, s.canRedo]).toEqual([false, false]);
  s.commit(inc);
  s.commit(inc);
  expect(s.state).toBe(2);
  s.undo();
  expect(s.state).toBe(1);
  expect([s.canUndo, s.canRedo]).toEqual([true, true]);
  s.redo();
  expect(s.state).toBe(2);
  expect(s.canRedo).toBe(false);
  s.redo(); // nothing to redo
  s.undo(); s.undo(); s.undo(); // one more than there is
  expect(s.state).toBe(0);
});

test('replace amends the current step', () => {
  const s = new Store(0);
  s.commit(inc);
  for (let i = 0; i < 50; i++) s.replace(inc);
  expect(s.state).toBe(51);
  s.undo();
  expect(s.state).toBe(0);
  expect(s.canUndo).toBe(false);
  s.redo();
  expect(s.state).toBe(51);
});

test('replace with no step yet acts as commit', () => {
  const s = new Store(0);
  s.replace(inc);
  expect(s.canUndo).toBe(true);
  s.undo();
  expect(s.state).toBe(0);
});

test('replace after an undo starts a new step instead of amending an older one', () => {
  const s = new Store(0);
  s.commit(inc);
  s.commit(inc);
  s.undo();
  s.replace(() => 10);
  expect(s.canRedo).toBe(false);
  s.undo();
  expect(s.state).toBe(1);
});

test('commit after undo drops redo', () => {
  const s = new Store(0);
  s.commit(inc);
  s.commit(inc);
  s.undo();
  s.commit(() => 10);
  expect(s.canRedo).toBe(false);
  s.redo();
  expect(s.state).toBe(10);
  s.undo();
  expect(s.state).toBe(1);
});

test('limit', () => {
  const s = new Store(0, 3);
  for (let i = 0; i < 5; i++) s.commit(inc);
  let undone = 0;
  while (s.canUndo) { s.undo(); undone++; }
  expect(undone).toBe(3);
  expect(s.state).toBe(2);
});

test('reset clears history', () => {
  const s = new Store(0);
  s.commit(inc);
  s.undo();
  s.reset(7);
  expect(s.state).toBe(7);
  expect([s.canUndo, s.canRedo]).toEqual([false, false]);
});

test('subscribe fires per change and unsubscribes', () => {
  const s = new Store(0);
  let calls = 0;
  const off = s.subscribe(() => { calls++; });
  s.commit(inc); s.replace(inc); s.undo(); s.redo(); s.reset(0);
  expect(calls).toBe(5);
  s.undo(); // nothing to undo: no change, no call
  expect(calls).toBe(5);
  off();
  s.commit(inc);
  expect(calls).toBe(5);
});

test('version increments on every change', () => {
  const s = new Store(0);
  const v0 = s.version;
  s.commit(inc); s.replace(inc); s.undo(); s.redo();
  expect(s.version).toBe(v0 + 4);
  s.reset(0);
  expect(s.version).toBe(v0 + 5);
  s.redo();
  expect(s.version).toBe(v0 + 5);
});
