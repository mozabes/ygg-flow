/** Sources that a person or another program moves: the mouse, keys, buttons, gamepads, MIDI and messages. */
import type { FlowNode } from '../../flow/types.ts';
import type { Keeper } from './keeper.ts';
import { Midi } from './midi.ts';
import { numbersIn } from './text.ts';

/** Writes a signal and the events of this frame for the engine, and says how many numbers that took. */
export type Write = (rate: number, channels: ArrayLike<number>[], events?: number[]) => number;

/** The pointer over the output, from -1 to 1 both ways. */
export class Mouse {
  x = 0;
  y = 0;
  isDown = false;
  /** Since the last frame. */
  presses = 0;

  /** For a picture whose middle is at `middle` in the window, and which is `size` large there. */
  point(e: { clientX: number; clientY: number }, middle: [number, number], size: [number, number]) {
    this.x = ((e.clientX - middle[0]) / size[0]) * 2;
    this.y = ((middle[1] - e.clientY) / size[1]) * 2;
  }
  press() {
    this.isDown = true;
    this.presses++;
  }
  release() {
    this.isDown = false;
  }
}

export interface Inputs {
  mouse: Mouse;
  keys: Set<string>;
  pressed: string[];
  /** By the id of a Button node. */
  buttons: { held: Set<number>; presses: number[] };
  /** Scenes that were chosen by hand: the node, and which one, from 1. */
  scenes: [node: number, scene: number][];
}

interface Messages {
  isOpen: boolean;
  numbers: number[];
  /** How many came in this frame. */
  count: number;
}
const presses = (count: number): number[] => new Array(Math.max(0, count)).fill(1);
/** Numbers that each are a channel, with one sample for the frame. */
const each = (all: number[]) => all.map((it) => [it]);

export class Controls {
  readonly inputs: Inputs = {
    mouse: new Mouse(),
    keys: new Set(),
    pressed: [],
    buttons: { held: new Set(), presses: [] },
    scenes: [],
  };
  private readonly midi = new Midi();

  constructor(private readonly keeper: Keeper) {}

  mouse(write: Write) {
    const { x, y, isDown, presses: count } = this.inputs.mouse;
    return write(0, each([x, y, Number(isDown)]), presses(count));
  }
  keyboard({ settings }: FlowNode, write: Write) {
    const { keys, pressed } = this.inputs;
    const wanted = String(settings.keys).toLowerCase().split(' ').filter(Boolean);
    const count = pressed.filter((it) => wanted.includes(it)).length;
    return write(0, each(wanted.map((it) => Number(keys.has(it)))), presses(count));
  }
  button({ id }: FlowNode, write: Write) {
    const { held, presses: all } = this.inputs.buttons;
    return write(0, [[Number(held.has(id))]], presses(all.filter((it) => it === id).length));
  }
  gamepad(node: FlowNode, [which]: Float32Array, write: Write) {
    const pad = navigator.getGamepads()[Math.round(which) - 1];
    const it = this.keeper.of<{ down: number }>(node);
    const before = it.down ?? 0;
    it.down = pad?.buttons.filter((it) => it.pressed).length ?? 0;
    const [x = 0, y = 0, x2 = 0, y2 = 0] = pad?.axes ?? [];
    const [left, right] = [6, 7].map((i) => pad?.buttons[i]?.value ?? 0);
    return write(0, each([x, -y, x2, -y2, left, right]), presses(it.down - before));
  }
  clock(node: FlowNode, write: Write) {
    const now = new Date();
    const [h, m] = [now.getHours(), now.getMinutes()];
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const it = this.keeper.of<{ second: number }>(node);
    const isNew = it.second !== undefined && it.second !== now.getSeconds();
    it.second = now.getSeconds();
    return write(0, each([h, m, s, (h * 3600 + m * 60 + s) / 86400]), presses(Number(isNew)));
  }

  private openMidi(id: number) {
    this.midi.open((text) => this.keeper.onProblem(id, text));
  }
  midiNotes({ id }: FlowNode, numbers: Float32Array, write: Write) {
    this.openMidi(id);
    const { note, strength, held, knobs } = this.midi;
    const [channel, knob] = numbers.map(Math.round);
    const heard = this.midi.presses.filter((it) => !channel || it.channel === channel);
    return write(
      0,
      each([note, strength, Number(held.size > 0), knobs.get(`${channel} ${knob}`) ?? 0]),
      heard.map((it) => it.strength),
    );
  }
  /** The scene that was chosen last in this frame, on the panel, with a number key or with a note. */
  scenes({ id }: FlowNode, [, , , , , takesKeys, first]: Float32Array, write: Write) {
    const picks = this.inputs.scenes.filter(([it]) => it === id).map(([, scene]) => scene);
    if (takesKeys > 0.5) picks.push(...this.inputs.pressed.filter((it) => /^[1-8]$/.test(it)).map(Number));
    if (first > 0) {
      this.openMidi(id);
      picks.push(...this.midi.presses.map((it) => it.note - first + 1).filter((it) => it >= 1 && it <= 8));
    }
    return write(0, [[picks.at(-1) ?? 0]]);
  }

  messages(node: FlowNode, write: Write) {
    const url = String(node.settings.url).trim();
    const it = this.keeper.of<Messages>(node, url);
    if (url && !it.isOpen) {
      it.isOpen = true;
      this.listen(node.id, url, it);
    }
    const count = Math.min(it.count ?? 0, 64);
    it.count = 0;
    return write(0, each(it.numbers?.length ? it.numbers : [0]), presses(count));
  }
  private listen(id: number, url: string, it: ReturnType<typeof this.keeper.of<Messages>>) {
    if (it.isGone) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      return this.keeper.onProblem(id, 'The address has to start with ws:// or wss://.');
    }
    it.onEnd(() => socket.close());
    socket.onopen = () => this.keeper.onProblem(id, '');
    socket.onmessage = ({ data }) => {
      const numbers = numbersIn(String(data));
      if (numbers.length) it.numbers = numbers;
      it.count = (it.count ?? 0) + 1;
    };
    // The other program may start later, or start again.
    socket.onclose = () => {
      if (it.isGone) return;
      this.keeper.onProblem(id, 'Nobody answers there. It tries again.');
      setTimeout(() => this.listen(id, url, it), 2000);
    };
  }

  /** Presses belong to one frame. */
  endFrame() {
    this.inputs.mouse.presses = 0;
    this.inputs.pressed.length = 0;
    this.inputs.buttons.presses.length = 0;
    this.inputs.scenes.length = 0;
    this.midi.presses.length = 0;
  }
}
