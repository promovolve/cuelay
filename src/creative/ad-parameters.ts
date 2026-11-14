// The VAST <AdParameters> contract: JSON the export (plan 3) writes per tag, read by the runtime.
// Players may hand over anything, so parsing never throws and drops what it cannot use.

export type AdParameters = {
  /** Seconds of video before the viewer may skip (copied from the agency VAST's skipoffset). */
  skipOffset?: number;
};

export function parseAdParameters(s: string): AdParameters {
  let v: unknown;
  try { v = JSON.parse(s); } catch { return {}; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const out: AdParameters = {};
  if (typeof o.skipOffset === 'number' && Number.isFinite(o.skipOffset) && o.skipOffset >= 0) out.skipOffset = o.skipOffset;
  return out;
}
