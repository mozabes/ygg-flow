/** Sources whose picture moves by itself: videos, cameras and windows. */
import type { FlowNode } from '../../flow/types.ts';
import { fitted, placeIn, type Keeper, type Thing } from './keeper.ts';

interface Film {
  video: HTMLVideoElement;
  /** The last picture in its own size, and if there is a newer one. */
  raw: { texture: number; width: number; height: number; isOld: boolean };
}

/** A video that nobody hears or sees, and that stops along with its node. */
function videoOf(it: Thing, from: Partial<HTMLVideoElement>) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, ...from });
  it.onEnd(() => video.pause());
  return video;
}
export function endWith(it: Thing, stream: MediaStream) {
  it.onEnd(() => stream.getTracks().forEach((track) => track.stop()));
}

/**
 * Asks for a window or a tab. Chrome would go to the one chosen, and a page that nobody sees stops drawing, so it is
 * told to stay.
 */
export function share(options: object): Promise<MediaStream | null> {
  const Controller = (window as any).CaptureController;
  const controller = Controller && new Controller();
  controller?.setFocusBehavior?.('no-focus-change');
  return navigator.mediaDevices.getDisplayMedia({ ...options, ...(controller && { controller }) }).catch(() => null);
}

export class Films {
  constructor(private readonly keeper: Keeper) {}

  /** A picture of a video goes straight to the graphics card, and only when there is a new one. */
  private film(it: Thing & Partial<Film>, video: HTMLVideoElement, how: number, isMirrored = false) {
    const { gpu } = this.keeper;
    const { videoWidth: width, videoHeight: height } = video;
    const { width: w, height: h } = this.keeper.flow;
    if (video.readyState < 2 || !width || !height) return it.texture;
    if (it.raw?.width !== width || it.raw.height !== height) {
      if (it.raw) gpu.drop(it.raw.texture);
      else it.onEnd(() => gpu.drop(it.raw!.texture));
      const raw = (it.raw = { texture: gpu.makeTexture(width, height, 'rgba8unorm'), width, height, isOld: true });
      const wait = () =>
        video.requestVideoFrameCallback(() => {
          raw.isOld = true;
          if (it.raw === raw && !it.isGone) wait();
        });
      wait();
    }
    if (it.raw.isOld || this.keeper.isRecording) gpu.upload(video, it.raw.texture);
    it.raw.isOld = false;
    const size = fitted(how, [width, height], [w, h]);
    const [across, up] = [size[0] / w, size[1] / h];
    gpu.fit(it.raw.texture, this.keeper.textureOf(it), isMirrored ? -across : across, up);
    return it.texture;
  }

  video(node: FlowNode, [fit, speed, loop]: Float32Array, time: number): number {
    const it = this.keeper.fromFile<Film>(node, async (file, it) => {
      const url = URL.createObjectURL(file);
      it.onEnd(() => URL.revokeObjectURL(url));
      const video = videoOf(it, { src: url, preload: 'auto' });
      await new Promise((done, fail) => {
        video.oncanplay = done;
        video.onerror = () => fail(new Error('This browser can’t play that video.'));
      });
      it.video = video;
    });
    const video = it?.video;
    if (!video) return 0;
    const wanted = placeIn(time, speed, video.duration, loop > 0.5);
    if (!this.keeper.isRecording) {
      const isMoving = this.keeper.isPlaying && speed > 0.06 && (loop > 0.5 || time * speed < video.duration);
      if (isMoving && video.paused) void video.play().catch(() => {});
      if (!isMoving && !video.paused) video.pause();
      if (speed > 0.06) video.playbackRate = Math.min(16, speed);
      if (Math.abs(video.currentTime - wanted) > (isMoving ? 0.25 : 0.02) && !video.seeking) video.currentTime = wanted;
    }
    return this.film(it, video, fit);
  }

  private async play(it: Thing & Partial<Film>, stream: MediaStream) {
    endWith(it, stream);
    const video = videoOf(it, { srcObject: stream });
    await video.play();
    it.video = video;
  }
  camera(node: FlowNode, [fit, mirror]: Float32Array): number {
    const it = this.keeper.of<Film>(node);
    this.keeper.start(node.id, it, async () =>
      this.play(it, await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } } })),
    );
    return it.video ? this.film(it, it.video, fit, mirror > 0.5) : it.texture;
  }
  window(node: FlowNode, [fit]: Float32Array): number {
    const it = this.keeper.find<Film>(node.id);
    return it?.video ? this.film(it, it.video, fit) : 0;
  }
  /** Asks which window to show. The browser only lets a click do that. */
  async chooseWindow(node: FlowNode) {
    const stream = await share({ video: { frameRate: 60 } });
    if (!stream) return;
    this.keeper.forget(node.id);
    await this.play(this.keeper.of<Film>(node), stream);
  }

  /** Takes each video to where it has to be for a frame of a recording. */
  async prepare(nodes: FlowNode[], time: number) {
    await Promise.all(
      nodes.map(async ({ id, clip, settings }) => {
        const video = this.keeper.find<Film>(id)?.video;
        const local = time - (clip?.[0] ?? 0);
        if (!video || local < 0) return;
        video.pause();
        const wanted = placeIn(local, Number(settings.speed), video.duration, Boolean(settings.loop));
        if (Math.abs(video.currentTime - wanted) < 0.001) return;
        await new Promise<void>((done) => {
          video.onseeked = () => done();
          video.currentTime = wanted;
        });
      }),
    );
  }
}
