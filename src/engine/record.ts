import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  VideoSample,
  VideoSampleSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import { HdrFrames, hdrCodec } from './hdr.ts';
import type { FlowNode, Flow } from '../flow/types.ts';
import type { Engine } from './engine.ts';
import { RATE } from './sound.ts';

export const RATES = [24, 30, 60];

/**
 * Makes an MP4 of the timeline, one frame after the other, however long each takes. Nodes forget what
 * they knew first, so the same project gives the same video.
 */
export async function record(
  engine: Engine,
  flow: Flow,
  node: FlowNode,
  onShare: (share: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  // Most encoders want even sizes.
  const width = flow.width & ~1;
  const height = flow.height & ~1;
  const fps = RATES[Number(node.settings.fps)] ?? 60;
  const bitrate = Number(node.settings.quality) * 1e6;
  const isHdr = !!node.settings.hdr;
  const wide = isHdr ? await hdrCodec(width, height, bitrate, fps) : null;
  const peak = Number(node.settings.bright ?? 4);
  if (isHdr && !wide) throw new Error('This browser can’t make an HDR video of that size.');
  const codec =
    wide?.name ?? (await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate }));
  if (!codec) throw new Error('This browser can’t make a video of that size.');
  const canvas = new OffscreenCanvas(width, height);
  const context = engine.gpu.openCanvas(canvas);
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const video = wide
    ? new VideoSampleSource({ codec, bitrate, fullCodecString: wide.config.codec })
    : new CanvasSource(canvas, { codec, bitrate });
  const frames10 = wide && new HdrFrames(engine.gpu.device, width, height);
  output.addVideoTrack(video, { frameRate: fps });
  let audio: AudioSampleSource | null = null;
  if (node.inputs[1]) {
    const audioCodec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE });
    if (audioCodec) output.addAudioTrack((audio = new AudioSampleSource({ codec: audioCodec, bitrate: QUALITY_HIGH })));
  }
  const { sound, sources, gpu } = engine;
  const captured = (sound.captured = { left: [], right: [] } as NonNullable<typeof sound.captured>);
  sources.isRecording = true;
  try {
    await output.start();
    // A first run starts what has to load. What has a clip wouldn't run before that, and miss its first frame.
    const hasClips = flow.nodes.some((it) => it.clip);
    if (hasClips) engine.setFlow({ ...flow, nodes: flow.nodes.map((it) => ({ ...it, clip: undefined })) });
    engine.run([node.id], 0, 0);
    gpu.submit();
    await Promise.all([sources.loaded(), gpu.compiled()]);
    if (hasClips) engine.setFlow(flow);
    await gpu.device.queue.onSubmittedWorkDone();
    engine.restart();
    const frames = Math.max(1, Math.round(flow.length * fps));
    /** How many samples of sound are in it. */
    let written = 0;
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const time = i / fps;
      await sources.prepare(time);
      engine.run([node.id], time, 1 / fps);
      const image = engine.imageInto(node.id);
      if (video instanceof CanvasSource) {
        gpu.show(image, context);
        gpu.submit();
        await gpu.settled();
        await video.add(time, 1 / fps);
      } else {
        gpu.submit();
        await gpu.settled();
        const sample = new VideoSample(await frames10!.frame(gpu.texture(image)!, peak, time, 1 / fps));
        await video.add(sample);
        sample.close();
      }
      if (audio && (captured.left.length >= fps || i === frames - 1) && captured.left.length) {
        const size = captured.left.reduce((n, it) => n + it.length, 0);
        // All of the left side, and then all of the right.
        const data = new Float32Array(size * 2);
        [captured.left, captured.right].forEach((list, c) => {
          let at = c * size;
          for (const it of list.splice(0)) {
            data.set(it, at);
            at += it.length;
          }
        });
        const timestamp = written / RATE;
        const sample = new AudioSample({
          data,
          format: 'f32-planar',
          numberOfChannels: 2,
          sampleRate: RATE,
          timestamp,
        });
        written += size;
        await audio.add(sample);
        sample.close();
      }
      onShare((i + 1) / frames);
      // Lets a click on Stop come in.
      if (i % 4 === 0) await new Promise((done) => setTimeout(done));
    }
    await output.finalize();
    return new Blob([(output.target as BufferTarget).buffer!], { type: 'video/mp4' });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    frames10?.destroy();
    sound.captured = null;
    sources.isRecording = false;
    // It may have stopped while the clips were gone.
    engine.setFlow(flow);
    engine.restart();
  }
}
