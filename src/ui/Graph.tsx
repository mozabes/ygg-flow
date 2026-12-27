import { Button, Menu, MenuDivider, MenuItem, MenuLabel, Text } from '@mozabes/ygg-ui';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as edits from '../flow/edits.ts';
import { newDrag, useStore } from '../flow/store.ts';
import {
  REPEAT,
  canConnect,
  isFold,
  kindOf,
  nameOf,
  outputType,
  portsOf,
  unskipped,
  type Flow,
  type FlowNode,
  type From,
} from '../flow/types.ts';
import { Preview } from './Preview.tsx';
import { CONTROLS, Control } from './Controls.tsx';
import { useSession } from './session.ts';
import { COLORS, curve, drawnWires, heightOf, portPlace, type Nodes } from './wires.ts';
import styles from './Graph.module.css';

const { WIDTH } = edits;
interface View {
  x: number;
  y: number;
  zoom: number;
}
interface Pull {
  from: From;
  at: [number, number];
  start: [number, number];
}

export interface GraphActions {
  /** Opens the list of nodes to add. With `from`, only those that can take that wire. */
  onAdd(place: [number, number], from?: From): void;
  /** Asks which setting a signal should drive. */
  onDrive(node: number, from: From, screen: [number, number]): void;
  /** A node was pressed without moving it, or with nothing, the empty space around them. */
  onTap?(node?: number): void;
  /** Moves the graph up if a node is lower than `bottom`, in the window. */
  reveal?: (node: number, bottom: number) => void;
  fit?: () => void;
  /** The middle of what can be seen, where a new node goes. */
  middle?: () => [number, number];
  /** From the window to the graph. */
  place?: (x: number, y: number) => [number, number];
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

export function Graph({
  actions,
  isClear,
  hidesPreviews = false,
  isPhone = false,
}: {
  actions: GraphActions;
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
  const view = useRef<View>({ x: 40, y: 40, zoom: 1 });
  const [pull, setPull] = useState<Pull | null>(null);
  const [frame, setFrame] = useState<[number, number, number, number] | null>(null);
  const [chosenWire, setChosenWire] = useState<string | null>(null);

  const apply = () => {
    const { x, y, zoom } = view.current;
    layer.current!.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    // Not on the box itself, where all of the nodes would inherit it.
    dots.current!.style.backgroundPosition = `${x}px ${y}px`;
    const gap = 28 * zoom * (zoom < 0.45 ? 4 : 1);
    dots.current!.style.backgroundSize = `${gap}px ${gap}px`;
  };
  /** From the window to the graph. */
  const place = useCallback((x: number, y: number): [number, number] => {
    const at = box.current!.getBoundingClientRect();
    const v = view.current;
    return [(x - at.left - v.x) / v.zoom, (y - at.top - v.y) / v.zoom];
  }, []);
  const fit = useCallback(() => {
    const it = box.current!;
    const seen = seenFlow();
    const all = seen.nodes.filter((n) => n.within === store.within);
    const known = edits.byId(seen);
    if (!all.length) view.current = { x: 40, y: 40, zoom: 1 };
    else {
      const left = Math.min(...all.map((n) => n.x));
      const top = Math.min(...all.map((n) => n.y));
      const right = Math.max(...all.map((n) => n.x + WIDTH));
      const bottom = Math.max(...all.map((n) => n.y + heightOf(known, n)));
      const zoom = Math.min(1, (it.clientWidth - 96) / (right - left), (it.clientHeight - 96) / (bottom - top));
      view.current = {
        zoom,
        x: (it.clientWidth - (left + right) * zoom) / 2,
        y: (it.clientHeight - (top + bottom) * zoom) / 2,
      };
    }
    apply();
  }, [store, seenFlow]);
  actions.fit = fit;
  actions.place = place;
  actions.middle = () => {
    const at = box.current!.getBoundingClientRect();
    const [x, y] = place(at.left + at.width / 2, at.top + at.height / 2);
    return [x - WIDTH / 2, y - 100];
  };
  actions.reveal = (id, bottom) => {
    const known = edits.byId(seenFlow());
    const node = known.get(id);
    if (!node) return;
    const at = box.current!.getBoundingClientRect();
    const { y, zoom } = view.current;
    const top = at.top + y + node.y * zoom;
    const over = top + heightOf(known, node) * zoom + 24 - bottom;
    // Its title stays on the screen, however high it is.
    if (over > 0) view.current = { ...view.current, y: y - Math.max(0, Math.min(over, top - at.top - 24)) };
    apply();
  };
  // A new project, or another group, is shown whole.
  const opened = useStore(store, (it) => it.opened);
  useLayoutEffect(() => {
    fit();
    const { zoom } = view.current;
    const known = edits.byId(seenFlow());
    if (!isPhone || zoom >= 0.5) return;
    // All of it would be too small to read on a phone, so that begins where the graph does, and Fit shows it whole.
    const first = [...known.values()].filter((it) => it.within === store.within).reduce((a, b) => (b.x < a.x ? b : a));
    view.current = {
      zoom: 0.5,
      x: 24 - first.x * 0.5,
      y: box.current!.clientHeight / 2 - (first.y + heightOf(known, first) / 2) * 0.5,
    };
    apply();
  }, [fit, within, opened, session, isPhone, store, seenFlow]);

  useEffect(() => {
    const it = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      const at = it.getBoundingClientRect();
      // Two fingers move the graph, and a wheel or a pinch zooms.
      if (!e.ctrlKey && (e.deltaX !== 0 || (e.deltaMode === 0 && Math.abs(e.deltaY) < 40))) {
        view.current = { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY };
      } else {
        const zoom = Math.min(2.5, Math.max(0.12, v.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
        const k = zoom / v.zoom;
        const [x, y] = [e.clientX - at.left, e.clientY - at.top];
        view.current = { zoom, x: x - (x - v.x) * k, y: y - (y - v.y) * k };
      }
      apply();
    };
    it.addEventListener('wheel', wheel, { passive: false });
    return () => it.removeEventListener('wheel', wheel);
  }, []);

  /** Lets go of what one finger was doing, once a second one makes it a pinch. */
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => {
    const it = box.current!;
    const fingers = new Map<number, [number, number]>();
    /** The middle of two fingers, and how far apart they are. */
    const pinch = () => {
      const [[x, y], [x2, y2]] = [...fingers.values()];
      const at = it.getBoundingClientRect();
      return { x: (x + x2) / 2 - at.left, y: (y + y2) / 2 - at.top, apart: Math.max(1, Math.hypot(x - x2, y - y2)) };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size < 2) return;
      e.stopPropagation();
      letGo.current?.();
    };
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const old = fingers.size === 2 ? pinch() : null;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (!old) return;
      const now = pinch();
      const v = view.current;
      const zoom = Math.min(2.5, Math.max(0.12, (v.zoom * now.apart) / old.apart));
      const k = zoom / v.zoom;
      view.current = { zoom, x: now.x - (old.x - v.x) * k, y: now.y - (old.y - v.y) * k };
      apply();
    };
    const up = (e: PointerEvent) => fingers.delete(e.pointerId);
    it.addEventListener('pointerdown', down, { capture: true });
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    return () => {
      it.removeEventListener('pointerdown', down, { capture: true });
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
  }, []);

  /** Follows the pointer until it is let go. */
  const follow = (
    e: React.PointerEvent,
    go: (m: PointerEvent) => void,
    end?: (m: PointerEvent, moved: boolean) => void,
  ) => {
    const start = [e.clientX, e.clientY];
    const id = e.pointerId;
    const slack = e.pointerType === 'touch' ? 8 : 4;
    let moved = false;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id || (!moved && Math.hypot(m.clientX - start[0], m.clientY - start[1]) < slack)) return;
      moved = true;
      go(m);
    };
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      letGo.current = null;
    };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      stop();
      end?.(m, moved);
    };
    letGo.current = () => {
      stop();
      setPull(null);
      setFrame(null);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const pressBack = (e: React.PointerEvent) => {
    if (e.button === 2) return;
    setChosenWire(null);
    if (e.button === 0 && e.shiftKey) {
      const [x, y] = place(e.clientX, e.clientY);
      const before = new Set(store.selected);
      follow(
        e,
        (m) => {
          const [x2, y2] = place(m.clientX, m.clientY);
          const area = [Math.min(x, x2), Math.min(y, y2), Math.max(x, x2), Math.max(y, y2)] as [
            number,
            number,
            number,
            number,
          ];
          setFrame(area);
          const seen = seenFlow();
          const known = edits.byId(seen);
          const inside = seen.nodes.filter(
            (n) =>
              n.within === store.within &&
              n.x < area[2] &&
              n.x + WIDTH > area[0] &&
              n.y < area[3] &&
              n.y + heightOf(known, n) > area[1],
          );
          store.select([...before, ...inside.map((n) => n.id)]);
        },
        () => setFrame(null),
      );
      return;
    }
    const from = { ...view.current };
    follow(
      e,
      (m) => {
        view.current = { ...from, x: from.x + m.clientX - e.clientX, y: from.y + m.clientY - e.clientY };
        apply();
      },
      (_, moved) => {
        if (moved) return;
        store.select([]);
        actions.onTap?.();
      },
    );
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
      follow(
        e,
        (m) => {
          const { zoom } = view.current;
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
            if (m.type === 'pointerup' && m.timeStamp - since < 400) actions.onTap?.(id);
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
    [store, actions],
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
        setPull({ from, start, at: place(e.clientX, e.clientY) });
        takeOff?.();
      }
      follow(
        e,
        (m) => {
          if (!isOff) takeOff?.();
          isOff = true;
          setPull({ from, start, at: place(m.clientX, m.clientY) });
        },
        (m, moved) => {
          setPull(null);
          if (!moved) {
            if (isTouch && m.type === 'pointerup') {
              store.select([node]);
              actions.onTap?.(node);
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
              return actions.onDrive(id, from, [m.clientX, m.clientY]);
            const chosen = free ?? ports[0];
            if (chosen) store.edit((it) => edits.connect(it, from, chosen.node, chosen.index));
            return;
          }
          if (box.current!.contains(target)) actions.onAdd(place(m.clientX, m.clientY), from);
        },
      );
    },
    [store, place, actions],
  );

  const pressPort = useCallback(
    (e: React.PointerEvent, node: FlowNode, side: 'input' | 'output', index: number) => {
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

  const fits = useMemo(() => {
    if (!pull) return null;
    return (node: number, input: number) => canConnect(nodes, pull.from, node, input);
  }, [pull?.from, nodes]);

  return (
    <div
      ref={box}
      className={styles.graph}
      data-pulling={pull ? '' : undefined}
      data-clear={isClear || undefined}
      role="application"
      aria-label="Graph"
      tabIndex={-1}
      onPointerDownCapture={() => box.current!.focus({ preventScroll: true })}
      onPointerDown={pressBack}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest('[data-node]')) actions.onAdd(place(e.clientX, e.clientY));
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
            style={{ left: frame[0], top: frame[1], width: frame[2] - frame[0], height: frame[3] - frame[1] }}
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
          <Button onPointerDown={(e) => e.stopPropagation()} onClick={() => actions.onAdd(actions.middle!())}>
            Add a node
          </Button>
        </div>
      )}
    </div>
  );
}

interface NodeProps {
  node: FlowNode;
  nodes: Nodes;
  isSelected: boolean;
  onPress(e: React.PointerEvent, id: number): void;
  onPort(e: React.PointerEvent, node: FlowNode, side: 'input' | 'output', index: number): void;
  fits: ((node: number, input: number) => boolean) | null;
}

/** Moving a node makes a new list of nodes, so this looks at what a node really shows. */
const isSameNode = (a: NodeProps, b: NodeProps) => {
  if (a.node !== b.node || a.isSelected !== b.isSelected || a.fits !== b.fits) return false;
  if (a.nodes === b.nodes) return true;
  const { outputs } = portsOf(a.nodes, a.node);
  return (
    !isFold(a.node) &&
    outputs.every(
      (it) =>
        outputType(a.nodes, { node: it.node, output: it.index }) ===
        outputType(b.nodes, { node: it.node, output: it.index }),
    )
  );
};

const Node = memo(function Node({ node, nodes, isSelected, onPress, onPort, fits }: NodeProps) {
  const session = useSession();
  const { store } = session;
  const { inputs, outputs } = portsOf(nodes, node);
  const made = node.shows?.outputs[0] ?? { node: node.id, output: 0 };
  const type = session.typeOf(made.node, made.output);
  const kind = kindOf(node);
  const problem = useProblem(node.id);
  const color = COLORS[type];
  const seen = node.isSkipped ? unskipped(nodes, { node: node.id, output: 0 }) : made;
  return (
    <section
      className={styles.node}
      data-node={node.id}
      data-selected={isSelected || undefined}
      data-group={isFold(node) || undefined}
      data-skipped={node.isSkipped || undefined}
      data-problem={problem ? '' : undefined}
      style={
        {
          transform: `translate(${node.x}px, ${node.y}px)`,
          width: WIDTH,
          height: heightOf(nodes, node),
          '--node': color,
        } as React.CSSProperties
      }
      aria-label={nameOf(node)}
      onPointerDown={(e) => onPress(e, node.id)}
      onDoubleClick={() => {
        if (isFold(node)) store.enter(node.id);
      }}
    >
      <header className={styles.title} data-driven={node.drives.length || undefined}>
        <span className={styles.name}>{nameOf(node)}</span>
        {node.isSkipped ? (
          <span className={styles.kind}>Skipped</span>
        ) : (
          node.name && !isFold(node) && <span className={styles.kind}>{kind.label}</span>
        )}
        {isFold(node) && (
          <span className={styles.kind}>
            {node.kind === REPEAT
              ? `${node.settings.count} times`
              : `${[...nodes.values()].filter((it) => it.within === node.id).length} nodes`}
          </span>
        )}
      </header>
      {edits.previewOf(node) > 0 && (
        <div className={styles.preview}>
          {problem ? (
            <div className={styles.problem}>
              <Text size="small">{problem}</Text>
            </div>
          ) : CONTROLS.has(node.kind) ? (
            <Control node={node} />
          ) : (
            <Preview
              node={seen?.node ?? node.id}
              output={seen?.output}
              viewer={node.id}
              type={type}
              label={`${nameOf(node)}, now`}
            />
          )}
        </div>
      )}
      {(['input', 'output'] as const).map((side) =>
        (side === 'input' ? inputs : outputs).map(({ port, node: owner, index }, i) => {
          const wireType = side === 'output' ? outputType(nodes, { node: owner, output: index }) : port.type;
          return (
            <div
              key={`${side}${i}`}
              className={styles.port}
              data-side={side}
              title={port.optional ? `${port.name} (can stay empty)` : port.name}
              data-owner={owner}
              {...(side === 'input' && { 'data-input': index })}
              data-fits={side === 'input' && fits ? fits(owner, index) : undefined}
              data-wired={side === 'output' || nodes.get(owner)?.inputs[index] ? '' : undefined}
              style={
                {
                  top: edits.HEADER + edits.previewOf(node) + i * edits.PORT,
                  height: edits.PORT,
                  '--port': COLORS[wireType],
                } as React.CSSProperties
              }
              onPointerDown={(e) => onPort(e, node, side, i)}
            >
              <span className={styles.portName}>{port.name}</span>
            </div>
          );
        }),
      )}
    </section>
  );
}, isSameNode);

/** The input that the wire at a place of the window leads to. */
export function wireAt(x: number, y: number): [number, number] | null {
  const it = document.elementsFromPoint(x, y).find((at) => at.hasAttribute('data-into'));
  return it ? (it.getAttribute('data-into')!.split('.').map(Number) as [number, number]) : null;
}

export function useProblem(id: number): string | undefined {
  const session = useSession();
  const [it, setIt] = useState(session.engine.problemOf(id));
  useEffect(() => session.onSlow(() => setIt(session.engine.problemOf(id))), [session, id]);
  return it;
}

/** What can be done with the nodes that are selected. */
export function NodeMenu({
  run,
}: {
  run: Record<
    'copy' | 'duplicate' | 'group' | 'ungroup' | 'repeat' | 'skip' | 'preview' | 'remove' | 'keep',
    () => void
  >;
}) {
  const { store } = useSession();
  const selected = useStore(store, (it) => it.selected);
  const isSkipped = [...selected].every((id) => store.node(id)?.isSkipped);
  const isHidden = [...selected].every((id) => store.node(id)?.hidesPreview);
  const only = selected.size === 1 ? store.node([...selected][0]) : undefined;
  const isGroup = !!only && isFold(only);
  if (!selected.size)
    return (
      <Menu>
        <MenuLabel>Select a node first</MenuLabel>
      </Menu>
    );
  return (
    <Menu>
      <MenuItem shortcut="Ctrl+C" onSelect={run.copy}>
        Copy
      </MenuItem>
      <MenuItem shortcut="Ctrl+D" onSelect={run.duplicate}>
        Duplicate
      </MenuItem>
      {!isGroup && (
        <MenuItem shortcut="X" onSelect={run.skip}>
          {isSkipped ? 'Don’t skip' : 'Skip'}
        </MenuItem>
      )}
      <MenuItem shortcut="V" onSelect={run.preview}>
        {isHidden ? 'Show preview' : 'Hide preview'}
      </MenuItem>
      <MenuDivider />
      {isGroup ? (
        <MenuItem shortcut="Ctrl+Shift+G" onSelect={run.ungroup}>
          Ungroup
        </MenuItem>
      ) : (
        <MenuItem shortcut="Ctrl+G" onSelect={run.group}>
          Group
        </MenuItem>
      )}
      <MenuItem shortcut="R" onSelect={run.repeat}>
        {only?.kind === REPEAT ? 'Don’t repeat' : 'Repeat'}
      </MenuItem>
      {isGroup && <MenuItem onSelect={run.keep}>Keep in the library</MenuItem>}
      <MenuDivider />
      <MenuItem danger shortcut="Del" onSelect={run.remove}>
        Delete
      </MenuItem>
    </Menu>
  );
}
