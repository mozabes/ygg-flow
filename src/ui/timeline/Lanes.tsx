import * as edits from '../../flow/edits.ts';
import type { Flow, FlowNode, Key } from '../../flow/types.ts';
import { useSession } from '../session.ts';
import { Waveform } from './Sound.tsx';
import { clock, near, type View } from './useView.ts';
import styles from './Timeline.module.css';

/** A key that was picked, by its time. */
export type Chosen = { node: number; key: string; time: number };
/** One row: the keys of a setting, the clip of a node, or a sound. */
export type Lane = { id: string; node: FlowNode; key?: string; isSound?: boolean };

export const lanesOf = (flow: Flow): Lane[] =>
  flow.nodes.flatMap((node): Lane[] => {
    const keys = Object.keys(node.keys).map((key) => ({ id: `${node.id} ${key}`, node, key }));
    if (node.kind === 'audio') return [{ id: `${node.id} sound`, node, isSound: true }, ...keys];
    return node.clip ? [{ id: `${node.id} clip`, node }, ...keys] : keys;
  });

/** The part of the timeline that a node runs in. Its ends can be dragged, and so can all of it. */
export function ClipLane({ node, isSound, view, length }: { view: View; length: number } & Omit<Lane, 'id'>) {
  const { store } = useSession();
  const { perSecond, timeAt, drag } = view;
  const [start, end] = node.clip ?? [0, length];
  const set = (clip: [number, number], merge: number) => store.edit((it) => edits.change(it, node.id, { clip }), merge);
  const width = (end - start) * perSecond;
  return (
    <div className={styles.lane}>
      <div
        className={styles.clip}
        data-sound={isSound || undefined}
        style={{ left: start * perSecond, width }}
        onPointerDown={(e) => {
          store.select([node.id]);
          if (!node.clip) return;
          const grabbed = timeAt(e) - start;
          drag(e, (time, merge) => {
            const to = near(Math.max(0, Math.min(length - (end - start), time - grabbed)));
            set([to, near(to + end - start)], merge);
          });
        }}
      >
        {isSound && <Waveform node={node.id} file={String(node.settings.file)} width={width} seconds={end - start} />}
        <i
          data-end="start"
          onPointerDown={(e) => drag(e, (time, merge) => set([near(Math.min(time, end - 0.05)), end], merge))}
        />
        <i
          data-end="end"
          onPointerDown={(e) => drag(e, (time, merge) => set([start, near(Math.max(time, start + 0.05))], merge))}
        />
      </div>
    </div>
  );
}

/** The keys of one setting. A double click adds one. */
export function KeyLane({
  node,
  name,
  view,
  length,
  chosen,
  onChoose,
}: {
  node: FlowNode;
  /** Which setting. */
  name: string;
  view: View;
  length: number;
  chosen: Chosen | null;
  onChoose(it: Chosen): void;
}) {
  const session = useSession();
  const { store } = session;
  const { perSecond, timeAt, drag, snap } = view;
  const keys = node.keys[name];
  const [first, last] = [keys[0].time, keys.at(-1)!.time];
  const choose = (time: number) => onChoose({ node: node.id, key: name, time });
  const isChosen = (it: Key) =>
    chosen?.node === node.id && chosen.key === name && edits.keyAt(node, name, chosen.time) === it;

  const press = (e: React.PointerEvent, key: Key) => {
    store.select([node.id]);
    choose(key.time);
    const others = keys.filter((it) => it !== key);
    const grabbed = timeAt(e) - key.time;
    // It stops at the playhead and at the keys in other rows, unless Alt is held.
    const stops = store.flow.nodes.flatMap((it) =>
      Object.entries(it.keys).flatMap(([other, all]) => (it === node && other === name ? [] : all.map((k) => k.time))),
    );
    drag(e, (at, merge, isFree) => {
      const time = Math.max(0, Math.min(length, at - grabbed));
      const to = isFree ? near(time) : snap(time, session.isPlaying ? stops : [...stops, session.time]);
      if (others.some((it) => Math.abs(it.time - to) < 0.01)) return;
      store.edit((it) => edits.setKeys(it, node.id, name, [...others, { ...key, time: to }]), merge);
      choose(to);
    });
  };
  return (
    <div
      className={styles.lane}
      onDoubleClick={(e) => {
        const time = near(timeAt(e));
        const before = [...keys].reverse().find((it) => it.time <= time) ?? keys[0];
        store.edit((it) => edits.setKey(it, node.id, name, { ...before, time }));
        choose(time);
      }}
    >
      <div className={styles.span} style={{ left: first * perSecond, width: (last - first) * perSecond }} />
      {keys.map((it, i) => (
        <button /* ygg-allow: a key on the timeline is a drawn mark */
          key={i}
          type="button"
          className={styles.key}
          style={{ left: it.time * perSecond }}
          aria-label={`Key at ${clock(it.time)}: ${it.value}`}
          data-chosen={isChosen(it) || undefined}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => press(e, it)}
        />
      ))}
    </div>
  );
}
