/** What the page's nodes keep: files that were loaded, cameras, players, and the picture of each. */
import type { Flow, FlowNode } from '../../flow/types.ts';
import type { Gpu } from '../gpu/gpu.ts';
import type { Link } from '../link.ts';
import type { PageSide } from '../sides.ts';
import { blobOf } from './text.ts';

/** What one node keeps. Each kind of source adds its own to it. */
export class Thing {
  texture = 0;
  /** Its node is gone, or was changed so that it needs another one. */
  isGone = false;
  isLoading?: boolean;
  /** What its picture was drawn with, so that the same isn't drawn again. */
  drawn?: string;
  /** Sound has no size, so it stays when the project gets another one. */
  isSound = false;
  private ends: (() => void)[] = [];

  constructor(readonly key: string) {}

  /** What has to stop or be freed along with it. Something that was still loading brings more once it is gone. */
  onEnd(end: () => void) {
    if (this.isGone) end();
    else this.ends.push(end);
  }
  end() {
    this.isGone = true;
    this.ends.splice(0).forEach((it) => it());
  }
}

export class Keeper {
  readonly kept = new Map<number, Thing>();
  private loads = new Set<Promise<unknown>>();
  isRecording = false;
  isPlaying = true;

  constructor(
    public flow: Flow,
    readonly gpu: Gpu,
    readonly page: Link<PageSide>,
    /** What addresses start from. In a worker, that would be the worker's own file. */
    readonly base: string,
    readonly onProblem: (node: number, text: string) => void,
  ) {}

  /** A node's thing, made anew when what it is made from has changed. */
  of<T extends object>(node: FlowNode, key = ''): Thing & Partial<T> {
    const old = this.kept.get(node.id);
    if (old?.key === key) return old as Thing & Partial<T>;
    this.forget(node.id);
    const it = new Thing(key);
    it.onEnd(() => this.dropTexture(it));
    this.kept.set(node.id, it);
    return it as Thing & Partial<T>;
  }
  find<T extends object>(id: number): (Thing & Partial<T>) | undefined {
    return this.kept.get(id) as (Thing & Partial<T>) | undefined;
  }
  private dropTexture(it: Thing) {
    if (it.texture) this.gpu.drop(it.texture);
    it.texture = 0;
  }
  forget(id: number) {
    this.kept.get(id)?.end();
    this.kept.delete(id);
  }

  /** Does the job that brings a thing what it needs, once. The node says what went wrong. */
  start(id: number, it: Thing, job: () => Promise<unknown>) {
    if (it.isLoading !== undefined) return;
    it.isLoading = true;
    const tell = (text: string) => {
      if (!it.isGone) this.onProblem(id, text);
    };
    const load = job().then(
      () => tell(''),
      (error) => tell(error instanceof Error ? error.message : String(error)),
    );
    this.wait(
      load.finally(() => {
        it.isLoading = false;
        // Its node went while this was on its way, and this may have brought another texture.
        if (it.isGone) this.dropTexture(it);
      }),
    );
  }
  /** The thing that is made from a file, which `read` gets once. Nothing if the node has no file. */
  fromFile<T extends object>(
    node: FlowNode,
    read: (file: Blob, it: Thing & Partial<T>) => Promise<unknown>,
    more = '',
  ): (Thing & Partial<T>) | null {
    const name = String(node.settings.file ?? '');
    if (!name) return null;
    const it = this.of<T>(node, `${this.fileKey(name)} ${more}`);
    this.start(node.id, it, async () => read(await this.file(name), it));
    return it;
  }
  /** A file by its name in the project, or by its address for the examples' own files. */
  async file(name: string): Promise<Blob> {
    const asset = this.flow.files[name];
    if (asset) return blobOf(asset);
    if (name.startsWith('./')) {
      const answer = await fetch(new URL(name, this.base));
      if (answer.ok) return answer.blob();
    }
    throw new Error(`The file ${name} isn’t in this project.`);
  }
  /** So that the same name with another content is another file. */
  fileKey(name: string) {
    return `${name} ${this.flow.files[name]?.data.length ?? 0}`;
  }

  /** `loaded` waits for this too. */
  wait(job: Promise<unknown>) {
    const load = job.finally(() => this.loads.delete(load));
    this.loads.add(load);
  }
  async loaded() {
    while (this.loads.size) await Promise.all(this.loads);
  }

  /** The texture of a thing, as large as the project. */
  textureOf(it: Thing) {
    return (it.texture ||= this.gpu.makeTexture(this.flow.width, this.flow.height));
  }
}

/** How a picture of one size goes into another: all of it, filling it, or pulled into its shape. */
export function fitted(how: number, [width, height]: [number, number], [w, h]: [number, number]): [number, number] {
  if (how === 2) return [w, h];
  const scale = how === 0 ? Math.min(w / width, h / height) : Math.max(w / width, h / height);
  return [width * scale, height * scale];
}

/** Where a file with this length is, at a time. */
export function placeIn(time: number, speed: number, length: number, loops: boolean) {
  const at = time * speed;
  const whole = Math.max(length, 0.001);
  // Before the start, for what a Repeat runs later.
  return loops ? ((at % whole) + whole) % whole : Math.max(0, Math.min(at, length));
}
