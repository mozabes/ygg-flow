import { createPainter, type Painter } from 'ygg-animation-rattle';
import { fileOf, readShape } from '../flow/shape.ts';
import type { Gpu } from './gpu/gpu.ts';

interface Kept {
  texture: number;
  numbers: Float32Array;
}
const isSame = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((it, i) => it === b[i]);

/**
 * Draws shapes with the ygga player, as small files that are made for the moment. Each node's shape is kept, and only
 * drawn again when it is different. The large pictures and the small ones have a player each, since it keeps surfaces
 * of one size.
 */
export class Shapes {
  private kept = [new Map<number, Kept>(), new Map<number, Kept>()];
  private painters: Painter[] = [];
  private isLoading = false;
  /** How many were drawn. For tests and measurements. */
  drawn = 0;

  constructor(
    private gpu: Gpu,
    private size: [number, number],
    private wait: (job: Promise<unknown>) => void,
  ) {}

  setSize(width: number, height: number, ids: Set<number>) {
    const isNew = width !== this.size[0] || height !== this.size[1];
    this.size = [width, height];
    for (const all of this.kept)
      for (const [id, it] of all)
        if (isNew || !ids.has(id)) {
          this.gpu.drop(it.texture);
          all.delete(id);
        }
  }

  /** A texture with this shape on it, or 0 while the player is still loading. */
  draw(node: number, numbers: Float32Array, isSmall: boolean): number {
    if (!this.painters.length) {
      if (!this.isLoading)
        this.wait(
          Promise.all([0, 1].map(() => createPainter(this.gpu.device as never))).then((it) => {
            this.painters = it;
          }),
        );
      this.isLoading = true;
      return 0;
    }
    const which = isSmall ? 1 : 0;
    const old = this.kept[which].get(node);
    if (old && isSame(old.numbers, numbers)) return old.texture;
    const [width, height] = this.size;
    const scale = isSmall ? Math.min(1, 384 / width, 216 / height) : 1;
    const texture =
      old?.texture ??
      this.gpu.makeTexture(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
        this.gpu.canvasFormat,
      );
    this.kept[which].set(node, { texture, numbers });
    this.painters[which].draw(this.gpu.texture(texture)!, fileOf(readShape(numbers), width, height));
    this.drawn++;
    return texture;
  }
}
