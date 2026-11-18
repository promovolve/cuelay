import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

const ROOT = fileURLToPath(new URL('./', import.meta.url));

// The commit the editor was built from, "-dirty" with uncommitted changes: the toolbar shows it, so a
// stale upload (an old editor exporting an old runtime) is obvious at a glance.
const BUILD = (() => {
  try {
    const git = (args: string) => execSync(`git ${args}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return git('rev-parse --short HEAD') + (git('status --porcelain') ? '-dirty' : '');
  } catch { return 'unknown'; }
})();

// Every probe/*.xml is a VAST: vast.xml (capability probe), sample.xml (runtime sample).
const VASTS = readdirSync(ROOT + 'probe').filter(f => f.endsWith('.xml')).map(f => `probe/${f}`);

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
const bundles = (): Plugin[] => [
  bundle('cuelay-runtime', 'src/runtime/main.ts', 'cuelay', 'overlay runtime'),
  bundle('cuelay-qr', 'src/qr/main.ts', 'cuelayQrBundle', 'QR code drawing', true),
];

const TYPES: Record<string, string> = { '.xml': 'application/xml', '.html': 'text/html', '.txt': 'text/plain', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

// The credentialed CORS IMA's tag fetch needs (from imasdk.googleapis.com): echo the Origin.
function cors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (!origin) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Vary', 'Origin');
}

// Dev: serves the VAST with {{BASE}}/{{QUERY}} filled in and the CORS headers IMA needs when it
// fetches the tag itself (credentialed request from imasdk.googleapis.com).
// Build: ships the VAST unfilled; probe/host.ts fills it and hands it to IMA as adsResponse.
const probeVast = (): Plugin => ({
  name: 'probe-vast',
  configureServer(server) {
    // Plan 3 e2e: the exported bundle (dist/export/), served raw like a CDN would, logging the Origin
    // IMA sends; and the probe agency pixels, logged as "px <name> <query>".
    server.middlewares.use('/export/', (req, res) => {
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      console.log(`export ${path} origin=${req.headers.origin ?? '-'} ${req.method}`);
      cors(req, res);
      if (req.method === 'OPTIONS') return res.end();
      const file = resolve(ROOT, 'dist/export', '.' + path);
      if (!file.startsWith(ROOT + 'dist/export/') || !existsSync(file)) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
      res.end(readFileSync(file));
    });
    server.middlewares.use('/probe/px/', (req, res) => {
      console.log(`px ${req.url} origin=${req.headers.origin ?? '-'}`);
      res.statusCode = 204;
      res.end();
    });
    for (const VAST of VASTS) server.middlewares.use('/' + VAST, (req, res) => {
      cors(req, res);
      if (req.method === 'OPTIONS') return res.end();
      const proto = process.env.HTTP ? 'http' : 'https'; // HTTP/2 (https) has :authority, not Host
      const host = req.headers.host ?? req.headers[':authority'];
      const xml = readFileSync(ROOT + VAST, 'utf8')
        .replaceAll('{{BASE}}', `${proto}://${host}/probe/`)
        .replaceAll('{{QUERY}}', new URL(req.url ?? '/', 'http://x').search);
      res.setHeader('Content-Type', 'application/xml');
      res.end(xml);
    });
  },
  generateBundle() {
    for (const VAST of VASTS) this.emitFile({ type: 'asset', fileName: VAST, source: readFileSync(ROOT + VAST, 'utf8') });
  },
});

// HTTPS (self-signed) by default so phones on the LAN can load the probe;
// HTTP=1 serves plain http, which is enough for desktop on localhost.
// TLS_CERT and TLS_KEY (PEM paths, e.g. from mkcert) use that certificate instead, one a phone can trust.
const TLS = process.env.TLS_CERT && process.env.TLS_KEY
  ? { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }
  : undefined;
export default defineConfig({
  plugins: process.env.HTTP || TLS ? [probeVast(), ...bundles()] : [basicSsl(), probeVast(), ...bundles()],
  base: './', // the built probe works under any bucket prefix
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: { rollupOptions: { input: { probe: 'probe/index.html', creative: 'probe/creative.html', overlay: 'probe/overlay.html', shop: 'probe/shop.html', screen: 'probe/screen.html', editor: 'editor/index.html' } } },
  // CORS for the VAST is set by probeVast; Vite's own `*` would break IMA's credentialed fetch.
  server: { cors: false, ...(TLS && !process.env.HTTP ? { https: TLS } : {}) },
  // Tests run lit-html's development build (it checks templates); its one-line notice about that is noise.
  test: { environment: 'node', globals: true, onConsoleLog: log => !log.includes('Lit is in dev mode') },
});
