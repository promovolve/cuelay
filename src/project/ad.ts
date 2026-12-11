// The ad's own settings and how a tag's override them.
import type { AdParameters } from '../creative/ad-parameters';
import type { AdSettings } from './project';
import type { Tag } from '../vast/tag';

const merged = (tag: Tag, ad: AdSettings): Record<string, string> => ({ ...ad.variables, ...tag.variables });

export const adParameters = (a: AdSettings): AdParameters => ({
  ...(a.variables && Object.keys(a.variables).length ? { vars: a.variables } : {}),
  ...(a.answers ? { answers: a.answers } : {}),
  ...(a.qr ? { qr: a.qr } : {}),
  ...(a.click ? { click: a.click } : {}),
});

/** The tag's text variables over the ad's. */
export const tagVariables = merged;
