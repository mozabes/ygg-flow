import type { Gpu } from './gpu/gpu.ts';
import type { Answer, LookKind, Seen } from './looker.worker.ts';

const MODELS: Record<LookKind, string> = { hands: 'hands.task', body: 'body.task', people: 'people.tflite' };
/** The body's joints that get channels, by their number in the model: on the left of the body, and on the right. */
const JOINTS = [
  [0, 0],
  [15, 16],
  [16, 15],
  [27, 28],
  [28, 27],
];
/** Across, up, open, pinch and seen. */
const EACH = 5;
const PALM = [0, 5, 9, 13, 17];

/**
 * Looks at the pictures of one node, one at a time and beside the page's own work. What it sees comes a few frames
 * later.
 */
export class Looker {
  /** How many pictures it was given, and how many it is done with. */
  sent = 0;
  done = 0;
  mask = 0;
  readonly ready: Promise<void>;
  private worker = new Worker(new URL('./looker.worker.ts', import.meta.url), { type: 'module' });
  private canvas: OffscreenCanvas;
  private context: GPUCanvasContext;
  private isReady = false;
  private last = 0;
  private stamp = 0;
  private come = () => {};
  /** Where the places are now, and where they go to. */
  private now: number[][] = [];
  private goal: number[][] = [];
  private channels: number[];
  private aims: number[];

  constructor(
    private gpu: Gpu,
    readonly kind: LookKind,
    private count: number,
    width: number,
    height: number,
    base: string,
    onProblem: (text: string) => void,
  ) {
    const scale = 512 / Math.max(width, height);
    this.canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    this.context = gpu.openCanvas(this.canvas);
    this.channels = new Array(kind === 'hands' ? count * EACH : JOINTS.length * 2 + 1).fill(0);
    this.aims = [...this.channels];
    this.ready = new Promise((ready) => {
      this.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ('seen' in data) this.take(data.seen);
        if ('problem' in data) onProblem(`It can’t look at pictures: ${data.problem}`);
        else this.isReady = true;
        ready();
        if (this.sent > this.done) this.done++;
        this.come();
      };
      this.worker.onerror = (it) => {
        onProblem(`It can’t look at pictures: ${it.message || 'it didn’t load'}`);
        ready();
        this.come();
      };
    });
    this.worker.postMessage({ kind, count, model: new URL(`models/${MODELS[kind]}`, base).href });
  }

  /** Looks at a picture of this frame, unless it is still busy. Resolves once it has seen it. */
  look(picture: number, isRecording: boolean): Promise<void> | null {
    const now = performance.now();
    // A camera has 30 pictures a second.
    if (!this.isReady || this.sent > this.done || (!isRecording && now - this.last < 30)) return null;
    this.last = now;
    this.sent++;
    this.stamp = Math.max(this.stamp + 1, isRecording ? this.stamp + 16 : Math.round(now));
    this.gpu.show(picture, this.context);
    return new Promise((done) => {
      this.come = done;
      this.gpu.afterwards(() => {
        const bitmap = this.canvas.transferToImageBitmap();
        this.worker.postMessage({ picture: bitmap, time: this.stamp }, [bitmap]);
      });
    });
  }

  private take(seen: Seen) {
    if ('mask' in seen) {
      this.mask ||= this.gpu.makeTexture(seen.mask.width, seen.mask.height);
      this.gpu.upload(seen.mask, this.mask);
      return seen.mask.close();
    }
    const { places, hands } = seen;
    if (this.kind === 'body') {
      this.goal = places;
      this.aims[JOINTS.length * 2] = places.length ? 1 : 0;
      return;
    }
    // A hand stays the first or the second one for as long as it is seen.
    const middle = (it: number[]) =>
      [0, 1].map((k) => PALM.reduce((n, joint) => n + it[joint * 3 + k], 0) / PALM.length);
    const found = places.map((it, i) => ({ it, at: middle(it), more: hands[i] })).sort((a, b) => a.at[0] - b.at[0]);
    const goal: number[][] = new Array(this.count).fill([]);
    const give = (slot: number, one: (typeof found)[0]) => {
      goal[slot] = one.it;
      found.splice(found.indexOf(one), 1);
      this.aims.splice(slot * EACH, EACH, one.at[0] * 2 - 1, 1 - one.at[1] * 2, one.more[0], one.more[1], 1);
    };
    const before = this.goal.map((it, slot) => ({ slot, at: it.length ? middle(it) : null })).filter((it) => it.at);
    const pairs = before
      .flatMap(({ slot, at }) =>
        found.map((one) => ({ slot, one, far: Math.hypot(one.at[0] - at![0], one.at[1] - at![1]) })),
      )
      .sort((a, b) => a.far - b.far);
    for (const { slot, one } of pairs) if (!goal[slot].length && found.includes(one)) give(slot, one);
    for (let slot = 0; slot < this.count; slot++) {
      if (!goal[slot].length && found.length) give(slot, found[0]);
      if (!goal[slot].length) this.aims[slot * EACH + EACH - 1] = 0;
    }
    this.goal = goal;
  }

  /** The channels of this frame and all places, on their way to what was last seen. */
  signal(dt: number, smooth: number, isMirrored: boolean): { channels: number[]; places: number[] } {
    const k = smooth > 0 ? 1 - Math.exp(-dt / smooth) : 1;
    this.now = this.goal.map((goal, i) =>
      goal.map((x, n) => {
        const it = this.now[i]?.length ? this.now[i][n] : x;
        return it + (x - it) * k;
      }),
    );
    if (this.kind === 'body') {
      if (this.now[0]?.length)
        JOINTS.forEach((pair, i) => {
          const at = pair[isMirrored ? 1 : 0] * 3;
          this.aims[i * 2] = this.goal[0][at] * 2 - 1;
          this.aims[i * 2 + 1] = 1 - this.goal[0][at + 1] * 2;
        });
    }
    const each = this.kind === 'hands' ? EACH : this.channels.length;
    this.channels = this.channels.map((it, i) => {
      const seen = i - (i % each) + each - 1;
      // It jumps to a hand that wasn't there before.
      return i === seen || !this.channels[seen] ? this.aims[i] : it + (this.aims[i] - it) * k;
    });
    return { channels: this.channels, places: this.now.flat() };
  }

  destroy() {
    this.worker.terminate();
    this.come();
    if (this.mask) this.gpu.drop(this.mask);
  }
}
