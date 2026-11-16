/** The one Node call the font tests need (src/fonts/fixture.ts); the project has no @types/node. */
declare module 'node:fs' {
  export function readFileSync(path: string | URL): Uint8Array;
}

declare module 'virtual:cuelay-runtime' {
  /** src/runtime/main.ts built as one minified IIFE (vite.config.ts, bundle). */
  const code: string;
  export default code;
}

declare module 'virtual:cuelay-qr' {
  /** src/qr/main.ts built as one minified IIFE (vite.config.ts, bundle): sets globalThis.cuelayQr. */
  const code: string;
  export default code;
}
