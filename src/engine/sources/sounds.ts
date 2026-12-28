/** Sources that are heard: the microphone, another tab, and sound files. */
import type { FlowNode } from '../../flow/types.ts';
import { Ear, RATE, type Sound } from '../sound.ts';
import type { Write } from './controls.ts';
import type { Keeper } from './keeper.ts';

type Heard = { ear: Ear };
interface Played {
  sound: { length: number; channels: Float32Array[] };
  /** Where the next frame of it starts, and how loud the last one was. */
  next: number;
  gain: number;
}
const samplesIn = (dt: number) => Math.max(1, Math.round(dt * RATE));

export class Sounds {
  constructor(
    private readonly keeper: Keeper,
    private readonly sound: Sound,
  ) {}

  microphone({ id }: FlowNode, [gain]: Float32Array, dt: number, write: Write) {
    return write(RATE, [this.sound.listen(id, samplesIn(dt), gain, dt > 0)]);
  }
  tab({ id }: FlowNode, [gain]: Float32Array, dt: number, write: Write) {
    const ear = this.keeper.find<Heard>(id)?.ear;
    return ear ? write(RATE, [ear.hear(id, samplesIn(dt), gain, dt > 0)]) : 0;
  }
  /** Someone chose a tab for a node, or for one that has gone since. */
  takeTab(node: FlowNode | undefined, tab: number, sound: MessagePort) {
    const { keeper } = this;
    if (!node) return keeper.page.tell('endTab', tab);
    keeper.forget(node.id);
    const it = keeper.of<Heard>(node);
    it.isSound = true;
    it.ear = new Ear(sound);
    it.onEnd(() => keeper.page.tell('endTab', tab));
    keeper.onProblem(node.id, '');
  }

  audio(node: FlowNode, [gain, loop]: Float32Array, time: number, dt: number, write: Write): number {
    const it = this.keeper.fromFile<Played>(node, async (file, it) => {
      it.onEnd(() => this.keeper.page.tell('endSound', node.id));
      const [length, ...channels] = await this.keeper.page.ask('decode', node.id, file);
      it.sound = { length, channels: channels.map((all) => new Float32Array(all)) };
    });
    if (!it?.sound) return 0;
    // The engine's time is rounded, by more than a sample after a while. So a frame goes on where the last one ended.
    const count = samplesIn(dt);
    const total = it.sound.length;
    let from = Math.round(time * RATE);
    if (it.next !== undefined && Math.abs(from - it.next) <= 16) from = it.next;
    const before = it.gain ?? gain;
    if (dt > 0) [it.next, it.gain] = [from + count, gain];
    const { channels: sides } = it.sound;
    const channels = [sides[0], sides.at(-1)!].map((all) => {
      const part = new Float32Array(count);
      if (dt > 0)
        for (let i = 0; i < count; i++) {
          const at = from + i;
          part[i] = (loop > 0.5 ? all[at % total] : (all[at] ?? 0)) * (before + ((gain - before) * (i + 1)) / count);
        }
      return part;
    });
    return write(RATE, channels);
  }
  /** The whole sound of a node. */
  soundOf(id: number) {
    return this.keeper.find<Played>(id)?.sound;
  }
}
