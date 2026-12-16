import type { Creative, Layer } from './creative';
import { fixture } from './fixture';
import { fillVariables, usedVariables } from './variables';

const base = fixture().layers[0];
const style = (base.content as Extract<Layer['content'], { kind: 'text' }>).style;
const textOnly = (text: string): Creative => fixture({ layers: [{ ...base, content: { kind: 'text', text, style } }] });
const c = fixture({
  layers: [
    { ...base, id: 'b', content: { kind: 'box' } },
    { ...base, id: 't', content: { kind: 'text', text: 'Visit {store_location}', style } },
    { ...base, id: 'm', content: { kind: 'marquee', text: 'Now {price}!', style } },
    {
      ...base, id: 'c',
      content: { kind: 'card', question: '{q}?', choices: ['{a}', 'No'], skip: '{skip}', thanks: 'Thanks, {who}', text: style, choice: { fill: '#eee', color: '#000', radius: 4 } },
    },
  ],
});
const strings = (x: Creative): string[] => x.layers.flatMap(l => {
  const k = l.content;
  if (k.kind === 'text' || k.kind === 'marquee') return [k.text];
  if (k.kind === 'card') return [k.question, ...k.choices, ...(k.skip === undefined ? [] : [k.skip]), ...(k.thanks === undefined ? [] : [k.thanks])];
  return [];
});

test('fills {name} in text, marquee and card strings, once, as text', () => {
  const f = fillVariables(c, { store_location: 'Shibuya', price: '<b>¥980</b> ]]>', q: 'Hungry', a: 'Yes {price}', skip: 'Later', who: 'friend' });
  expect(strings(f)).toEqual(['Visit Shibuya', 'Now <b>¥980</b> ]]>!', 'Hungry?', 'Yes {price}', 'No', 'Later', 'Thanks, friend']);
  expect(strings(c)[0]).toBe('Visit {store_location}'); // the input is unchanged
  expect(f.layers[0]).toBe(c.layers[0]); // a layer without text is shared
});
test('a missing variable and a brace that is not a name stay as written', () => {
  expect(strings(fillVariables(textOnly('{price} {not a name} {} {9x} {a-b}'), {}))).toEqual(['{price} {not a name} {} {9x} {a-b}']);
});
test('prototype names are ordinary names', () => {
  expect(strings(fillVariables(textOnly('{toString} {__proto__} {constructor}'), {}))).toEqual(['{toString} {__proto__} {constructor}']);
  expect(strings(fillVariables(textOnly('{__proto__}'), JSON.parse('{"__proto__":"x"}')))).toEqual(['x']);
});
test('usedVariables lists each name once, sorted', () => {
  expect(usedVariables(c)).toEqual(['a', 'price', 'q', 'skip', 'store_location', 'who']);
  expect(usedVariables(textOnly('{b} {a} {b} {not a name}'))).toEqual(['a', 'b']);
});
test('names may be Japanese', () => {
  expect(usedVariables(textOnly('{お知らせ} {1日} {お 知らせ} {今日の献立}'))).toEqual(['お知らせ', '今日の献立']);
  expect(strings(fillVariables(textOnly('本日{お知らせ}'), { お知らせ: '休館' }))).toEqual(['本日休館']);
});
