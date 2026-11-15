// Asset bytes ↔ the base64 strings a project file holds.

export function toBase64(b: Uint8Array): string {
  let s = '';
  // In chunks: String.fromCharCode(...b) overflows the stack on a large image.
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Strict: padded, no whitespace (atob alone lets both through). Throws on anything else. */
export function fromBase64(s: string): Uint8Array {
  if (s.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('not base64');
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
