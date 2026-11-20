import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { Plugin } from 'vite';

// Resolved from this file, not the working directory, so another project's Vite config can call cuelayPlugins().
const ROOT = fileURLToPath(new URL('./', import.meta.url));

// The commit the editor was built from, "-dirty" with uncommitted changes: the toolbar shows it, so a
// stale upload (an old editor exporting an old runtime) is obvious at a glance.
const BUILD = (() => {
  try {
    const git = (args: string) => execSync(`git ${args}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return git('rev-parse --short HEAD') + (git('status --porcelain') ? '-dirty' : '');
  } catch { return 'unknown'; }
})();

// `import js from 'virtual:<id>'`: `entry` as one minified IIFE (no chunks, no imports), for the export to
// inline into overlay.html (§6.2: one small bundle). Two of them: the runtime, and the QR encoder (a
// separate script so ads without a QR code do not carry it).
// Every exported overlay.html carries these bundles, so each starts with Cuelay's licence notice.
const notice = (what: string) => `/*! Cuelay ${what} | Apache License 2.0 | https://www.apache.org/licenses/LICENSE-2.0 */\n`;
const bundle = (id: string, entry: string, name: string, what: string, keepLegal = false): Plugin => ({
  name: id,
  resolveId: source => (source === `virtual:${id}` ? `\0${id}` : undefined),
  async load(loaded) {
    if (loaded !== `\0${id}`) return;
    const out = await build({
      configFile: false,
      logLevel: 'silent',
      // keepLegal (the QR bundle only): Rolldown's own minifier, told to keep the /*! ... */ licence notice
      // (Vite's minify: true drops it). The runtime keeps minify: true so its output is unchanged.
      build: {
        write: false,
        ...(keepLegal
          ? { minify: false, rolldownOptions: { output: { minify: { codegen: { legalComments: 'inline' as const } } } } }
          : { minify: true }),
        lib: { entry: ROOT + entry, formats: ['iife'], name },
      },
    });
    const chunks = (Array.isArray(out) ? out : [out]).flatMap(o => ('output' in o ? o.output : [])).filter(c => c.type === 'chunk');
    if (chunks.length !== 1) throw new Error(`${id} build gave ${chunks.length} chunks, want 1`);
    return `export default ${JSON.stringify(notice(what) + chunks[0].code)}`;
  },
});
/** What the editor's source needs from Vite: the `virtual:` bundles and `__BUILD__`. Add `...cuelayPlugins()` to a config that imports the editor. */
export const cuelayPlugins = (): Plugin[] => [
  { name: 'cuelay-build', config: () => ({ define: { __BUILD__: JSON.stringify(BUILD) } }) },
  bundle('cuelay-runtime', 'src/runtime/main.ts', 'cuelay', 'overlay runtime'),
  bundle('cuelay-qr', 'src/qr/main.ts', 'cuelayQrBundle', 'QR code drawing', true),
];

