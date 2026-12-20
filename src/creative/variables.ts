// Text variables: `{name}` in a creative's strings, filled per tag from AdParameters. Always text, never markup.
import type { Content, Creative } from './creative';

/** A plain variable name: letters of any script (お知らせ), digits and _, not starting with a digit. */
export const NAME = /^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u;
const REF = /\{([\p{L}_][\p{L}\p{M}\p{N}_]*)\}/gu;

/** The content with `f` applied to every string a viewer reads. Content without text is returned as it is. */
function mapStrings(k: Content, f: (s: string) => string): Content {
  switch (k.kind) {
    case 'text':
    case 'marquee':
      return { ...k, text: f(k.text) };
    case 'card':
      return {
        ...k, question: f(k.question), choices: k.choices.map(f),
        ...(k.skip === undefined ? {} : { skip: f(k.skip) }), ...(k.thanks === undefined ? {} : { thanks: f(k.thanks) }),
      };
    default:
      return k;
  }
}

/** The variable names the creative's strings use: unique, sorted. */
export function usedVariables(c: Creative): string[] {
  const names = new Set<string>();
  for (const l of c.layers) mapStrings(l.content, s => { for (const m of s.matchAll(REF)) names.add(m[1]); return s; });
  return [...names].sort();
}

/** A new creative with each `{name}` replaced by its own value in `vars`, in one pass. A name without a value stays as written. */
export function fillVariables(c: Creative, vars: Record<string, string>): Creative {
  const fill = (s: string) => s.replace(REF, (whole, name: string) => (Object.hasOwn(vars, name) ? vars[name] : whole));
  return {
    ...c,
    layers: c.layers.map(l => {
      const content = mapStrings(l.content, fill);
      return content === l.content ? l : { ...l, content };
    }),
  };
}
