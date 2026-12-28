/** The page's half of videos, cameras and windows: a worker can't play them, so it gets their pictures. */
import type { Link } from '../link.ts';
import type { EngineSide, Still } from '../sides.ts';

interface Film {
  video: HTMLVideoElement;
  /** There is a picture that the engine doesn't have, and it wants the next one. */
  isNew: boolean;
  isWanted: boolean;
  end(): void;
}
const stop = (stream: MediaStream) => stream.getTracks().forEach((it) => it.stop());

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

/** What a video shows now. It stays on the graphics card, unless the video is turned or stretched. */
function stillOf(video: HTMLVideoElement): Still | Promise<Still> {
  const frame = new VideoFrame(video, { timestamp: 0 });
  const { width, height } = frame.visibleRect!;
  if (width === video.videoWidth && height === video.videoHeight) return frame;
  frame.close();
  return createImageBitmap(video);
}

export class PageFilms {
  private readonly films = new Map<number, Film>();
  /** Those that went while they were still opening. */
  private readonly ended = new Set<number>();
  /** Windows are chosen here, and all other films start with the engine, which counts up. */
  private windows = 0;

  constructor(private readonly engine: () => Link<EngineSide>) {}

  /** Once it can play. If it isn't wanted any more by then, it ends. */
  private keep(id: number, video: HTMLVideoElement, end: () => void) {
    const film: Film = { video, isNew: true, isWanted: false, end };
    if (this.ended.delete(id)) return end();
    this.films.set(id, film);
    const watch = () =>
      video.requestVideoFrameCallback(() => {
        if (this.films.get(id) !== film) return;
        film.isNew = true;
        void this.give(id);
        watch();
      });
    watch();
  }
  private async give(id: number) {
    const it = this.films.get(id);
    if (!it?.isNew || !it.isWanted || it.video.readyState < 2 || !it.video.videoWidth) return;
    it.isNew = it.isWanted = false;
    try {
      this.engine().tell('still', id, await stillOf(it.video));
    } catch {
      // The next one may work.
      it.isWanted = true;
    }
  }
  private make = (from: Partial<HTMLVideoElement>) =>
    Object.assign(document.createElement('video'), { muted: true, playsInline: true, ...from });

  async video(id: number, file: Blob): Promise<number> {
    const url = URL.createObjectURL(file);
    const video = this.make({ src: url, preload: 'auto' });
    await new Promise((done, fail) => {
      video.oncanplay = done;
      video.onerror = () => fail(new Error('This browser can’t play that video.'));
    });
    video.oncanplay = null;
    this.keep(id, video, () => {
      video.pause();
      URL.revokeObjectURL(url);
    });
    return video.duration;
  }
  private async play(id: number, stream: MediaStream) {
    if (this.ended.delete(id)) return stop(stream);
    const video = this.make({ srcObject: stream });
    await video.play();
    this.keep(id, video, () => {
      video.pause();
      stop(stream);
    });
  }
  async camera(id: number) {
    await this.play(
      id,
      await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 } },
      }),
    );
  }
  /** Asks which window to show. The browser only lets a click do that. */
  async choose(node: number) {
    const stream = await share({ video: { frameRate: 60 } });
    if (!stream) return;
    const id = --this.windows;
    await this.play(id, stream);
    this.engine().tell('window', node, id);
  }

  next(id: number) {
    const it = this.films.get(id);
    if (!it) return;
    it.isWanted = true;
    void this.give(id);
  }
  steer(id: number, wanted: number, isMoving: boolean, speed: number) {
    const video = this.films.get(id)?.video;
    if (!video) return;
    if (isMoving && video.paused) void video.play().catch(() => {});
    if (!isMoving && !video.paused) video.pause();
    if (speed > 0.06) video.playbackRate = Math.min(16, speed);
    if (Math.abs(video.currentTime - wanted) > (isMoving ? 0.25 : 0.02) && !video.seeking) video.currentTime = wanted;
  }
  async stillAt(id: number, wanted: number): Promise<Still> {
    const it = this.films.get(id);
    if (!it) throw new Error('That video is gone.');
    const { video } = it;
    video.pause();
    if (Math.abs(video.currentTime - wanted) >= 0.001)
      await new Promise<void>((done) => {
        video.onseeked = () => done();
        video.currentTime = wanted;
      });
    return stillOf(video);
  }
  close() {
    for (const id of this.films.keys()) this.end(id);
  }
  end(id: number) {
    const it = this.films.get(id);
    if (!it) return void this.ended.add(id);
    it.end();
    this.films.delete(id);
  }
}
