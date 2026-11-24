// What the player announces about a playback, as `cuelay-play` events. Generic: the host decides what to do with them.
export type PlayEventName = 'attempt' | 'impression' | 'view' | 'q25' | 'q50' | 'q75' | 'progress' | 'complete' | 'error';
export type PlayEvent = { play: string; booking?: string; index?: number; event: PlayEventName; position?: number; reason?: 'file' | 'playback' };

/** A v4 UUID from getRandomValues: crypto.randomUUID needs a secure context, and a LAN page over http isn't one. */
export function newPlayId(random: (a: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = a => crypto.getRandomValues(a)): string {
  const b = random(new Uint8Array(new ArrayBuffer(16)));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A media error's code: 3 (decode) and 4 (unsupported) are the file's fault; anything else is playback. */
export const errorReason = (code: number | undefined): 'file' | 'playback' => (code === 3 || code === 4 ? 'file' : 'playback');

/** The quartiles passed moving from `from` to `to` seconds of a video `duration` long (a jump may pass several). */
export function crossed(from: number, to: number, duration: number): ('q25' | 'q50' | 'q75')[] {
  if (!(duration > 0)) return [];
  return ([['q25', 0.25], ['q50', 0.5], ['q75', 0.75]] as const)
    .filter(([, f]) => from < duration * f && to >= duration * f).map(([q]) => q);
}
