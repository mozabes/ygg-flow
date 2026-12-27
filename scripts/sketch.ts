/** What the scripts of the larger examples are built with: each node has a name, and wires go in as it is added. */
import { writeFileSync } from 'node:fs';
import { Build, type Ref } from '../src/flow/build.ts';
import type { Ease, SettingValue } from '../src/flow/types.ts';

export type { Ref };
const RANGE = 'From lowest to highest';

export function sketch(name: string, length: number, [width, height] = [1920, 1080]) {
  const it = new Build(name, { length, width, height });
  const add = (kind: string, name: string, settings: Record<string, SettingValue> = {}, inputs: (Ref | null)[] = []) =>
    it.add(kind, settings, inputs, name);
  /** One band of the music, and the same from 0 to 1 by what it did in the last seconds. */
  const band = (name: string, settings: Record<string, SettingValue>, music: Ref) =>
    add('overTime', `${name}, 0 to 1`, { how: RANGE, seconds: 12 }, [
      add('spectrum', name, { bands: 1, ...settings }, [music]),
    ]);
  return {
    add,
    wire: (from: Ref, to: number, input: number) => it.wire(from, to, input),
    drive: (to: number, key: string, from: Ref, channel: number, amount = 1) =>
      it.drive(to, key, from, amount, channel),
    keys: (to: number, key: string, list: [number, number][], ease?: Ease) => it.keys(to, key, list, ease),
    /** The bass has the same pitch as the kick, but never comes near the top of the range. */
    kick: (music: Ref) =>
      add('beat', 'Kick', { jump: 1.05, gap: 0.2, floor: 0.75 }, [
        band('Thump', { low: 110, high: 200, gain: 1.4, fall: 0.05 }, music),
      ]),
    bass: (music: Ref) => band('Bass', { low: 35, high: 110, gain: 1.4, fall: 0.15 }, music),
    hats: (music: Ref) => band('Hi-hats', { low: 7000, high: 15000, gain: 3, fall: 0.03 }, music),
    save: (file = `public/examples/${name.toLowerCase()}.yggf`) => writeFileSync(file, it.toString()),
  };
}
