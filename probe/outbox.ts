// Play events a screen has raised and not yet had confirmed. Kept in storage so a reload or an outage loses none.
export type Wire = { play?: string; booking?: string; loop?: string; event: string; position?: number; reason?: string; at: number };

export class Outbox {
  private list: Wire[];
  constructor(private store: { get(): string | null; set(v: string): void }, private cap = 20_000) {
    try { const v = JSON.parse(store.get() ?? '[]'); this.list = Array.isArray(v) ? v : []; } catch { this.list = []; }
  }
  private save(): void {
    try { this.store.set(JSON.stringify(this.list)); } catch { /* storage full or private: memory still holds them */ }
  }
  add(e: Wire): void {
    this.list.push(e);
    if (this.list.length > this.cap) this.list.splice(0, this.list.length - this.cap);
    this.save();
  }
  /** The oldest `max` events, each with its age in whole seconds at `now`. Nothing leaves until confirmed. */
  batch(max: number, now: number): (Omit<Wire, 'at'> & { age: number })[] {
    return this.list.slice(0, max).map(({ at, ...e }) => ({ ...e, age: Math.max(0, Math.round((now - at) / 1000)) }));
  }
  confirm(n: number): void { this.list.splice(0, n); this.save(); }
  clear(): void { this.list = []; this.save(); }
}

export type LoopState = { id: string; key: string } | undefined;

/** An ad start: the list's first ad opens a loop, and closes the previous one if it ran the same list through. */
export function nextLoop(state: LoopState, key: string, isFirst: boolean, newId: () => string):
  { state: LoopState; events: { event: 'loop_start' | 'loop_end'; loop: string }[] } {
  if (!isFirst) return { state, events: [] };
  const events: { event: 'loop_start' | 'loop_end'; loop: string }[] = [];
  if (state && state.key === key) events.push({ event: 'loop_end', loop: state.id });
  const id = newId();
  events.push({ event: 'loop_start', loop: id });
  return { state: { id, key }, events };
}

/** What the player raised: an attempt may open a loop first, and goes out with that loop's id like any other event. */
export function record(box: Outbox, state: LoopState, key: string, isFirst: boolean,
  d: { play: string; booking?: string; event: string; position?: number; reason?: string }, at: number, newId: () => string): LoopState {
  let next = state;
  if (d.event === 'attempt') {
    const r = nextLoop(state, key, isFirst, newId);
    next = r.state;
    for (const l of r.events) box.add({ ...l, at });
  }
  box.add({ play: d.play, booking: d.booking, event: d.event, position: d.position, reason: d.reason, loop: next?.id, at });
  return next;
}
