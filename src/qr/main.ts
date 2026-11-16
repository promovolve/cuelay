import { renderQr } from './draw';

/** The global the exported overlay's runtime reads the QR renderer from. */
export const QR_GLOBAL = 'cuelayQr';

(globalThis as Record<string, unknown>)[QR_GLOBAL] = renderQr;
