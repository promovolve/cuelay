// The editor's words: English as written here; a host may give its own word for each, keyed by the English.
let words: Record<string, string> = {};

export function setWords(w: Record<string, string> = {}): void {
  words = w;
}

/** The host's word for `en` (else `en`), with `{name}` filled from `vars`; a name not in `vars` stays as written. */
export function w(en: string, vars?: Record<string, string | number>): string {
  const s = Object.hasOwn(words, en) ? words[en] : en;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s;
}
