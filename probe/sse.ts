// Server-sent events read through fetch, so the screen's token can travel in a header: EventSource can't send one.

/** The names of the complete events in `buffer` ('message' when unnamed; heartbeat comments are none), and the
 *  unfinished tail to prepend to the next chunk. */
export function parseSse(buffer: string): { events: string[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: string[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l && !l.startsWith(':'));
    if (!lines.length) continue;
    const name = lines.find(l => l.startsWith('event:'))?.slice(6).trim();
    events.push(name || 'message');
  }
  return { events, rest };
}

/** Reads an event stream to its end, handing each event's name to `onEvent`. Throws when nothing, not even a
 *  heartbeat, arrives for `idleMs`: a half-open connection after a network blip never ends on its own. */
export async function readSse(
  body: ReadableStream<Uint8Array<ArrayBuffer>>, idleMs: number, onEvent: (name: string) => Promise<void> | void,
): Promise<void> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '', silent = false, timer: ReturnType<typeof setTimeout> | undefined;
  try {
    for (;;) {
      timer = setTimeout(() => { silent = true; void reader.cancel(); }, idleMs);
      const { done, value } = await reader.read();
      clearTimeout(timer);
      if (silent) throw new Error(`no data for ${idleMs / 1000} s`);
      if (done) return;
      const parsed = parseSse(rest + value);
      rest = parsed.rest;
      for (const name of parsed.events) await onEvent(name);
    }
  } finally {
    clearTimeout(timer);
  }
}
