// A slide show to video, in the browser: each slide drawn `cover` on its frame, H.264 by WebCodecs at 1 fps
// (a keyframe at each slide's first second), muxed by mediabunny into an MP4 with its index first. No audio.
import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { Slides } from '../project/project';
import { frameSchedule } from './slides';

const CODEC = 'avc1.640028';

/** Both slide frames can be encoded here. */
export async function canEncode(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  const ok = await Promise.all([[1920, 1080], [1080, 1920]].map(([width, height]) => VideoEncoder.isConfigSupported({ codec: CODEC, width, height })));
  return ok.every(r => r.supported);
}

export async function loadImage(src: string): Promise<ImageBitmap> {
  const r = await fetch(src);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return createImageBitmap(await r.blob());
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
  encoder.configure({ codec: CODEC, width, height, framerate: 1, avc: { format: 'avc' } });
  const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
  try {
    let drawn = -1; // each slide is drawn once and kept for its frames
    for (const f of frameSchedule(slides.items)) {
      if (f.slide !== drawn) {
        let image: ImageBitmap;
        try { image = await load(slides.items[f.slide].src); } catch { throw new Error(`slide ${f.slide + 1}: the image could not be loaded`); }
        const k = Math.max(width / image.width, height / image.height);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, height); // a transparent picture doesn't show the last one through
        ctx.drawImage(image, (width - image.width * k) / 2, (height - image.height * k) / 2, image.width * k, image.height * k);
        image.close();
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
    throw e;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  return new Uint8Array(output.target.buffer!);
}
