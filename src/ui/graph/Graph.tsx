import { Button, Text } from '@mozabes/ygg-ui';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import * as edits from '../../flow/edits.ts';
import { newDrag, useStore } from '../../flow/store.ts';
import { canConnect, isFold, outputType, portsOf, type Flow, type FlowNode, type From } from '../../flow/types.ts';
import { CONTROLS } from '../Controls.tsx';
import { useSession } from '../session.ts';
import { Camera, type Box } from './camera.ts';
import { Drag } from './drag.ts';
import { Node, idOf, type Side } from './Node.tsx';
import { COLORS, curve, drawnWires, heightOf, portPlace, type Nodes } from './wires.ts';
import styles from './Graph.module.css';

const { WIDTH } = edits;
interface Pull {
  from: From;
  at: [number, number];
  start: [number, number];
}

/** What the graph asks for. */
export interface GraphEvents {
  /** The list of nodes to add. With `from`, only those that can take that wire. */
  onAdd(place: [number, number], from?: From): void;
  /** Which setting a signal should drive. */
  onDrive(node: number, from: From): void;
  /** A node was pressed without moving it, or with nothing, the empty space around them. */
  onTap?(node?: number): void;
}
/** What can be asked of the graph. */
export interface GraphHandle {
  fit(): void;
  /** Where a new node goes, so that it is in the middle of what can be seen. */
  middle(): [number, number];
  /** From the window to the graph. */
  place(x: number, y: number): [number, number];
  /** Moves the graph up if a node is lower than `bottom`, in the window. */
  raise(node: number, bottom: number): void;
}

/**
 * The project as it looks while all previews are off. The project itself stays as it is, and so do nodes that are used
 * by hand.
 */
const withoutPreviews = (flow: Flow): Flow => ({ ...flow, nodes: flow.nodes.map(withoutPreview) });
const bare = new WeakMap<FlowNode, FlowNode>();
function withoutPreview(node: FlowNode): FlowNode {
  if (node.hidesPreview || CONTROLS.has(node.kind)) return node;
  // The same one each time, so that a node that didn't change isn't drawn again.
  if (!bare.has(node)) bare.set(node, { ...node, hidesPreview: true });
  return bare.get(node)!;
}

const boxOf = (nodes: Nodes, it: FlowNode): Box => ({
  left: it.x,
  top: it.y,
  right: it.x + WIDTH,
  bottom: it.y + heightOf(nodes, it),
});
const around = (all: Box[]): Box | null =>
  all.length
    ? {
        left: Math.min(...all.map((it) => it.left)),
        top: Math.min(...all.map((it) => it.top)),
        right: Math.max(...all.map((it) => it.right)),
        bottom: Math.max(...all.map((it) => it.bottom)),
      }
    : null;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** The nearest node on one side of another. What is off to the side counts as further away. */
function nextTo(from: FlowNode, all: FlowNode[], [dx, dy]: [number, number]): FlowNode | undefined {
  const far = (it: FlowNode) => {
    const [x, y] = [it.x - from.x, it.y - from.y];
    const along = x * dx + y * dy;
    return along > 0 ? along + 2 * Math.abs(x * dy + y * dx) : Infinity;
  };
  const best = all.reduce((a, b) => (far(b) < far(a) ? b : a), from);
  return far(best) < Infinity ? best : undefined;
}

export function Graph({
  ref,
  events,
  isClear,
  hidesPreviews = false,
  isPhone = false,
}: {
  ref?: Ref<GraphHandle>;
  events: GraphEvents;
  isClear?: boolean;
  hidesPreviews?: boolean;
  isPhone?: boolean;
}) {
  const session = useSession();
  const { store } = session;
  const project = useStore(store, (it) => it.flow);
  const selected = useStore(store, (it) => it.selected);
  const within = useStore(store, (it) => it.within);
  const flow = useMemo(() => (hidesPreviews ? withoutPreviews(project) : project), [project, hidesPreviews]);
  const hides = useRef(hidesPreviews);
  useLayoutEffect(() => {
    hides.current = hidesPreviews;
  }, [hidesPreviews]);
  /** What is on the screen now, for what happens between two renders. */
  const seenFlow = useCallback(() => (hides.current ? withoutPreviews(store.flow) : store.flow), [store]);
  const nodes: Nodes = useMemo(() => edits.byId(flow), [flow]);
  const shown = useMemo(() => flow.nodes.filter((it) => it.within === within), [flow, within]);
  const wires = useMemo(() => drawnWires(flow, nodes, within), [flow, nodes, within]);
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  const [camera] = useState(() => new Camera());
  const [drag] = useState(() => new Drag());
  const [pull, setPull] = useState<Pull | null>(null);
  const [frame, setFrame] = useState<Box | null>(null);
  const [chosenWire, setChosenWire] = useState<string | null>(null);

  /** The nodes of the open group now, and where they are. */
  const level = useCallback(() => {
    const seen = seenFlow();
    const known = edits.byId(seen);
    const all = seen.nodes.filter((it) => it.within === store.within);
    return { all, boxOf: (it: FlowNode) => boxOf(known, it) };
  }, [store, seenFlow]);

  useLayoutEffect(
    () =>
      camera.attach(box.current!, layer.current!, dots.current!, () => {
        drag.letGo();
        setPull(null);
        setFrame(null);
      }),
    [camera, drag],
  );
  useImperativeHandle(
    ref,
    () => ({
      fit() {
        const { all, boxOf } = level();
        camera.fit(around(all.map(boxOf)));
      },
      middle() {
        const [x, y] = camera.middle();
        return [x - WIDTH / 2, y - 100];
      },
      place: (x, y) => camera.place(x, y),
      raise(id, bottom) {
        const { all, boxOf } = level();
        const node = all.find((it) => it.id === id);
        if (node) camera.raise(boxOf(node), bottom);
      },
    }),
    [camera, level],
  );
  // For a new project, or another group.
  const opened = useStore(store, (it) => it.opened);
  useLayoutEffect(() => {
    const { all, boxOf } = level();
    const first = all.length ? all.reduce((a, b) => (b.x < a.x ? b : a)) : null;
    camera.open(around(all.map(boxOf)), first && boxOf(first), isPhone);
  }, [camera, level, within, opened, isPhone]);

  const press = (e: React.KeyboardEvent) => {
    // The controls on the nodes have their own use for these keys.
    if (e.target !== box.current || e.ctrlKey || e.metaKey || e.altKey) return;
    const { all, boxOf } = level();
    const [id] = store.selected;
    const now = all.find((it) => it.id === id);
    if (e.key === 'Enter' && now && isFold(now)) return store.enter(now.id);
    const way = ARROWS[e.key];
    if (!way) return;
    e.preventDefault();
    const next = now ? nextTo(now, all, way) : all.reduce((a, b) => (b.x < a.x ? b : a), all[0]);
    if (!next) return;
    store.select([next.id]);
    camera.reveal(boxOf(next));
  };

  const pressBack = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    setChosenWire(null);
    if (e.button === 0 && e.shiftKey) {
      const [x, y] = camera.place(e.clientX, e.clientY);
      const before = new Set(store.selected);
      drag.follow(
        e,
        (m) => {
          const [x2, y2] = camera.place(m.clientX, m.clientY);
          const area = { left: Math.min(x, x2), top: Math.min(y, y2), right: Math.max(x, x2), bottom: Math.max(y, y2) };
          setFrame(area);
          const { all, boxOf } = level();
          const inside = all.filter((n) => {
            const it = boxOf(n);
            return it.left < area.right && it.right > area.left && it.top < area.bottom && it.bottom > area.top;
          });
          store.select([...before, ...inside.map((n) => n.id)]);
        },
        () => setFrame(null),
      );
      return;
    }
    drag.follow(e, camera.grab(e), (_, moved) => {
      if (moved) return;
      store.select([]);
      events.onTap?.();
    });
  };

  const pressNode = useCallback(
    (e: React.PointerEvent, id: number) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      setChosenWire(null);
      const isMore = e.shiftKey || e.ctrlKey || e.metaKey;
      if (isMore) {
        const next = new Set(store.selected);
        if (!next.delete(id)) next.add(id);
        store.select(next);
      } else if (!store.selected.has(id)) store.select([id]);
      let last: [number, number] = [e.clientX, e.clientY];
      const merge = newDrag();
      const since = e.timeStamp;
      drag.follow(
        e,
        (m) => {
          const { zoom } = camera;
          const dx = Math.round((m.clientX - last[0]) / zoom);
          const dy = Math.round((m.clientY - last[1]) / zoom);
          if (!dx && !dy) return;
          last = [last[0] + dx * zoom, last[1] + dy * zoom];
          store.edit((it) => edits.move(it, new Set(store.selected), dx, dy), merge);
        },
        (m, moved) => {
          if (!moved && !isMore) {
            store.select([id]);
            // A long press opens the menu instead.
            if (m.type === 'pointerup' && m.timeStamp - since < 400) events.onTap?.(id);
          }
          // A node that isn't wired yet goes into the wire under it.
          const node = store.node(id);
          const into =
            moved && store.selected.size === 1 && node && !Object.keys(node.inputs).length
              ? wireAt(m.clientX, m.clientY)
              : null;
          if (into && !store.flow.nodes.some((it) => Object.values(it.inputs).some((from) => from.node === id)))
            store.edit((it) => edits.putIn(it, id, ...into), merge);
        },
      );
    },
    [store, camera, drag, events],
  );

  /**
   * `takeOff` takes the wire off that is there. A finger has to move first: ports are most of a small node, and a tap
   * on one is about the node.
   */
  const startPull = useCallback(
    (e: React.PointerEvent, node: number, from: From, start: [number, number], takeOff?: () => void) => {
      e.stopPropagation();
      e.preventDefault();
      const isTouch = e.pointerType === 'touch';
      let isOff = !isTouch;
      if (!isTouch) {
        setPull({ from, start, at: camera.place(e.clientX, e.clientY) });
        takeOff?.();
      }
      drag.follow(
        e,
        (m) => {
          if (!isOff) takeOff?.();
          isOff = true;
          setPull({ from, start, at: camera.place(m.clientX, m.clientY) });
        },
        (m, moved) => {
          setPull(null);
          if (!moved) {
            if (isTouch && m.type === 'pointerup') {
              store.select([node]);
              events.onTap?.(node);
            }
            return;
          }
          const target = document.elementFromPoint(m.clientX, m.clientY);
          const port = target?.closest<HTMLElement>('[data-input]');
          const body = target?.closest<HTMLElement>('[data-node]');
          if (port)
            return store.edit((it) => edits.connect(it, from, Number(port.dataset.owner), Number(port.dataset.input)));
          if (body) {
            const id = Number(body.dataset.node);
            const known = edits.byId(store.flow);
            const node = known.get(id)!;
            // Dropped on a node, a wire goes to the first free input that takes it, and a signal can drive a setting.
            const ports = portsOf(known, node).inputs.filter((it) => canConnect(known, from, it.node, it.index));
            const free = ports
              .filter((it) => !known.get(it.node)!.inputs[it.index])
              .sort((a, b) => (a.node === b.node ? a.index - b.index : 0))[0];
            if (outputType(known, from) === 'signal' && !isFold(node) && !(free && !free.port.optional))
              return events.onDrive(id, from);
            const chosen = free ?? ports[0];
            if (chosen) store.edit((it) => edits.connect(it, from, chosen.node, chosen.index));
            return;
          }
          if (box.current!.contains(target)) events.onAdd(camera.place(m.clientX, m.clientY), from);
        },
      );
    },
    [store, camera, drag, events],
  );

  const pressPort = useCallback(
    (e: React.PointerEvent, node: FlowNode, side: Side, index: number) => {
      if (e.button !== 0) return;
      const seen = seenFlow();
      const known = edits.byId(seen);
      const port = portsOf(known, node)[side === 'input' ? 'inputs' : 'outputs'][index];
      if (side === 'output')
        return startPull(e, node.id, { node: port.node, output: port.index }, portPlace(node, 'output', index));
      // A wire that is already there comes off, and can go elsewhere.
      const from = known.get(port.node)!.inputs[port.index];
      // Without one, a finger moves or selects the node.
      if (from || e.pointerType !== 'touch') e.stopPropagation();
      if (!from) return;
      const wire = drawnWires(seen, known, store.within).find(
        (it) => it.target === port.node && it.input === port.index,
      );
      startPull(e, node.id, from, wire?.from ?? portPlace(node, 'input', index), () =>
        store.edit((it) => edits.disconnect(it, port.node, port.index)),
      );
    },
    [store, startPull, seenFlow],
  );

  const removeWire = (id: string) => {
    const wire = wires.find((it) => it.id === id);
    if (wire)
      store.edit((it) =>
        wire.isDrive
          ? edits.undrive(it, wire.target, wire.key!, wire.part)
          : edits.disconnect(it, wire.target, wire.input),
      );
    setChosenWire(null);
  };
  useEffect(() => {
    if (!chosenWire) return;
    const press = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.stopImmediatePropagation();
      removeWire(chosenWire);
    };
    addEventListener('keydown', press, { capture: true });
    return () => removeEventListener('keydown', press, { capture: true });
  });

  const pulled = pull?.from;
  const fits = useMemo(
    () => (pulled ? (node: number, input: number) => canConnect(nodes, pulled, node, input) : null),
    [pulled, nodes],
  );

  return (
    <div
      ref={box}
      className={styles.graph}
      data-pulling={pull ? '' : undefined}
      data-clear={isClear || undefined}
      role="application"
      aria-label="Graph"
      tabIndex={0}
      aria-activedescendant={selected.size === 1 ? idOf([...selected][0]) : undefined}
      onKeyDown={press}
      onPointerDownCapture={() => box.current!.focus({ preventScroll: true })}
      onPointerDown={pressBack}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest('[data-node]')) events.onAdd(camera.place(e.clientX, e.clientY));
      }}
    >
      <div ref={dots} className={styles.dots} />
      <div ref={layer} className={styles.layer}>
        <svg className={styles.wires} aria-hidden="true">
          {wires.map((it) => (
            <g
              key={it.id}
              data-chosen={chosenWire === it.id || undefined}
              data-lit={selected.has(it.target) || selected.has(it.source) || undefined}
            >
              <path
                className={styles.wire}
                data-drive={it.isDrive || undefined}
                d={curve(it.from, it.to)}
                style={{ stroke: COLORS[it.type] }}
              />
              <path
                className={styles.reach}
                data-into={it.isDrive ? undefined : `${it.target}.${it.input}`}
                d={curve(it.from, it.to)}
                onPointerDown={(e) => {
                  if (e.button === 0) {
                    e.stopPropagation();
                    store.select([]);
                    setChosenWire(it.id);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  removeWire(it.id);
                }}
              />
            </g>
          ))}
          {pull && (
            <path
              className={styles.wire}
              data-pull=""
              d={curve(pull.start, pull.at)}
              style={{ stroke: COLORS[outputType(nodes, pull.from)] }}
            />
          )}
        </svg>
        {shown.map((it) => (
          <Node
            key={it.id}
            node={it}
            nodes={nodes}
            isSelected={selected.has(it.id)}
            onPress={pressNode}
            onPort={pressPort}
            fits={fits}
          />
        ))}
        {frame && (
          <div
            className={styles.frame}
            style={{
              left: frame.left,
              top: frame.top,
              width: frame.right - frame.left,
              height: frame.bottom - frame.top,
            }}
          />
        )}
      </div>
      {!shown.length && (
        <div className={styles.hint}>
          <Text size="large">{isPhone ? 'Nothing here yet' : 'Double-click anywhere to add a node'}</Text>
          <Text tone="muted">
            {isPhone
              ? 'Add a node, or open an example from the menu.'
              : 'Or pick one from the list on the left, or open an example.'}
          </Text>
          <Button onPointerDown={(e) => e.stopPropagation()} onClick={() => events.onAdd(camera.middle())}>
            Add a node
          </Button>
        </div>
      )}
    </div>
  );
}

/** The input that the wire at a place of the window leads to. */
export function wireAt(x: number, y: number): [number, number] | null {
  const it = document.elementsFromPoint(x, y).find((at) => at.hasAttribute('data-into'));
  return it ? (it.getAttribute('data-into')!.split('.').map(Number) as [number, number]) : null;
}
