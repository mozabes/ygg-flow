/** What the page and the engine's worker ask of each other, over a `Link`. */
import type { Change } from '../flow/change.ts';
import type { Summary } from './engine.ts';

export interface Camera {
  around: number;
  above: number;
  distance: number;
}
/** What shows one node's result. */
export interface Shown {
  node: number;
  output: number;
  /** The node or group that shows it. Outside of a Repeat, that is all copies together. */
  viewer: number;
  isVisible: boolean;
  /** The canvas for its picture, by its number. */
  view?: number;
  isShape?: boolean;
  /** For points and meshes. */
  camera?: Camera;
  /** The page wants to know what is in it, and also the names in it. */
  isTold?: boolean;
  isNamed?: boolean;
}
export type Told = [preview: number, summary: Summary, names?: string];
export interface Frame {
  time: number;
  /** How often the page had jumped to another time by then. */
  seeks: number;
  /** What the page watches, and is different now. */
  values: [key: string, value: number | string][];
  stats?: { frames: number; engine: number };
}
/** A picture of a video. */
export type Still = VideoFrame | ImageBitmap;
export interface Pad {
  axes: readonly number[];
  buttons: { pressed: boolean; value: number }[];
}

/** What the engine does for the page. */
export interface EngineSide {
  /** False if there is no WebGPU here. `base` is what addresses in a project start from. */
  open(change: Change, wasm: string, base: string): Promise<boolean>;
  flow(change: Change): void;

  play(isPlaying: boolean): void;
  seek(time: number, seeks: number): void;
  /** While it is paused, no frames run by themselves. */
  pause(isPaused: boolean): void;
  /** While only the output is seen, nothing runs for the previews. */
  show(isShow: boolean): void;
  hush(): void;
  settle(seconds: number, ticket: number): Promise<void>;
  record(node: number): Promise<Blob>;
  stopRecording(): void;
  /** What Screen gets now, as a PNG. */
  picture(): Promise<Blob>;

  view(id: number, canvas: OffscreenCanvas): void;
  resize(id: number, width: number, height: number): void;
  closeView(id: number): void;
  /** This canvas shows what Screen gets, on a monitor that is in HDR or not. With `null`, it no longer does. */
  screen(id: number, isWide: boolean | null): void;
  /** Adds or changes a preview, or takes it away. */
  preview(id: number, it: Partial<Shown> | null): void;
  /** The page is done with what it was told about these. */
  took(previews: number[]): void;
  watch(key: string, isOn: boolean): void;

  point(x: number, y: number): void;
  press(isDown: boolean): void;
  key(name: string, isDown: boolean, isNew: boolean): void;
  letGoOfKeys(): void;
  hold(node: number, isHeld: boolean): void;
  pressButton(node: number): void;
  pickScene(node: number, scene: number): void;
  midi(message: Uint8Array): void;
  pads(all: (Pad | null)[]): void;

  /** The browser lets sound out now, or no longer. */
  hears(isAllowed: boolean): void;
  /** The sound of a tab that someone chose. */
  tab(node: number, tab: number, sound: MessagePort): void;
  /** The node hears no tab, or no longer, and this is why. */
  noTab(node: number, problem: string): void;
  /** A window that someone chose, as a film. */
  window(node: number, film: number): void;
  still(film: number, it: Still): void;
}

/** What the page does for the engine: all that a worker can't. */
export interface PageSide {
  frame(it: Frame): void;
  summaries(all: Told[]): void;
  problems(all: [node: number, text: string][]): void;
  lost(message: string): void;
  /** What `settle` was asked for can be seen. It goes on once the page has shown it. */
  settled(ticket: number): Promise<void>;
  recorded(share: number): void;

  /** How long the sound of a file is, in samples, and those of each channel. */
  decode(node: number, file: Blob): Promise<[length: number, ...channels: ArrayBuffer[]]>;
  endSound(node: number): void;
  svg(text: string): string;
  /** Plays what comes over this. */
  speaker(node: number, sound: MessagePort): void;
  endSpeaker(node: number): void;
  /** Sends what the microphone hears over this. */
  microphone(sound: MessagePort): Promise<void>;
  deafen(): void;
  endTab(tab: number): void;

  /** Opens a video, and gives its length in seconds. */
  video(film: number, file: Blob): Promise<number>;
  camera(film: number): Promise<void>;
  /** The next picture of a film that is a new one should come, as `still`. */
  next(film: number): void;
  steer(film: number, time: number, isMoving: boolean, speed: number): void;
  /** Goes to a time, and gives the picture there. */
  stillAt(film: number, time: number): Promise<Still>;
  endFilm(film: number): void;

  midi(): Promise<void>;
  /** Asks for `pads`. */
  gamepads(): void;
}
