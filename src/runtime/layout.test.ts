import { boxCss, u } from './layout';
import type { Box, Pin } from '../creative/creative';

const frame = { width: 640, height: 360 };
const box = (h: Pin, x: number, width: number, v: Pin = 'start', y = 0, height = 40): Box => ({ x, y, width, height, h, v });
const horizontal = (b: Box) => {
  const { left, right, width } = boxCss(b, frame);
  return Object.fromEntries(Object.entries({ left, right, width }).filter(([, v]) => v !== undefined));
};

test('start pins left', () => expect(horizontal(box('start', 40, 160))).toEqual({ left: u(40), width: u(160) }));
test('end pins right', () => expect(horizontal(box('end', 40, 160))).toEqual({ right: u(440), width: u(160) }));
test('both stretches', () => expect(horizontal(box('both', 40, 160))).toEqual({ left: u(40), right: u(440) }));
test('center keeps the offset from the middle', () => {
  expect(horizontal(box('center', 240, 160))).toEqual({ left: `calc(50% - ${u(80)})`, width: u(160) });
  expect(horizontal(box('center', 400, 160))).toEqual({ left: `calc(50% + ${u(80)})`, width: u(160) });
});
test('scale uses percentages', () => {
  expect(horizontal(box('scale', 64, 160))).toEqual({ left: '10%', width: '25%' });
  expect(horizontal(box('scale', 100, 100))).toEqual({ left: '15.625%', width: '15.625%' });
  expect(boxCss(box('start', 0, 10, 'scale', 0, 120), frame).height).toBe('33.3333%');
});
test('vertical end pins bottom', () => {
  const { top, bottom, height } = boxCss(box('start', 0, 10, 'end', 300, 40), frame);
  expect({ top, bottom, height }).toEqual({ top: undefined, bottom: u(20), height: u(40) });
});
