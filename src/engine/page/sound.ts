/**
 * The page's half of sound: what a browser only has here. The samples go between the engine's worker and the sound's
 * thread, past the page, so a page that is busy can't be heard.
 */
import { RATE } from '../sound.ts';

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
    this.port.onmessage = ({ data }) => { data.onmessage = (it) => this.take(it.data); };
  }
  take(data) {
      if (!data) { this.read = this.write; this.isPlaying = this.isStarved = false; return; }
      // It ran dry for a moment, so from now on more is kept. After a longer rest it was only paused.
      if (this.isStarved && this.idle < RATE * 0.4) this.wanted = Math.min(this.wanted * 1.5, RATE * 0.25);
      this.isStarved = false;
      data.forEach((part, side) => { for (let i = 0; i < part.length; i++) this.sides[side][(this.write
        + i) % RATE] = part[i]; });
      this.write += data[0].length;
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
/** Gives all that it hears to the engine, in pieces. */
registerProcessor('flow-ear', class extends AudioWorkletProcessor {
  constructor() { super(); this.part = new Float32Array(512); this.count = 0;
    this.port.onmessage = ({ data }) => { this.to = data; }; }
  process([[heard]]) {
    if (!heard) return true;
    this.part.set(heard, this.count);
    this.count += heard.length;
    if (this.count >= this.part.length) { this.to?.postMessage(this.part); this.count = 0; }
    return true;
  }
});`;

/** The loudest sample of each `BLOCK` in a sound, for its drawing on the timeline. */
export const BLOCK = 128;
export interface Loudness {
  /** How many samples the sound has. */
  length: number;
  loudest: Float32Array;
}
function loudnessOf(sound: AudioBuffer): Loudness {
  const all = sound.getChannelData(0);
  const loudest = Float32Array.from({ length: Math.ceil(all.length / BLOCK) }, (_, block) => {
    let most = 0;
    for (let i = block * BLOCK; i < Math.min(all.length, (block + 1) * BLOCK); i++)
      most = Math.max(most, Math.abs(all[i]));
    return most;
  });
  return { length: all.length, loudest };
}

interface Heard {
  stream: MediaStream;
  /** Kept, as a browser may throw away a node that nothing holds. */
  source?: MediaStreamAudioSourceNode;
}
const stop = (stream?: MediaStream) => stream?.getTracks().forEach((it) => it.stop());

export class PageSound {
  private context: AudioContext | null = null;
  /** All speakers go through this. It is only for the ears: recordings and what listens to the sound don't change. */
  private loudness: GainNode | null = null;
  volume = 1;
  isMuted = false;
  private readonly speakers = new Map<number, AudioWorkletNode>();
  private isReady = false;
  private ready: Promise<unknown> = Promise.resolve();
  private microphone: Heard | null = null;
  /** Set while there is, or may be, a microphone: what the browser was last asked. */
  private asked: object | null = null;
  /** By their own numbers, as a node can get another one. */
  private readonly tabs = new Map<number, Heard & { node: number }>();
  /** Of the files that nodes play. */
  private readonly files = new Map<number, { drawing?: Loudness }>();

  /** `onAllowed` hears when the browser lets sound out, and when it no longer does. */
  constructor(private readonly onAllowed: (isAllowed: boolean) => void) {}

  private open(): AudioContext {
    if (!this.context) {
      const context = (this.context = new AudioContext({ sampleRate: RATE, latencyHint: 'balanced' }));
      this.loudness = new GainNode(context, { gain: this.gain });
      this.loudness.connect(context.destination);
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      const tell = () => this.onAllowed(this.isAllowed && this.isReady);
      context.addEventListener('statechange', tell);
      this.ready = context.audioWorklet
        .addModule(url)
        .then(() => {
          this.isReady = true;
          tell();
        })
        .finally(() => URL.revokeObjectURL(url));
    }
    return this.context;
  }
  close() {
    this.deafen();
    for (const id of this.tabs.keys()) this.endTab(id);
    void this.context?.close();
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

  /** Plays what comes over `sound` in pieces of a frame each. */
  speaker(node: number, sound: MessagePort) {
    this.endSpeaker(node);
    const speaker = new AudioWorkletNode(this.open(), 'flow-speaker', { outputChannelCount: [2] });
    speaker.port.postMessage(sound, [sound]);
    speaker.connect(this.loudness!);
    this.speakers.set(node, speaker);
  }
  endSpeaker(node: number) {
    this.speakers.get(node)?.disconnect();
    this.speakers.delete(node);
  }

  /** Sends what a stream has over `sound`. */
  private async hear(heard: Heard, sound: MessagePort) {
    const context = this.open();
    const source = (heard.source = context.createMediaStreamSource(heard.stream));
    await this.ready;
    const ear = new AudioWorkletNode(context, 'flow-ear', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    ear.port.postMessage(sound, [sound]);
    source.connect(ear);
  }
  async listen(sound: MessagePort) {
    const request = (this.asked = {});
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: plain });
    // The last Microphone node went while the browser was asking.
    if (this.asked !== request) return stop(stream);
    this.microphone = { stream };
    await this.hear(this.microphone, sound);
  }
  /** Turns the microphone off, and lets a new node ask again. */
  deafen() {
    stop(this.microphone?.stream);
    this.microphone = this.asked = null;
  }

  async listenToTab(tab: number, node: number, stream: MediaStream, sound: MessagePort) {
    const heard = { node, stream };
    this.tabs.set(tab, heard);
    await this.hear(heard, sound);
  }
  endTab(tab: number) {
    stop(this.tabs.get(tab)?.stream);
    this.tabs.delete(tab);
  }
  hasTab(tab: number) {
    return this.tabs.has(tab);
  }
  hearsTab(node: number) {
    return [...this.tabs.values()].some((it) => it.node === node);
  }

  async decode(node: number, file: Blob): Promise<[length: number, ...channels: ArrayBuffer[]]> {
    const mine: { drawing?: Loudness } = {};
    this.files.set(node, mine);
    const sound = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer());
    mine.drawing = loudnessOf(sound);
    const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, i) =>
      sound.getChannelData(i).slice(),
    );
    return [sound.length, ...sides.map((it) => it.buffer)];
  }
  endSound(node: number) {
    this.files.delete(node);
  }
  /** The whole sound of a node, for the drawing on the timeline. */
  drawingOf(node: number): Loudness | undefined {
    return this.files.get(node)?.drawing;
  }
}
