import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Serves probe/vast.xml with {{ORIGIN}} filled in and the CORS headers IMA needs
// when it fetches the tag itself (credentialed request from imasdk.googleapis.com).
const probeVast = (): Plugin => ({
  name: 'probe-vast',
  configureServer(server) {
    server.middlewares.use('/probe/vast.xml', (req, res) => {
      const origin = req.headers.origin;
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') return res.end();
      const proto = process.env.HTTP ? 'http' : 'https'; // HTTP/2 (https) has :authority, not Host
      const xml = readFileSync('probe/vast.xml', 'utf8').replaceAll('{{ORIGIN}}', `${proto}://${req.headers.host ?? req.headers[':authority']}`);
      res.setHeader('Content-Type', 'application/xml');
      res.end(xml);
    });
  },
});

// HTTPS (self-signed) by default so phones on the LAN can load the probe;
// HTTP=1 serves plain http, which is enough for desktop on localhost.
export default defineConfig({
  plugins: process.env.HTTP ? [probeVast()] : [basicSsl(), probeVast()],
  // CORS for the VAST is set by probeVast; Vite's own `*` would break IMA's credentialed fetch.
  server: { cors: false },
  test: { environment: 'node', globals: true },
});
