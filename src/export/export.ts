// The static export bundle (§5.1): overlay.html, vast/{tag}.xml per tag, the referenced assets, and a
// README for ad ops. A path → content map; plan 4 turns it into a download.
import runtime from 'virtual:cuelay-runtime';
import { CreativeError, parseCreative, type Creative } from '../creative/creative';
import { isHttpUrl } from '../protocol/messages';
import { answerLinkProblem, isLocal, urlProblem } from '../creative/ad-parameters';
import qrJs from 'virtual:cuelay-qr';
import { clickUrl } from '../runtime/qr';
import { encodeQr } from '../qr/qrcodegen';
import { tagClickThrough, type Tag } from '../vast/tag';
import { writeVast } from '../vast/write';
import { adParameters } from '../project/ad';
import type { AdSettings } from '../project/project';
import type { ExportFont } from '../fonts/export-fonts';
import { overlayHtml } from './overlay-html';
import { crc32 } from './zip';
import { w } from '../editor/words';

/** `fonts` are the curated fonts the creative uses, already subset (src/fonts/export-fonts.ts). */
export type ExportInput = { baseUrl: string; creative: Creative; tags: Tag[]; assets: Map<string, Uint8Array>; fonts?: ExportFont[]; ad?: AdSettings & { video?: string } };
export class ExportError extends Error {
  override name = 'ExportError';
}

const TAG_ID = /^[a-z0-9][a-z0-9-]*$/;
const ASSET = /^assets\/[\w.-]+\.(png|jpe?g|webp|svg|woff2)$/i;
// IMA HTML5 3.799 fetched the tag from its own iframe with Origin http://imasdk.googleapis.com on an http page
// (docs/ima-capabilities.md, "Export end-to-end"); https on https pages is inferred, not yet measured.
// Exact origins with credentials work whether or not IMA sends cookies; "*" fails a credentialed fetch.
const ORIGIN_RULE = 'both https://imasdk.googleapis.com and http://imasdk.googleapis.com with credentials (Access-Control-Allow-Origin set to the request Origin when it is one of these, and Access-Control-Allow-Credentials: true)';

/** Why `s` can't be the base URL the bundle is hosted at; undefined when it can. */
export function baseUrlProblem(s: string): string | undefined {
  let u: URL;
  try { u = new URL(s); } catch { return 'not a URL'; }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal(u))) return 'must be https (http only for localhost)';
  if (u.search || u.hash || !s.endsWith('/')) return 'must end with "/" and have no query or hash';
  return undefined;
}

function checkBase(s: string): void {
  const problem = baseUrlProblem(s);
  if (problem) throw new ExportError(`baseUrl: ${problem}`);
}

export function exportBundle(i: ExportInput, runtimeJs: string = runtime, qrScript: string = qrJs): Map<string, string | Uint8Array> {
  const video = i.ad?.video;
  if (!video && !i.tags.length) throw new ExportError("video: pick the ad's video, or add a tag");
  if (i.tags.length) checkBase(i.baseUrl);
  if (i.ad?.clickThrough !== undefined && !isHttpUrl(i.ad.clickThrough)) throw new ExportError('clickThrough: must be an http(s) URL');
  const adWhy = i.ad?.answers === undefined ? undefined : answerLinkProblem(i.ad.answers);
  if (adWhy) throw new ExportError(`answers: ${adWhy}`);
  for (const k of ['qr', 'click'] as const) {
    const why = i.ad?.[k] === undefined ? undefined : urlProblem(i.ad[k]);
    if (why) throw new ExportError(`${k}: ${why}`);
  }
  let creative: Creative;
  try {
    creative = parseCreative(i.creative);
  } catch (e) {
    throw e instanceof CreativeError ? new ExportError(`creative: ${e.message}`) : e;
  }
  const ids = new Set<string>();
  i.tags.forEach((t, n) => {
    if (!TAG_ID.test(t.id)) throw new ExportError(`tags[${n}].id: lowercase letters, digits and "-" only`);
    if (ids.has(t.id)) throw new ExportError(`tags[${n}].id: duplicate "${t.id}"`);
    ids.add(t.id);
    if (t.clickThrough !== undefined && !isHttpUrl(t.clickThrough)) throw new ExportError(`tags[${n}].clickThrough: must be an http(s) URL`);
    const why = t.answers === undefined ? undefined : answerLinkProblem(t.answers);
    if (why) throw new ExportError(`tags[${n}].answers: ${why}`);
    t.extraImpressions.forEach((u, k) => { if (!isHttpUrl(u)) throw new ExportError(`tags[${n}].extraImpressions[${k}]: must be an http(s) URL`); });
  });

  // A QR layer draws the URL a click opens, so every tag it runs on must give it one the encoder can hold.
  const qrLayers = creative.layers.filter(l => l.content.kind === 'qr');
  if (!i.tags.length) for (const l of qrLayers) {
    const url = clickUrl(l, i.ad?.clickThrough, i.ad);
    // Said in the editor host's words (editor/words.ts): with no tags, the editor shows these as they are.
    if (!url) throw new ExportError(w('QR "{name}" has no URL: give it one, or give the ad a click-through', { name: l.name }));
    if (!encodeQr(url)) throw new ExportError(w('QR "{name}" URL is too long for a QR code', { name: l.name }));
  }
  i.tags.forEach((t, n) => {
    for (const l of qrLayers) {
      const where = `tags[${n}] "${t.name}": QR "${l.name}"`;
      const url = clickUrl(l, tagClickThrough(t), { qr: t.qr ?? i.ad?.qr });
      if (!url) throw new ExportError(`${where} has no URL: give the layer a click URL or the tag a click-through`);
      if (!encodeQr(url)) throw new ExportError(`${where} URL is too long for a QR code`);
    }
  });

  // With tags, a QR with no URL refuses nothing (the VAST files are as today), but ad.json is left out rather than ship an empty code.
  let adJsonSkipped: string | undefined;
  if (video && i.tags.length) for (const l of qrLayers) {
    const url = clickUrl(l, i.ad?.clickThrough, i.ad);
    if (!url || !encodeQr(url)) { adJsonSkipped = l.name; break; }
  }
  const out = new Map<string, string | Uint8Array>();
  const sources = [
    ...creative.layers.flatMap((l, n) => (l.content.kind === 'image' ? [[`layers[${n}].content.src`, l.content.src] as const] : [])),
    ...creative.fonts.map((f, n) => [`fonts[${n}].src`, f.src] as const),
  ];
  for (const [path, src] of sources) {
    if (isHttpUrl(src)) continue;
    if (!ASSET.test(src)) throw new ExportError(`creative.${path}: must be an http(s) URL or assets/<name>`);
    const bytes = i.assets.get(src);
    if (!bytes) throw new ExportError(`creative.${path}: ${src} is not in the project's assets`);
    out.set(src, bytes);
  }

  // The file is named by its bytes: a CDN that cached an older subset can't serve it to an overlay that needs new glyphs.
  const fonts = (i.fonts ?? []).map((f, n) => {
    if (!TAG_ID.test(f.id)) throw new ExportError(`fonts[${n}].id: lowercase letters, digits and "-" only`);
    const src = `assets/font-${f.id}-${crc32(f.bytes).toString(16).padStart(8, '0')}.ttf`;
    out.set(src, f.bytes);
    out.set(`assets/font-${f.id}.OFL.txt`, f.licence);
    return { family: f.family, src, weights: [...f.weights] as [number, number] };
  });
  if (fonts.length) creative = { ...creative, fonts: [...creative.fonts, ...fonts] };

  const writeAdJson = !!video && adJsonSkipped === undefined;
  if (writeAdJson) out.set('ad.json', JSON.stringify({ video: isHttpUrl(video) ? video : encodeURIComponent(video), creative, ...(i.ad?.clickThrough ? { clickThrough: i.ad.clickThrough } : {}), adParameters: JSON.stringify(adParameters(i.ad!)) }));
  if (i.tags.length) {
    out.set('overlay.html', overlayHtml(creative, runtimeJs, qrLayers.length ? qrScript : undefined));
    const overlayUrl = `${i.baseUrl}overlay.html`;
    for (const t of i.tags) out.set(`vast/${t.id}.xml`, writeVast(t, { overlayUrl, creative, ad: i.ad }));
  }
  out.set('README.txt', [
    ...(writeAdJson ? [
      "Play the ad with Cuelay's player (dist/cuelay-video.js from Cuelay's build):",
      '<script src="cuelay-video.js"></script>',
      '<cuelay-video src="<where ad.json is served>"></cuelay-video>',
      ...(isHttpUrl(video!) ? [] : [`Copy ${video} next to ad.json.`]),
      'Upload every file keeping paths. A page on another origin needs CORS allowing GET on ad.json, the assets and the fonts.',
      '',
    ] : []),
    ...(adJsonSkipped !== undefined ? [`ad.json was not written: QR "${adJsonSkipped}" has no URL. Give the layer a click URL or the ad a click-through.`, ''] : []),
    ...(i.tags.length ? [
      `Cuelay export. Base URL: ${i.baseUrl}`,
      '',
      'VAST tags for ad ops:',
      ...i.tags.map(t => `${t.name}: ${i.baseUrl}vast/${t.id}.xml`),
      '',
      `Upload every file at the base URL, keeping paths. Serve .xml as application/xml and .html as text/html. The player fetches vast/*.xml from another origin: allow CORS from ${ORIGIN_RULE}.`,
    ] : []),
    ...(qrLayers.length && i.tags.length ? [
      '',
      "QR codes: a code shows \"qr\" in the tag's AdParameters when there is one (edit it to send every code elsewhere), else the layer's own click URL, else the click-through the player passes the ad (the VAST ClickThrough); with none of these, no code shows.",
    ] : []),
    ...(fonts.length ? [
      '',
      'Fonts (SIL Open Font License 1.1, each licence is next to its font):',
      ...fonts.map(f => `- ${f.family}: ${f.src}`),
      'Serve .ttf as font/ttf.',
    ] : []),
    '',
  ].join('\n'));
  return out;
}
