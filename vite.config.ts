import { defineConfig } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS (self-signed) by default so phones on the LAN can load the probe;
// HTTP=1 serves plain http, which is enough for desktop on localhost.
export default defineConfig({
  plugins: process.env.HTTP ? [] : [basicSsl()],
  server: { cors: true },
  test: { environment: 'node', globals: true },
});
