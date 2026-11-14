import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

const VAST = 'probe/vast.xml';

// Dev: serves the VAST with {{BASE}}/{{QUERY}} filled in and the CORS headers IMA needs when it
// fetches the tag itself (credentialed request from imasdk.googleapis.com).
// Build: ships the VAST unfilled; probe/host.ts fills it and hands it to IMA as adsResponse.
const probeVast = (): Plugin => ({
  name: 'probe-vast',
  configureServer(server) {
    server.middlewares.use('/' + VAST, (req, res) => {
      const origin = req.headers.origin;
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') return res.end();
      const proto = process.env.HTTP ? 'http' : 'https'; // HTTP/2 (https) has :authority, not Host
      const host = req.headers.host ?? req.headers[':authority'];
      const xml = readFileSync(VAST, 'utf8')
        .replaceAll('{{BASE}}', `${proto}://${host}/probe/`)
        .replaceAll('{{QUERY}}', new URL(req.url ?? '/', 'http://x').search);
      res.setHeader('Content-Type', 'application/xml');
      res.end(xml);
    });
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: VAST, source: readFileSync(VAST, 'utf8') });
  },
});

// HTTPS (self-signed) by default so phones on the LAN can load the probe;
// HTTP=1 serves plain http, which is enough for desktop on localhost.
export default defineConfig({
  plugins: process.env.HTTP ? [probeVast()] : [basicSsl(), probeVast()],
  base: './', // the built probe works under any bucket prefix
  build: { rollupOptions: { input: { probe: 'probe/index.html', creative: 'probe/creative.html' } } },
  // CORS for the VAST is set by probeVast; Vite's own `*` would break IMA's credentialed fetch.
  server: { cors: false },
  test: { environment: 'node', globals: true },
});
