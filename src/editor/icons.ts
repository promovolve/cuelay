import { html, svg, type SVGTemplateResult, type TemplateResult } from 'lit-html';

/** A 16-unit line icon in the current text colour. Decorative: its button carries the name. */
const icon = (body: SVGTemplateResult, size = 14): TemplateResult =>
  html`<svg viewBox="0 0 16 16" width=${size} height=${size} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// The layer rows.
export const EYE = icon(svg`<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>`);
export const EYE_OFF = icon(svg`<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z"/><path d="M2.5 13.5l11-11"/>`);
export const LOCK = icon(svg`<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>`);

// The toolbar.
export const PLAY = icon(svg`<path d="M4.5 3l9 5-9 5z"/>`, 16);
export const STOP = icon(svg`<rect x="3.5" y="3.5" width="9" height="9" rx="1"/>`, 16);
export const RESTART = icon(svg`<path d="M3.5 3v10"/><path d="M12.5 3.5L6 8l6.5 4.5z"/>`, 16);
export const FULL_SCREEN = icon(svg`<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>`, 16);
export const TEXT = icon(svg`<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>`, 16);
export const BOX = icon(svg`<rect x="2.5" y="3.5" width="11" height="9" rx="1.5"/>`, 16);
/** A box fading in from the bottom. */
export const SCRIM = icon(svg`<rect x="2.5" y="3.5" width="11" height="9" rx="1.5"/><path d="M5 10.5h6M5.5 8.5h.01M8 8.5h.01M10.5 8.5h.01M8 6.5h.01"/>`, 16);
export const IMAGE = icon(svg`<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="5.75" cy="6.5" r="1.25"/><path d="M14 11l-3.5-3.5L4 13"/>`, 16);
/** A question card: a question line over two choices. */
export const QUESTION = icon(svg`<rect x="2" y="2" width="12" height="12" rx="1.5"/><path d="M4.5 4.75h7"/><rect x="4.5" y="7" width="7" height="2" rx="1"/><rect x="4.5" y="10.5" width="7" height="2" rx="1"/>`, 16);
/** A QR code: three finder squares and a few modules. */
export const QR = icon(svg`<rect x="2" y="2" width="4.5" height="4.5"/><rect x="9.5" y="2" width="4.5" height="4.5"/><rect x="2" y="9.5" width="4.5" height="4.5"/><path d="M9.5 9.5h1.5M13 9.5v1.5M9.5 13h1.5M13 13h1"/>`, 16);
/** A marquee: text running off to the left. */
export const MARQUEE = icon(svg`<path d="M1.5 8h13"/><path d="M4 5.5L1.5 8 4 10.5"/><path d="M7 4.5h6.5M7 11.5h4.5"/>`, 16);
/** A shape layer's five. */
export const SHAPE_ICONS = {
  line: icon(svg`<path d="M2.5 13.5l11-11"/>`, 16),
  arrow: icon(svg`<path d="M2.5 13.5l11-11M7 2.5h6.5V9"/>`, 16),
  oval: icon(svg`<ellipse cx="8" cy="8" rx="6" ry="4.5"/>`, 16),
  star: icon(svg`<path d="M8 1.8l1.9 4 4.3.6-3.1 3 .8 4.4L8 11.7l-3.9 2.1.8-4.4-3.1-3 4.3-.6z"/>`, 16),
  bubble: icon(svg`<path d="M4 2.5h8A1.5 1.5 0 0113.5 4v5a1.5 1.5 0 01-1.5 1.5H9.75L8 13.5l-1.75-3H4A1.5 1.5 0 012.5 9V4A1.5 1.5 0 014 2.5z"/>`, 16),
};
