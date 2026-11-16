import { encodeQr } from './qrcodegen';

/** The global the exported overlay's runtime reads the encoder from. */
export const QR_GLOBAL = 'cuelayQr';

(globalThis as Record<string, unknown>)[QR_GLOBAL] = encodeQr;
