// The one state owner (§6.5). Every change goes through commit (a new undo step) or replace (amends
// the current step), so a gesture of many moves is one undo step.

export class Store<S> {
  private history: S[];
  private index = 0;
  private readonly subs = new Set<() => void>();
  /** Increments on every change; the app compares it with the version at the last save. */
  version = 0;

  /** `limit` is the number of undo steps kept. */
  constructor(initial: S, private readonly limit = 200) {
    this.history = [initial];
  }

  get state(): S { return this.history[this.index]; }
  get canUndo(): boolean { return this.index > 0; }
  get canRedo(): boolean { return this.index < this.history.length - 1; }

  commit(f: (s: S) => S): void {
    this.history = [...this.history.slice(Math.max(0, this.index + 1 - this.limit), this.index + 1), f(this.state)];
    this.index = this.history.length - 1;
    this.changed();
  }

  /** Amends the step made by the last commit. With no step to amend (none yet, or after an undo) it commits. */
  replace(f: (s: S) => S): void {
    if (!this.canUndo || this.canRedo) return this.commit(f);
    this.history[this.index] = f(this.state);
    this.changed();
  }

  undo(): void { if (this.canUndo) { this.index--; this.changed(); } }
  redo(): void { if (this.canRedo) { this.index++; this.changed(); } }

  /** A new history: after open or new. */
  reset(s: S): void {
    this.history = [s];
    this.index = 0;
    this.changed();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => { this.subs.delete(fn); };
  }

  private changed(): void {
    this.version++;
    for (const fn of [...this.subs]) fn();
  }
}
