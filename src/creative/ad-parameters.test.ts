test('a click URL is kept when the ad can load it, dropped otherwise', () => {
  expect(parseAdParameters('{"click":"https://shop.example/tap"}')).toEqual({ click: 'https://shop.example/tap' });
  expect(parseAdParameters('{"click":"javascript:alert(1)"}')).toEqual({});
});

test('a QR URL is kept when the ad can load it, dropped otherwise', () => {
  expect(parseAdParameters('{"qr":"https://shop.example/scan"}')).toEqual({ qr: 'https://shop.example/scan' });
  expect(parseAdParameters('{"qr":"http://shop.example/scan"}')).toEqual({});
  expect(parseAdParameters('{"qr":"javascript:alert(1)"}')).toEqual({});
  expect(parseAdParameters('{"qr":3}')).toEqual({});
});

import { answerLinkProblem, fillAnswerLink, parseAdParameters, withVars } from './ad-parameters';

test('reads skipOffset', () => {
  expect(parseAdParameters('{"skipOffset":7}')).toEqual({ skipOffset: 7 });
  expect(parseAdParameters('{"skipOffset":0}')).toEqual({ skipOffset: 0 });
});

test.each(['not json', '', '[]', 'null', '7', '{"skipOffset":-1}', '{"skipOffset":"5"}', '{"skipOffset":null}'])(
  'drops what it cannot use: %s',
  s => expect(parseAdParameters(s)).toEqual({}),
);

test('vars: plain names with string values; anything else is dropped', () => {
  expect(parseAdParameters('{"skipOffset":5,"vars":{"price":"¥980","bad name":"x","n":3}}')).toEqual({ skipOffset: 5, vars: { price: '¥980' } });
  expect(parseAdParameters('{"vars":[1]}')).toEqual({});
  expect(parseAdParameters('{"vars":"x"}')).toEqual({});
  expect(Object.hasOwn(parseAdParameters('{"vars":{"__proto__":"x"}}').vars!, '__proto__')).toBe(true);
});

test("a page's variables go over the tag's, which stay as defaults", () => {
  const tag = '{"skipOffset":5,"vars":{"name":"お客様","price":"¥980"}}';
  expect(parseAdParameters(withVars(tag, { name: '太郎' }))).toEqual({ skipOffset: 5, vars: { name: '太郎', price: '¥980' } });
  expect(withVars(tag, {})).toBe(tag); // no page values: the tag as it came
  expect(parseAdParameters(withVars('not json', { name: '太郎' }))).toEqual({ vars: { name: '太郎' } });
});

test('answers: kept when it is a usable link, dropped otherwise', () => {
  const ok = 'https://a.example/a?card={card}&choice={choice}';
  expect(parseAdParameters(JSON.stringify({ answers: ok })).answers).toBe(ok);
  for (const bad of [3, 'javascript:alert(1)//{choice}', 'https://a.example/a', 'http://a.example/{choice}'])
    expect(parseAdParameters(JSON.stringify({ answers: bad })).answers).toBeUndefined();
  expect(parseAdParameters(JSON.stringify({ answers: 'http://localhost:8142/a?c={choice}' })).answers).toBeDefined();
});
test('withVars keeps the answer link', () => {
  const answers = 'https://a.example/a?choice={choice}';
  expect(parseAdParameters(withVars(JSON.stringify({ answers }), { name: 'Ann' })).answers).toBe(answers);
});
test('fillAnswerLink: the choice counted from 1, skip as is, both encoded', () => {
  const link = 'https://a.example/a?card={card}&choice={choice}';
  expect(fillAnswerLink(link, { card: 'card-3', choice: 0 })).toBe('https://a.example/a?card=card-3&choice=1');
  expect(fillAnswerLink(link, { card: 'a&b #ü', choice: 'skip' })).toBe('https://a.example/a?card=a%26b%20%23%C3%BC&choice=skip');
});
test('answerLinkProblem says why', () => {
  expect(answerLinkProblem('ftp://x/{choice}')).toBe('must be an http(s) URL');
  expect(answerLinkProblem('not a url {choice}')).toBe('must be an http(s) URL');
  expect(answerLinkProblem('http://brand.example/a?c={choice}')).toBe('must be https (http only for localhost)');
  expect(answerLinkProblem('https://x/a')).toBe('must contain {choice}');
  expect(answerLinkProblem('https://x/a?c={choice}')).toBeUndefined();
  for (const local of ['http://localhost:8142/a?c={choice}', 'http://127.0.0.1/a?c={choice}', 'http://[::1]:8142/a?c={choice}'])
    expect(answerLinkProblem(local)).toBeUndefined();
});
test('vars may have Japanese names', () => {
  expect(parseAdParameters('{"vars":{"お知らせ":"x","1日":"y"}}').vars).toEqual({ お知らせ: 'x' });
});
