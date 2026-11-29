// A slide show to video, in the browser: each slide its colour, with its picture (if any) drawn `cover` on it, H.264 by WebCodecs at 1 fps
// (a keyframe at each slide's first second), muxed by mediabunny into an MP4 with its index first. No audio.
import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { Slides } from '../project/project';
import { frameSchedule, slideColor } from './slides';
import { w } from './words';

const CODEC = 'avc1.640028';

/** Both slide frames can be encoded here. */
export async function canEncode(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  const ok = await Promise.all([[1920, 1080], [1080, 1920]].map(([width, height]) => VideoEncoder.isConfigSupported({ codec: CODEC, width, height })));
  return ok.every(r => r.supported);
}

export async function encodeSlides(slides: Slides, load: (src: string) => Promise<ImageBitmap>): Promise<Uint8Array> {
  const { width, height } = slides.frame;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const source = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(source, { frameRate: 1 });
  await output.start();
  let added = Promise.resolve(); // packets go to the muxer one after another, in the encoder's order
  let failed: unknown;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => { const packet = EncodedPacket.fromEncodedChunk(chunk); added = added.then(() => source.add(packet, meta)); },
    error: e => { failed = e; },
  });
  try {
    encoder.configure({ codec: CODEC, width, height, framerate: 1, bitrate: 6_000_000, bitrateMode: 'variable', avc: { format: 'avc' } });
    const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
    let drawn = -1; // each slide is drawn once and kept for its frames
    for (const f of frameSchedule(slides.items)) {
      if (f.slide !== drawn) {
        const item = slides.items[f.slide];
        ctx.fillStyle = slideColor(item);
        ctx.fillRect(0, 0, width, height); // also under a transparent picture, so the last slide doesn't show through
        if (item.src !== undefined) {
          let image: ImageBitmap;
          try { image = await load(item.src); } catch { throw new Error(w('Slide {n}: the image couldn\'t be loaded.', { n: f.slide + 1 })); }
          const k = Math.max(width / image.width, height / image.height);
          ctx.drawImage(image, (width - image.width * k) / 2, (height - image.height * k) / 2, image.width * k, image.height * k);
          image.close();
        }
        drawn = f.slide;
      }
      const frame = new VideoFrame(ctx.canvas, { timestamp: f.timestamp, duration: 1_000_000 });
      encoder.encode(frame, { keyFrame: f.key });
      frame.close();
    }
    await encoder.flush();
    if (failed) throw failed;
    await added;
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw failed ?? e; // after an encoder error, flush only says it was aborted
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  return new Uint8Array(output.target.buffer!);
}
