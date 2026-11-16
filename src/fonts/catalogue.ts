// The curated fonts (§9): OFL variable fonts from https://github.com/google/fonts at commit
// cc39c4c2c304bc368c9b7c311ea2bcc6013299fe, committed in ./files with their licences.
// Editor only: nothing here may be imported from src/runtime.

/** `stack` is what a text style's `family` stores; `weights` is the font's wght axis. */
export type CuratedFont = { id: string; label: string; family: string; stack: string; weights: readonly [number, number]; sha256: string };

const font = (id: string, family: string, fallback: string, weights: readonly [number, number], sha256: string): CuratedFont =>
  ({ id, label: family, family, stack: `${JSON.stringify(family)}, ${fallback}`, weights, sha256 });

export const CURATED: readonly CuratedFont[] = [
  font('inter', 'Inter', 'system-ui, sans-serif', [100, 900], '29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031'),
  font('montserrat', 'Montserrat', 'system-ui, sans-serif', [100, 900], '0f7b311b2f3279e4eef9b2f968bcdbab6e28f4daeb1f049f4f278a902bcd82f7'),
  // Not Playfair Display: its licence reserves the font name, and a subset is a Modified Version that may not carry it.
  font('oswald', 'Oswald', '"Arial Narrow", sans-serif', [200, 700], '5b38c246e255a12f5712d640d56bcced0472466fc68983d2d0410ec0457c2817'),
  font('jetbrains-mono', 'JetBrains Mono', 'ui-monospace, monospace', [100, 800], '48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda'),
  font('noto-sans-jp', 'Noto Sans JP', '"Hiragino Sans", sans-serif', [100, 900], 'c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f'),
];

// Vite turns both into hashed assets of the editor's build.
export const fontFile = (f: CuratedFont): URL => new URL(`./files/${f.id}.ttf`, import.meta.url);
export const licenceFile = (f: CuratedFont): URL => new URL(`./files/${f.id}.OFL.txt`, import.meta.url);

export const curatedByStack = (stack: string): CuratedFont | undefined => CURATED.find(f => f.stack === stack);
