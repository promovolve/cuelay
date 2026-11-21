import { encodeSlides } from './encode';

/** A VideoEncoder whose flush fails as Chrome's does after an error: a generic abort, the cause given to `error`. */
class FailingEncoder {
  static configured: unknown;
  state = 'configured';
  constructor(private init: { error(e: unknown): void }) {}
  configure(c: unknown) { FailingEncoder.configured = c; }
  encode() {}
  async flush() { this.init.error(new Error('the encoder broke')); throw new Error('Aborted due to close()'); }
  close() { this.state = 'closed'; }
}
class Canvas { constructor(public width: number, public height: number) {} getContext() { return { canvas: this, fillRect() {}, drawImage() {}, fillStyle: '' }; } }
const slides = { frame: { width: 1920, height: 1080 }, items: [{ src: 'a.png', seconds: 1 }] };
const load = async () => ({ width: 10, height: 10, close() {} }) as unknown as ImageBitmap;

beforeEach(() => {
  vi.stubGlobal('VideoEncoder', FailingEncoder);
  vi.stubGlobal('VideoFrame', class { close() {} });
  vi.stubGlobal('OffscreenCanvas', Canvas);
});
afterEach(() => vi.unstubAllGlobals());

test('the encoder\'s own error is the one thrown, and the video is set at 6 Mbit/s', async () => {
  await expect(encodeSlides(slides, load)).rejects.toThrow('the encoder broke');
  expect(FailingEncoder.configured).toMatchObject({ bitrate: 6_000_000, bitrateMode: 'variable' });
});

test('a configure that throws is thrown', async () => {
  vi.stubGlobal('VideoEncoder', class extends FailingEncoder { configure() { throw new Error('not supported'); } });
  await expect(encodeSlides(slides, load)).rejects.toThrow('not supported');
});
