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
