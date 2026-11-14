import { parseAdParameters } from './ad-parameters';

test('reads skipOffset', () => {
  expect(parseAdParameters('{"skipOffset":7}')).toEqual({ skipOffset: 7 });
  expect(parseAdParameters('{"skipOffset":0}')).toEqual({ skipOffset: 0 });
});

test.each(['not json', '', '[]', 'null', '7', '{"skipOffset":-1}', '{"skipOffset":"5"}', '{"skipOffset":null}'])(
  'drops what it cannot use: %s',
  s => expect(parseAdParameters(s)).toEqual({}),
);
