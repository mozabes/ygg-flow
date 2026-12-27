import { Button, Heading, NumberInput, Range, Stack, Text, XYPad } from '@mozabes/ygg-ui';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as edits from '../flow/edits.ts';
import { newDrag, useStore } from '../flow/store.ts';
import { nameOf, type FlowNode } from '../flow/types.ts';
import { useSession, useSlow } from './session.ts';
import styles from './Controls.module.css';

/** Nodes that are used by hand. They show a control where others show what they make. */
export const CONTROLS = new Set(['slider', 'button', 'pad', 'steps', 'note']);

export function Control({ node, isLarge }: { node: FlowNode; isLarge?: boolean }) {
  switch (node.kind) {
    case 'slider':
      return <Slider node={node} />;
    case 'button':
      return <Press node={node} />;
    case 'pad':
      return <Pad node={node} />;
    case 'steps':
      return <Steps node={node} isLarge={isLarge} />;
    default:
      return (
        <div className={styles.note}>
          <Text size="small">{String(node.settings.text)}</Text>
        </div>
      );
  }
}

/** The scenes that something is wired to, by its name. Choosing one is playing, so it isn't a change of the project. */
export function SceneButtons({ node }: { node: FlowNode }) {
  const session = useSession();
  const { store, engine } = session;
  const flow = useStore(store, (it) => it.flow);
  const now = useSlow(useCallback((it) => it.engine.recall(node.id, 1), [node.id]));
  const nodes = new Map(flow.nodes.map((it) => [it.id, it]));
  const nameFor = (id: number) => {
    let it = nodes.get(id);
    // The group that it is in says more than a node inside.
    while (it && it.within !== node.within && it.within !== undefined) it = nodes.get(it.within);
    return it ? nameOf(it) : '';
  };
  const wired = Array.from({ length: 8 }, (_, i) => i).filter((i) => node.inputs[i]);
  if (!wired.length)
    return (
      <Text size="small" tone="muted">
        Wire an image to it for each scene.
      </Text>
    );
  return (
    <div className={styles.scenes}>
      {wired.map((i) => (
        <Button
          key={i}
          size="small"
          variant={now === i ? 'primary' : undefined}
          aria-pressed={now === i}
          onClick={() => engine.sources.inputs.scenes.push([node.id, i + 1])}
        >{`${i + 1}  ${nameFor(node.inputs[i].node)}`}</Button>
      ))}
    </div>
  );
}

/** All sliders, buttons, pads and steps of the project in one place. */
export function ControlPanel() {
  const { store } = useSession();
  const nodes = useStore(store, (it) => it.flow.nodes).filter(
    (it) => (CONTROLS.has(it.kind) && it.kind !== 'note') || it.kind === 'scenes',
  );
  if (!nodes.length) return null;
  return (
    <Stack gap="large">
      <Heading level={2} size="medium">
        Controls
      </Heading>
      {nodes.map((it) => (
        <Stack key={it.id} gap="small">
          <Text size="small" weight="medium">
            {nameOf(it)}
          </Text>
          {it.kind === 'scenes' ? (
            <SceneButtons node={it} />
          ) : (
            <div className={styles.inPanel} data-kind={it.kind}>
              <Control node={it} />
            </div>
          )}
        </Stack>
      ))}
    </Stack>
  );
}

/** What is used on a node shouldn't also move the node. */
const alone = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
};
const short = (n: number) => String(Number(n.toFixed(3)));

function Slider({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const value = Number(node.settings.value);
  const [low, high] = [Number(node.settings.low), Number(node.settings.high)];
  const [from, to] = [Math.min(low, high), Math.max(low, high)];
  return (
    <div className={styles.slider}>
      <Text numeric size="large" as="span">
        {short(value)}
      </Text>
      <div {...alone} className={styles.track}>
        <Range
          aria-label={nameOf(node)}
          min={from}
          max={to}
          step={(to - from) / 1000 || 0.001}
          value={Math.min(to, Math.max(from, value))}
          tooltip="none"
          format={short}
          onValueChange={(it) => store.edit((flow) => edits.set(flow, node.id, 'value', it), `${node.id}.value`)}
        />
      </div>
    </div>
  );
}

function Press({ node }: { node: FlowNode }) {
  const { engine } = useSession();
  const { buttons } = engine.sources.inputs;
  useEffect(() => () => void buttons.held.delete(node.id), [buttons, node.id]);
  return (
    <div className={styles.middle}>
      <Button
        onDoubleClick={alone.onDoubleClick}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          buttons.held.add(node.id);
          buttons.presses.push(node.id);
        }}
        onLostPointerCapture={() => buttons.held.delete(node.id)}
        // From the keyboard, a click has no pointer before it.
        onClick={(e) => {
          if (e.detail === 0) buttons.presses.push(node.id);
        }}
      >
        {node.name ?? 'Press'}
      </Button>
    </div>
  );
}

function Pad({ node }: { node: FlowNode }) {
  const { store } = useSession();
  const merge = useRef(0);
  return (
    <div
      {...alone}
      onPointerDownCapture={() => {
        merge.current = newDrag();
      }}
    >
      <XYPad
        aria-label={nameOf(node)}
        className={styles.pad}
        step={0.001}
        value={[Number(node.settings.x), Number(node.settings.y)]}
        onChange={([x, y]) =>
          store.edit(
            (flow) => edits.set(edits.set(flow, node.id, 'x', x), node.id, 'y', y),
            merge.current || `${node.id}.pad`,
          )
        }
      />
    </div>
  );
}

const read = (text: string) =>
  text
    .split('\n')
    .map((line) =>
      line
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((it) => !Number.isNaN(it)),
    )
    .filter((it) => it.length);
const written = (lines: number[][]) => lines.map((it) => it.join(' ')).join('\n');

/** A square for each step. Dragging over them paints. */
function Steps({ node, isLarge }: { node: FlowNode; isLarge?: boolean }) {
  const session = useSession();
  const { store, engine } = session;
  const text = String(node.settings.steps);
  const lines = useMemo(() => read(text), [text]);
  const long = Math.max(1, ...lines.map((it) => it.length));
  const box = useRef<HTMLDivElement>(null);
  const paint = useRef<{ value: number; merge: number } | null>(null);
  // Which step it is at changes too often for React.
  useEffect(
    () =>
      session.onFrame(() => {
        const at = engine.recall(node.id, 0);
        [...(box.current?.children ?? [])].forEach((line) => {
          const count = line.children.length;
          const now = at < 0 ? -1 : at % count;
          if ((line as HTMLElement).dataset.at === String(now)) return;
          (line as HTMLElement).dataset.at = String(now);
          [...line.children].forEach((it, i) => it.toggleAttribute('data-now', i === now));
        });
      }),
    [session, engine, node.id, text],
  );
  const put = (line: number, step: number, value: number, merge: number) =>
    store.edit(
      (flow) =>
        edits.set(
          flow,
          node.id,
          'steps',
          written(lines.map((it, l) => (l === line ? it.map((old, s) => (s === step ? value : old)) : it))),
        ),
      merge,
    );
  const resize = (steps: number, count: number) =>
    store.edit((flow) =>
      edits.set(
        flow,
        node.id,
        'steps',
        written(Array.from({ length: count }, (_, l) => Array.from({ length: steps }, (_, s) => lines[l]?.[s] ?? 0))),
      ),
    );
  return (
    <div className={styles.stepsBox}>
      <div
        ref={box}
        className={styles.steps}
        onDoubleClick={alone.onDoubleClick}
        onPointerDown={(e) => {
          e.stopPropagation();
          const it = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
          if (!it || e.button !== 0) return;
          const [l, s] = it.dataset.step!.split('.').map(Number);
          const wanted = e.shiftKey ? 0.5 : 1;
          paint.current = { value: lines[l][s] === wanted ? 0 : wanted, merge: newDrag() };
          put(l, s, paint.current.value, paint.current.merge);
          addEventListener(
            'pointerup',
            () => {
              paint.current = null;
            },
            { once: true },
          );
        }}
        onPointerOver={(e) => {
          const it = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
          if (!it || !paint.current) return;
          const [l, s] = it.dataset.step!.split('.').map(Number);
          if (lines[l][s] !== paint.current.value) put(l, s, paint.current.value, paint.current.merge);
        }}
      >
        {lines.map((line, l) => (
          <div key={l} className={styles.line}>
            {line.map((it, s) => (
              <i
                key={s}
                data-step={`${l}.${s}`}
                data-beat={s % 4 === 0 || undefined}
                style={{ '--level': Math.max(0, Math.min(1, it)) } as React.CSSProperties}
                title={`Line ${l + 1}, step ${s + 1}: ${it}`}
              />
            ))}
          </div>
        ))}
      </div>
      {isLarge && (
        <div className={styles.sizes}>
          <NumberInput
            size="small"
            label="Steps"
            min={1}
            max={64}
            value={long}
            onChange={(it) => resize(it, lines.length)}
          />
          <NumberInput
            size="small"
            label="Lines"
            min={1}
            max={12}
            value={lines.length}
            onChange={(it) => resize(long, it)}
          />
        </div>
      )}
    </div>
  );
}
