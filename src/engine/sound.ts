/**
 * The engine's half of sound: the samples of each frame, in and out. Everything is at one rate, so that a second is the
 * same number of samples everywhere. `page/sound.ts` has what plays and hears them.
 */
import type { Link } from './link.ts';
import type { PageSide } from './sides.ts';

export const RATE = 48_000;
/** A frame's sound starts this far behind what was heard last, so that a frame that is early has enough. */
const BEHIND = RATE * 0.04;

/** A live sound: room for its last second. */
export class Ear {
  private readonly room = new Float32Array(RATE);
  /** How many samples came, and up to where each node has them. */
  private count = 0;
  private readonly readers = new Map<number, number>();

  constructor(sound: MessagePort) {
    sound.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      for (let i = 0; i < data.length; i++) this.room[(this.count + i) % RATE] = data[i];
      this.count += data.length;
    };
  }
  /** The next samples for a node, right after the ones that it got before. */
  hear(node: number, count: number, gain: number, isMoving: boolean): Float32Array {
    const part = new Float32Array(count);
    let from = this.readers.get(node) ?? -1;
    // At the start, and when a node waited or was too fast, it takes a new place.
    if (from < 0 || from + count > this.count || this.count - from > BEHIND + RATE * 0.2)
      from = this.count - count - BEHIND;
    if (from < 0) return part;
    for (let i = 0; i < count; i++) part[i] = this.room[(from + i) % RATE] * gain;
    if (isMoving) this.readers.set(node, from + count);
    return part;
  }
}

export class Sound {
  /** If the browser lets sound out. */
  isAllowed = false;
  private readonly speakers = new Map<number, MessagePort>();
  /** The last volume of each speaker. */
  private readonly volumes = new Map<number, number>();
  private microphone: Ear | null = null;
  /** While recording, sound goes here in place of the speakers. */
  captured: { left: Float32Array[]; right: Float32Array[] } | null = null;

  constructor(
    private readonly page: Link<PageSide>,
    private readonly onProblem: (node: number, text: string) => void,
  ) {}

  speak(node: number, left: Float32Array, right: Float32Array, volume: number) {
    // Over the frame, from the volume before, as a step would click.
    const before = this.volumes.get(node) ?? volume;
    const change = (volume - before) / left.length;
    this.volumes.set(node, volume);
    const [l, r] = [left, right].map((it) =>
      it.map((x, i) => Math.max(-1, Math.min(1, x * (before + change * (i + 1))))),
    );
    if (this.captured) {
      this.captured.left.push(l);
      this.captured.right.push(r);
      return;
    }
    if (!this.isAllowed) return;
    let speaker = this.speakers.get(node);
    if (!speaker) {
      const { port1, port2 } = new MessageChannel();
      this.page.tell('speaker', node, port2);
      this.speakers.set(node, (speaker = port1));
    }
    speaker.postMessage([l, r], [l.buffer, r.buffer] as Transferable[]);
  }
  /** Stops what is still waiting, and lets go of speakers whose nodes are gone. */
  hush(nodes?: Set<number>) {
    for (const [id, it] of this.speakers) {
      if (!nodes) it.postMessage(null);
      else if (!nodes.has(id)) {
        this.page.tell('endSpeaker', id);
        it.close();
        this.speakers.delete(id);
        this.volumes.delete(id);
      }
    }
  }

  /** The last samples that the microphone heard. */
  listen(node: number, count: number, gain: number, isMoving: boolean): Float32Array {
    if (!this.microphone) {
      const { port1, port2 } = new MessageChannel();
      const mine = (this.microphone = new Ear(port1));
      const tell = (text: string) => {
        if (this.microphone === mine) this.onProblem(node, text);
      };
      this.page.ask('microphone', port2).then(
        () => tell(''),
        (error: Error) => tell(`No microphone: ${error.message}`),
      );
    }
    return this.microphone.hear(node, count, gain, isMoving);
  }
  /** Turns the microphone off, and lets a new node ask again. */
  deafen() {
    if (this.microphone) this.page.tell('deafen');
    this.microphone = null;
  }
}
