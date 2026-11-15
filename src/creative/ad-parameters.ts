// The VAST <AdParameters> contract: JSON the export (plan 3) writes per tag, read by the runtime.
// Players may hand over anything, so parsing never throws and drops what it cannot use.
import { NAME } from './variables';

export type AdParameters = {
  /** Seconds of video before the viewer may skip (copied from the agency VAST's skipoffset). */
  skipOffset?: number;
  /** The tag's text variables: `{name}` in the creative's strings becomes the value, as text. */
  vars?: Record<string, string>;
};

export function parseAdParameters(s: string): AdParameters {
  let v: unknown;
  try { v = JSON.parse(s); } catch { return {}; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const out: AdParameters = {};
  if (typeof o.skipOffset === 'number' && Number.isFinite(o.skipOffset) && o.skipOffset >= 0) out.skipOffset = o.skipOffset;
  if (typeof o.vars === 'object' && o.vars !== null && !Array.isArray(o.vars)) {
    // fromEntries defines own properties, so "__proto__" is a name like any other.
    const vars = Object.fromEntries(Object.entries(o.vars).filter(([k, x]) => NAME.test(k) && typeof x === 'string')) as Record<string, string>;
    if (Object.keys(vars).length) out.vars = vars;
  }
  return out;
}
