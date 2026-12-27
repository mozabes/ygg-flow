/** All that MIDI devices say. The browser is asked for them once a node wants to know. */
export class Midi {
  note = 0;
  strength = 0;
  readonly held = new Set<number>();
  /** By channel and number. Channel 0 has what came last on any of them. */
  readonly knobs = new Map<string, number>();
  /** Those of this frame. */
  presses: { channel: number; note: number; strength: number }[] = [];
  private isAsked = false;

  open(onProblem: (text: string) => void) {
    if (this.isAsked) return;
    this.isAsked = true;
    if (!navigator.requestMIDIAccess) return onProblem('This browser has no MIDI.');
    navigator.requestMIDIAccess().then(
      (access) => {
        const listen = () =>
          access.inputs.forEach((input) => {
            input.onmidimessage = ({ data }) => data && this.take(data);
          });
        access.onstatechange = listen;
        listen();
      },
      () => onProblem('The browser didn’t allow MIDI.'),
    );
  }

  private take([status, a, b = 0]: Uint8Array) {
    if (a === undefined) return;
    const kind = status >> 4;
    const channel = (status & 15) + 1;
    const strength = b / 127;
    if (kind === 9 && b > 0) {
      Object.assign(this, { note: a, strength });
      this.held.add(a);
      this.presses.push({ channel, note: a, strength });
    } else if (kind === 8 || kind === 9) this.held.delete(a);
    else if (kind === 11) for (const it of [channel, 0]) this.knobs.set(`${it} ${a}`, strength);
  }
}
