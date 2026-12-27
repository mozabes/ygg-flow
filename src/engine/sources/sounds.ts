/** Sources that are heard: the microphone, another tab, and sound files. */
import type { FlowNode } from '../../flow/types.ts';
import { RATE, decodeSound, type Ear, type Sound } from '../sound.ts';
import type { Write } from './controls.ts';
import { endWith, share } from './films.ts';
import type { Keeper } from './keeper.ts';

type Heard = { ear: Ear };
interface Played {
  sound: AudioBuffer;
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
    return ear ? write(RATE, [this.sound.hear(ear, id, samplesIn(dt), gain, dt > 0)]) : 0;
  }
  hearsTab(id: number) {
    return !!this.keeper.find<Heard>(id)?.ear;
  }
  /** Asks which tab to hear. It goes on playing as it did. */
  async chooseTab(node: FlowNode) {
    const { id } = node;
    // A tab only gives its sound along with its picture, so that is kept small. With a low frame rate too, Chrome goes
    // to the tab after all.
    const wanted = {
      video: { width: 16, height: 16 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
    };
    const stream = await share(wanted);
    if (!stream) return;
    const [track] = stream.getAudioTracks();
    this.keeper.forget(id);
    if (!track) {
      stream.getTracks().forEach((it) => it.stop());
      return this.keeper.onProblem(
        id,
        'That came without sound. Choose a tab, not a window, and turn on its sound in the same box.',
      );
    }
    const it = this.keeper.of<Heard>(node);
    it.isSound = true;
    endWith(it, stream);
    it.ear = this.sound.ear(stream);
    track.onended = () => {
      if (it.isGone) return;
      this.keeper.forget(id);
      this.keeper.onProblem(id, 'The tab is no longer shared.');
    };
    this.keeper.onProblem(id, '');
  }

  audio(node: FlowNode, [gain, loop]: Float32Array, time: number, dt: number, write: Write): number {
    const it = this.keeper.fromFile<Played>(node, async (file, it) => (it.sound = await decodeSound(file)));
    if (!it?.sound) return 0;
    // The engine's time is rounded, by more than a sample after a while. So a frame goes on where the last one ended.
    const count = samplesIn(dt);
    const total = it.sound.length;
    let from = Math.round(time * RATE);
    if (it.next !== undefined && Math.abs(from - it.next) <= 16) from = it.next;
    const before = it.gain ?? gain;
    if (dt > 0) [it.next, it.gain] = [from + count, gain];
    const channels = [0, Math.min(1, it.sound.numberOfChannels - 1)].map((c) => {
      const all = it.sound!.getChannelData(c);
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
  /** The whole sound of a node, for the drawing on the timeline. */
  soundOf(id: number) {
    return this.keeper.find<Played>(id)?.sound;
  }
}
