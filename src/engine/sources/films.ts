/** Sources whose picture moves by itself: videos, cameras and windows. The page plays them and sends their pictures. */
import type { FlowNode } from '../../flow/types.ts';
import type { Still } from '../sides.ts';
import { fitted, placeIn, type Keeper, type Thing } from './keeper.ts';

interface Film {
  /** Its number, which the page knows it by. */
  film: number;
  /** In seconds, for a video. */
  duration: number;
  /** A picture that came and isn't on the graphics card yet, and if one was asked for. */
  next?: Still;
  isAsked: boolean;
  /** The last picture in its own size. */
  raw: { texture: number; width: number; height: number };
}
const sizeOf = (it: Still) => ('displayWidth' in it ? [it.displayWidth, it.displayHeight] : [it.width, it.height]);

export class Films {
  private readonly films = new Map<number, Thing & Partial<Film>>();
  private count = 0;

  constructor(private readonly keeper: Keeper) {}

  /** Gives it a number, and lets go of it along with its node. */
  private number(it: Thing & Partial<Film>, film = ++this.count) {
    it.film = film;
    this.films.set(film, it);
    it.onEnd(() => {
      this.films.delete(film);
      this.keeper.page.tell('endFilm', film);
      it.next?.close();
      if (it.raw) this.keeper.gpu.drop(it.raw.texture);
    });
    return film;
  }
  /** A picture that the page sent. A recording asks for its own, each for one moment. */
  take(film: number, still: Still) {
    const it = this.films.get(film);
    if (it) it.isAsked = false;
    if (!it || this.keeper.isRecording) return still.close();
    it.next?.close();
    it.next = still;
  }

  /** A picture goes straight to the graphics card, and only when there is a new one. */
  private film(it: Thing & Partial<Film>, how: number, isMirrored = false) {
    const { gpu, page, isRecording } = this.keeper;
    if (it.next) {
      const [width, height] = sizeOf(it.next);
      if (it.raw?.width !== width || it.raw.height !== height) {
        if (it.raw) gpu.drop(it.raw.texture);
        it.raw = { texture: gpu.makeTexture(width, height, 'rgba8unorm'), width, height };
      }
      gpu.upload(it.next, it.raw.texture);
      it.next.close();
      it.next = undefined;
    }
    if (!it.isAsked && !isRecording) {
      it.isAsked = true;
      page.tell('next', it.film!);
    }
    if (!it.raw) return it.texture;
    const { width: w, height: h } = this.keeper.flow;
    const size = fitted(how, [it.raw.width, it.raw.height], [w, h]);
    const [across, up] = [size[0] / w, size[1] / h];
    gpu.fit(it.raw.texture, this.keeper.textureOf(it), isMirrored ? -across : across, up);
    return it.texture;
  }

  video(node: FlowNode, [fit, speed, loop]: Float32Array, time: number): number {
    const { keeper } = this;
    const it = keeper.fromFile<Film>(node, async (file, it) => {
      it.duration = await keeper.page.ask('video', this.number(it), file);
    });
    if (it?.duration === undefined) return 0;
    if (!keeper.isRecording) {
      const isMoving = keeper.isPlaying && speed > 0.06 && (loop > 0.5 || time * speed < it.duration);
      keeper.page.tell('steer', it.film!, placeIn(time, speed, it.duration, loop > 0.5), isMoving, speed);
    }
    return this.film(it, fit);
  }
  camera(node: FlowNode, [fit, mirror]: Float32Array): number {
    const { keeper } = this;
    const it = keeper.of<Film>(node);
    keeper.start(node.id, it, () => keeper.page.ask('camera', this.number(it)));
    return it.isLoading ? it.texture : this.film(it, fit, mirror > 0.5);
  }
  window(node: FlowNode, [fit]: Float32Array): number {
    const it = this.keeper.find<Film>(node.id);
    return it?.film ? this.film(it, fit) : 0;
  }
  /** Someone chose a window for a node, or for one that has gone since. */
  takeWindow(node: FlowNode | undefined, film: number) {
    if (!node) return this.keeper.page.tell('endFilm', film);
    this.keeper.forget(node.id);
    this.number(this.keeper.of<Film>(node), film);
  }

  /** Takes each video to where it has to be for a frame of a recording. */
  async prepare(nodes: FlowNode[], time: number) {
    await Promise.all(
      nodes.map(async ({ id, clip, settings }) => {
        const it = this.keeper.find<Film>(id);
        const local = time - (clip?.[0] ?? 0);
        if (it?.duration === undefined || local < 0) return;
        const wanted = placeIn(local, Number(settings.speed), it.duration, Boolean(settings.loop));
        const still = await this.keeper.page.ask('stillAt', it.film!, wanted);
        if (it.isGone) return still.close();
        it.next?.close();
        it.next = still;
      }),
    );
  }
}
