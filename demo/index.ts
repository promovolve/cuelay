// /demo/: what was unzipped into dist/export/, with a way to play each in IMA and in Cuelay's player.
import { inspect, type Found } from './checks';

const $ = (id: string) => document.getElementById(id)!;
const base = `${location.origin}/export/`;
$('base').textContent = base;
$('copy').onclick = () => navigator.clipboard.writeText(base);

const get = (url: string) => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.text() : Promise.reject(new Error(`${url}: HTTP ${r.status}`))));
// Whatever goes wrong shows on the page, not only in the console.
const found = await get('/demo/exports.json')
  .then(t => inspect((JSON.parse(t) as { files: string[] }).files, base, get))
  .catch((e: unknown): Found => ({ tags: [], adJson: false, problems: [`The demo couldn't read dist/export/: ${e instanceof Error ? e.message : e}`] }));

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, props: Partial<HTMLElementTagNameMap[K]> = {}) =>
  Object.assign(document.createElement(tag), { textContent: text }, props);
const row = (name: string, links: [string, string][]) => {
  const r = el('div', '', { className: 'row' });
  r.append(el('b', name), ...links.map(([text, href]) => el('a', text, { className: 'play', href })));
  return r;
};

if (found.problems.length) {
  const ul = el('ul', '');
  ul.append(...found.problems.map(p => el('li', p)));
  $('problems').append(el('h2', 'Check this'), ul);
}
if (found.tags.length || found.adJson) {
  $('found').append(el('h2', 'In dist/export/'));
  for (const id of found.tags) {
    const tag = `/export/vast/${id}.xml`;
    $('found').append(row(`Tag ${id}`, [['Play in IMA', `/demo/article.html?tag=${tag}`], ['Play in Cuelay player', `/probe/shop.html?tag=${tag}`]]));
  }
  if (found.adJson) $('found').append(row('ad.json', [['Play in Cuelay player', '/probe/shop.html?src=/export/ad.json']]));
}
