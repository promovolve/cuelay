// The VAST <AdParameters> contract: JSON the export (plan 3) writes per tag, read by the runtime.
// Players may hand over anything, so parsing never throws and drops what it cannot use.
import { NAME } from './variables';

export type AdParameters = {
  /** Seconds of video before the viewer may skip (copied from the agency VAST's skipoffset). */
  skipOffset?: number;
  /** The tag's text variables: `{name}` in the creative's strings becomes the value, as text. */
  vars?: Record<string, string>;
  /** The answer link: loaded once when a viewer answers a question card, `{card}` and `{choice}` filled in. */
  answers?: string;
  /** Where the ad's QR codes go: over a QR layer's own URL and the VAST's ClickThrough. */
  qr?: string;
  /** Where the ad's other clickable layers go: over each one's own URL and the VAST's ClickThrough. */
  click?: string;
};

/** A question card's answer: `choice` counted from 0, or `skip`. */
export type Answer = { card: string; choice: number | 'skip' };

/** This computer: the one place Cuelay loads plain http from (a dev server, a test). */
export const isLocal = (u: URL): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);

/** Why the ad can't load `s` by itself (https, or http for this computer), or undefined when it can. */
export function urlProblem(s: string): string | undefined {
  let u: URL;
  try { u = new URL(s); } catch { return 'must be an http(s) URL'; }
  if (u.protocol === 'http:' && !isLocal(u)) return 'must be https (http only for localhost)';
  return u.protocol === 'https:' || u.protocol === 'http:' ? undefined : 'must be an http(s) URL';
}

/** Why `s` can't be an answer link (`urlProblem`, and it holds `{choice}`), or undefined when it can. */
export const answerLinkProblem = (s: string): string | undefined =>
  urlProblem(s) ?? (s.includes('{choice}') ? undefined : 'must contain {choice}');

/** The link to load for `a`: `{choice}` its number counted from 1 (or `skip`), `{card}` the card id, both encoded. */
export const fillAnswerLink = (link: string, a: Answer): string =>
  link.replaceAll('{card}', encodeURIComponent(a.card))
    .replaceAll('{choice}', encodeURIComponent(a.choice === 'skip' ? 'skip' : String(a.choice + 1)));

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
  if (typeof o.answers === 'string' && !answerLinkProblem(o.answers)) out.answers = o.answers;
  if (typeof o.qr === 'string' && !urlProblem(o.qr)) out.qr = o.qr;
  if (typeof o.click === 'string' && !urlProblem(o.click)) out.click = o.click;
  return out;
}

/** The tag's AdParameters with a page's variables over the tag's own (its defaults); unchanged when the page
 *  gives none. <cuelay-video>'s `vars`: a logged-in shopper's name filled in their browser, never sent anywhere. */
export function withVars(adParameters: string, vars: Record<string, string>): string {
  if (!Object.keys(vars).length) return adParameters;
  const p = parseAdParameters(adParameters);
  return JSON.stringify({ ...p, vars: { ...p.vars, ...vars } });
}
