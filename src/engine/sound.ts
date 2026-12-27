/** Sound in and out. Everything is at one rate, so that a second is the same number of samples everywhere. */
export const RATE = 48_000;

const WORKLET = `
const RATE = ${RATE}, FADE = 256;
/** Plays what comes in pieces of a frame each. It keeps a little waiting,
  and more once frames turned out to come late. */
registerProcessor('flow-speaker', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sides = [new Float32Array(RATE), new Float32Array(RATE)];
    this.last = [0, 0];
    this.read = this.write = this.level = this.gain = this.cross = this.from = this.idle = 0;
    this.wanted = RATE * 0.06; this.speed = 1; this.isPlaying = this.isStarved = false;
    this.port.onmessage = ({ data }) => {
      if (!data) { this.read = this.write; this.isPlaying = this.isStarved = false; return; }
      // It ran dry for a moment, so from now on more is kept. After a longer rest it was only paused.
      if (this.isStarved && this.idle < RATE * 0.4) this.wanted = Math.min(this.wanted * 1.5, RATE * 0.25);
      this.isStarved = false;
      data.forEach((part, side) => { for (let i = 0; i < part.length; i++) this.sides[side][(this.write
        + i) % RATE] = part[i]; });
      this.write += data[0].length;
    };
  }
  /** A sample at a place that can be between two of them. */
  at(side, place) {
    const list = this.sides[side], i = Math.floor(place), t = place - i, b = list[i % RATE];
    if (!t) return b;
    const a = list[(i + RATE - 1) % RATE], c = list[(i + 1) % RATE], d = list[(i + 2) % RATE];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  process(_, [out]) {
    const size = out[0].length;
    let waiting = this.write - this.read;
    if (!this.isPlaying && waiting >= this.wanted) { this.isPlaying = true; this.gain = this.cross = 0; this.speed = 1;
      this.level = waiting; }
    if (this.isPlaying && waiting < size * this.speed + 3) { this.isPlaying = false; this.isStarved = true;
      this.idle = 0; }
    if (!this.isPlaying) {
      this.idle += size;
      for (let i = 0; i < size; i++) for (let side = 0; side < 2; side++) out[side][i] = this.last[side] *= 0.98;
      return true;
    }
    if (waiting > this.wanted + RATE * 0.2) {
      // Far behind is worse than a jump, which goes from one place over to the other.
      this.from = this.read; this.cross = FADE;
      this.read = Math.floor(this.write - this.wanted);
      waiting = this.level = this.write - this.read;
    }
    // The clocks of the screen and the sound differ a bit. A speed that nobody hears makes up for it.
    this.level += (waiting - this.level) * 0.002;
    const off = this.level - this.wanted;
    if (Math.abs(off) > RATE * 0.025) this.speed = off > 0 ? 1.002 : 0.998;
    else if (this.speed !== 1 && Math.abs(off) < RATE * 0.004 && Math.abs(this.read - Math.round(this.read)) < 0.01) {
      this.speed = 1; this.read = Math.round(this.read); }
    for (let i = 0; i < size; i++) {
      this.gain = Math.min(1, this.gain + 1 / FADE);
      const old = this.cross / FADE;
      for (let side = 0; side < 2; side++) {
        const now = this.at(side, this.read);
        out[side][i] = this.last[side] = this.gain * (old ? now + (this.at(side, this.from) - now) * old : now);
      }
      if (this.cross) { this.cross--; this.from += this.speed; }
      this.read += this.speed;
    }
    return true;
  }
});
/** Gives all that it hears to the page, in pieces. */
registerProcessor('flow-ear', class extends AudioWorkletProcessor {
  constructor() { super(); this.part = new Float32Array(512); this.count = 0; }
  process([[heard]]) {
    if (!heard) return true;
    this.part.set(heard, this.count);
    this.count += heard.length;
    if (this.count >= this.part.length) { this.port.postMessage(this.part); this.count = 0; }
    return true;
  }
});`;

export async function decodeSound(file: Blob): Promise<AudioBuffer> {
  return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer());
}

/** A frame's sound starts this far behind what was heard last, so that a frame that is early has enough. */
const BEHIND = RATE * 0.04;

/** A live sound, and room for its last second. */
export interface Ear {
  /** Kept, as a browser may throw away a node that nothing holds. */
  source: MediaStreamAudioSourceNode;
  stream: MediaStream;
  room: Float32Array;
  /** How many samples came, and up to where each node has them. */
  count: number;
  readers: Map<number, number>;
}

export class Sound {
  private context: AudioContext | null = null;
  /** All speakers go through this. It is only for the ears: recordings and what listens to the sound don't change. */
  private loudness: GainNode | null = null;
  volume = 1;
  isMuted = false;
  private speakers = new Map<number, AudioWorkletNode>();
  /** The last volume of each speaker. */
  private volumes = new Map<number, number>();
  private isReady = false;
  private ready: Promise<unknown> = Promise.resolve();
  private microphone: Ear | null = null;
  /** Set while there is, or may be, a microphone: what the browser was last asked. */
  private asked: object | null = null;
  /** While recording, sound goes here in place of the speakers. */
  captured: { left: Float32Array[]; right: Float32Array[] } | null = null;

  constructor(private onProblem: (node: number, text: string) => void) {}

  private open(): AudioContext {
    if (!this.context) {
      const context = (this.context = new AudioContext({ sampleRate: RATE, latencyHint: 'balanced' }));
      this.loudness = new GainNode(context, { gain: this.gain });
      this.loudness.connect(context.destination);
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      this.ready = context.audioWorklet
        .addModule(url)
        .then(() => (this.isReady = true))
        .finally(() => URL.revokeObjectURL(url));
    }
    return this.context;
  }
  /** Ears hear the lower half of a plain slider as nearly the same, so this is its square. */
  private get gain() {
    return this.isMuted ? 0 : this.volume ** 2;
  }
  /** How loud all of it is, from 0 to 1. */
  setVolume(volume: number, isMuted: boolean) {
    [this.volume, this.isMuted] = [volume, isMuted];
    // A step would click.
    if (this.context) this.loudness!.gain.setTargetAtTime(this.gain, this.context.currentTime, 0.015);
  }
  /** Browsers only let sound start from a click or a key. */
  allow() {
    void this.open().resume();
  }
  get isAllowed() {
    return this.context?.state === 'running';
  }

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
    if (!this.isAllowed || !this.isReady) return;
    let speaker = this.speakers.get(node);
    if (!speaker) {
      speaker = new AudioWorkletNode(this.context!, 'flow-speaker', { outputChannelCount: [2] });
      speaker.connect(this.loudness!);
      this.speakers.set(node, speaker);
    }
    speaker.port.postMessage([l, r], [l.buffer, r.buffer] as Transferable[]);
  }
  /** Stops what is still waiting, and lets go of speakers whose nodes are gone. */
  hush(nodes?: Set<number>) {
    for (const [id, it] of this.speakers) {
      if (!nodes) it.port.postMessage(null);
      else if (!nodes.has(id)) {
        it.disconnect();
        this.speakers.delete(id);
        this.volumes.delete(id);
      }
    }
  }

  /** The last samples that the microphone heard. */
  listen(node: number, count: number, gain: number, isMoving: boolean): Float32Array {
    if (!this.microphone) {
      if (!this.asked) {
        const request = (this.asked = {});
        const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        navigator.mediaDevices.getUserMedia({ audio: plain }).then(
          (stream) => {
            // The last Microphone node went while the browser was asking.
            if (this.asked !== request) return stream.getTracks().forEach((it) => it.stop());
            this.microphone = this.ear(stream);
            this.onProblem(node, '');
          },
          (error) => {
            if (this.asked === request) this.onProblem(node, `No microphone: ${error.message}`);
          },
        );
      }
      return new Float32Array(count);
    }
    return this.hear(this.microphone, node, count, gain, isMoving);
  }
  ear(stream: MediaStream): Ear {
    const context = this.open();
    const source = context.createMediaStreamSource(stream);
    const it: Ear = { source, stream, room: new Float32Array(RATE), count: 0, readers: new Map() };
    void this.ready.then(() => {
      const ear = new AudioWorkletNode(context, 'flow-ear', {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      ear.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        for (let i = 0; i < data.length; i++) it.room[(it.count + i) % RATE] = data[i];
        it.count += data.length;
      };
      source.connect(ear);
    });
    return it;
  }
  /** The next samples for a node, right after the ones that it got before. */
  hear(it: Ear, node: number, count: number, gain: number, isMoving: boolean): Float32Array {
    const part = new Float32Array(count);
    let from = it.readers.get(node) ?? -1;
    // At the start, and when a node waited or was too fast, it takes a new place.
    if (from < 0 || from + count > it.count || it.count - from > BEHIND + RATE * 0.2) from = it.count - count - BEHIND;
    if (from < 0) return part;
    for (let i = 0; i < count; i++) part[i] = it.room[(from + i) % RATE] * gain;
    if (isMoving) it.readers.set(node, from + count);
    return part;
  }
  /** Turns the microphone off, and lets a new node ask again. */
  deafen() {
    this.microphone?.stream.getTracks().forEach((it) => it.stop());
    this.microphone = null;
    this.asked = null;
  }
}
