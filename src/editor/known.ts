// The project files this browser saved, by sha-256 of their exact text: opening one of them skips the review (§6.4).
// ponytail: a per-browser list. A file saved on another machine is reviewed once, which is the safe side.

const KEY = 'cuelay.saved';
const KEEP = 100;

/** Hex sha-256 of the UTF-8 text. */
export async function fileHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Storage that is missing, blocked or corrupt knows no file: everything is then reviewed, and saving still works. */
export function knownFiles(storage?: Pick<Storage, 'getItem' | 'setItem'>): { has(hash: string): boolean; add(hash: string): void } {
  const read = (): string[] => {
    try {
      const v: unknown = JSON.parse((storage ?? localStorage).getItem(KEY) ?? '[]');
      return Array.isArray(v) ? v.filter(h => typeof h === 'string') : [];
    } catch { return []; }
  };
  return {
    has: hash => read().includes(hash),
    add(hash) {
      const next = [...read().filter(h => h !== hash), hash].slice(-KEEP);
      try { (storage ?? localStorage).setItem(KEY, JSON.stringify(next)); } catch { /* blocked or full: the file is reviewed next time */ }
    },
  };
}
