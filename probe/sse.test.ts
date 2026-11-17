import { parseSse } from './sse';

test('a complete event is named', () => {
  expect(parseSse('event: changed\ndata: {}\n\n')).toEqual({ events: ['changed'], rest: '' });
});

test('an event split across chunks waits for its end', () => {
  const first = parseSse('event: changed\ndata: {}\n\nevent: chan');
  expect(first).toEqual({ events: ['changed'], rest: 'event: chan' });
  expect(parseSse(first.rest + 'ged\ndata: {}\n\n')).toEqual({ events: ['changed'], rest: '' });
});

test('a heartbeat is no event, and an unnamed one is a message', () => {
  expect(parseSse(': ping\n\n').events).toEqual([]);
  expect(parseSse('data: x\n\n').events).toEqual(['message']);
});

test('CRLF line ends work too', () => {
  expect(parseSse('event: changed\r\ndata: {}\r\n\r\n')).toEqual({ events: ['changed'], rest: '' });
});
