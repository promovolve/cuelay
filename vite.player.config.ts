import { defineConfig } from 'vite';
import { cuelayPlugins } from './vite.plugins';

// <cuelay-video> as one script: dist/cuelay-video.js (the editor build, `vite build`, runs first and owns dist/).
export default defineConfig({
  plugins: cuelayPlugins(),
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/player/cuelay-video.ts', formats: ['iife'], name: 'cuelayVideo', fileName: () => 'cuelay-video.js' },
  },
});
