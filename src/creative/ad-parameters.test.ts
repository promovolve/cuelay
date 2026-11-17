import { parseAdParameters, withVars } from './ad-parameters';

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
