/** Sound in and out. Everything is at one rate, so that a second is the same number of samples everywhere. */
export const RATE = 48_000;

const WORKLET = `registerProcessor('flow-speaker', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(${RATE}); this.right = new Float32Array(${RATE});
    this.read = 0; this.write = 0; this.isPlaying = false;
    this.port.onmessage = ({ data }) => {
      if (!data) { this.read = this.write; this.isPlaying = false; return; }
      const [left, right] = data;
      for (let i = 0; i < left.length; i++) { const at = (this.write + i) % ${RATE}; this.left[at] = left[i]; this.right[at] = right[i]; }
      this.write += left.length;
      // Far behind is worse than a small jump.
      if (this.write - this.read > ${RATE * 0.25}) this.read = this.write - ${RATE * 0.06};
    };
  }
  process(_, [out]) {
    const waiting = this.write - this.read, size = out[0].length;
    if (!this.isPlaying && waiting >= ${RATE * 0.05}) this.isPlaying = true;
    if (this.isPlaying && waiting < size) this.isPlaying = false;
    if (this.isPlaying) {
      for (let i = 0; i < size; i++) { const at = (this.read + i) % ${RATE}; out[0][i] = this.left[at]; if (out[1]) out[1][i] = this.right[at]; }
      this.read += size;
    }
    return true;
  }
});`;

export async function decodeSound(file: Blob): Promise<AudioBuffer> {
  return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer());
}

/** A live sound, and room for its last samples. */
export interface Ear {
  /** Kept, as a browser may throw away a node that nothing holds. */
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  stream: MediaStream;
  room: Float32Array<ArrayBuffer>;
}

export class Sound {
  private context: AudioContext | null = null;
  private speakers = new Map<number, AudioWorkletNode>();
  private isReady = false;
  private microphone: Ear | null = null;
  private asked = false;
  /** While recording, sound goes here in place of the speakers. */
  captured: { left: Float32Array[]; right: Float32Array[] } | null = null;

  constructor(private onProblem: (node: number, text: string) => void) {}

  private open(): AudioContext {
    if (!this.context) {
      const context = (this.context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }));
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      void context.audioWorklet.addModule(url).then(() => (this.isReady = true)).finally(() => URL.revokeObjectURL(url));
    }
    return this.context;
  }
  /** Browsers only let sound start from a click or a key. */
  allow() {
    void this.open().resume();
  }
  get isAllowed() {
    return this.context?.state === 'running';
  }

  speak(node: number, left: Float32Array, right: Float32Array, volume: number) {
    const [l, r] = [left, right].map((it) => it.map((x) => Math.max(-1, Math.min(1, x * volume))));
    if (this.captured) {
      this.captured.left.push(l);
      this.captured.right.push(r);
      return;
    }
    if (!this.isAllowed || !this.isReady) return;
    let speaker = this.speakers.get(node);
    if (!speaker) {
      speaker = new AudioWorkletNode(this.context!, 'flow-speaker', { outputChannelCount: [2] });
      speaker.connect(this.context!.destination);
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
      }
    }
  }

  /** The last samples that the microphone heard. */
  listen(node: number, count: number, gain: number): Float32Array {
    if (!this.microphone) {
      if (!this.asked) {
        this.asked = true;
        const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        navigator.mediaDevices.getUserMedia({ audio: plain }).then((stream) => {
          this.microphone = this.ear(stream);
          this.onProblem(node, '');
        }, (error) => this.onProblem(node, `No microphone: ${error.message}`));
      }
      return new Float32Array(count);
    }
    return this.hear(this.microphone, count, gain);
  }
  ear(stream: MediaStream): Ear {
    const context = this.open(), analyser = new AnalyserNode(context, { fftSize: 8192 }), source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    return { source, analyser, stream, room: new Float32Array(8192) };
  }
  hear({ analyser, room }: Ear, count: number, gain: number): Float32Array {
    analyser.getFloatTimeDomainData(room);
    return room.slice(-Math.min(count, 8192)).map((x) => x * gain);
  }
  /** Turns the microphone off, and lets a new node ask again. */
  deafen() {
    this.microphone?.stream.getTracks().forEach((it) => it.stop());
    this.microphone = null;
    this.asked = false;
  }
}
