import { SimpleTable, Text } from '@mozabes/ygg-ui';
import { barDef, lineDef, mountChart, sparklineDef, type ChartHandle } from '@mozabes/ygg-charts';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Wire } from '../../nodes/catalog.ts';
import type { Summary } from '../engine/engine.ts';
import { useSession, type Preview as Shown, type Session } from './session.ts';
import styles from './Preview.module.css';

const short = (n: number) => (Math.abs(n) >= 1000 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2));

const namesOf = (session: Session, it: { node: number; output: number; viewer: number }) => {
  const at = session.at(it);
  return session.engine.names(at.node, at.output);
};

interface Props {
  node: number;
  output?: number;
  /** Who shows it, if it isn't the node itself. */ viewer?: number;
  type: Wire | 'any';
  label: string;
  isLarge?: boolean;
}

/** What a node makes, as it makes it. */
export function Preview(props: Props) {
  switch (props.type) {
    case 'image':
    case 'shape':
    case 'points':
    case 'mesh':
      return <Picture {...props} />;
    case 'signal':
      return <SignalChart {...props} />;
    case 'event':
      return <Events {...props} />;
    case 'table':
      return <Rows {...props} />;
    default:
      return <Empty>Nothing yet</Empty>;
  }
}

const Empty = ({ children }: { children: string }) => (
  <div className={styles.empty}>
    <Text size="small" tone="muted">
      {children}
    </Text>
  </div>
);

/** Registers a preview while it is on the screen. */
function useShown(
  make: () => Omit<Shown, 'isVisible'> | null,
  element: React.RefObject<HTMLElement | null>,
  /** Another one of these registers it again. */
  key: string,
) {
  const session = useSession();
  const start = useEffectEvent(make);
  useEffect(() => {
    const it = start();
    if (!it || !element.current) return;
    const shown: Shown = Object.assign(it, { isVisible: false });
    const watch = new IntersectionObserver(([entry]) => {
      shown.isVisible = entry.isIntersecting;
    });
    watch.observe(element.current);
    session.previews.add(shown);
    return () => {
      watch.disconnect();
      session.previews.delete(shown);
    };
  }, [session, element, key]);
}

function Picture({ node, output = 0, viewer = node, type, label, isLarge }: Props) {
  const session = useSession();
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef({ around: 25, above: 20, distance: 4 });
  const [note, setNote] = useState('');
  const isSolid = type === 'points' || type === 'mesh';
  useShown(
    () => {
      const it = canvas.current!;
      return {
        node,
        output,
        viewer,
        canvas: it,
        context: session.engine.gpu.openCanvas(it),
        camera: isSolid ? camera.current : undefined,
        isShape: type === 'shape',
        onSummary: (s) =>
          setNote(
            s.type === 'points'
              ? `${s.count.toLocaleString()} points`
              : s.type === 'mesh'
                ? `${(s.triangles * Math.max(1, s.copies)).toLocaleString()} triangles`
                : s.type === 'nothing'
                  ? 'Nothing yet'
                  : '',
          ),
      };
    },
    canvas,
    `${node}.${output} ${viewer} ${type}`,
  );

  const turn = (e: React.PointerEvent) => {
    if (!isSolid || e.button !== 0 || !(isLarge || e.altKey)) return;
    e.stopPropagation();
    const element = e.currentTarget;
    const from = { x: e.clientX, y: e.clientY, ...camera.current };
    element.setPointerCapture(e.pointerId);
    const go = (m: Event) => {
      const { clientX, clientY } = m as PointerEvent;
      camera.current.around = from.around - (clientX - from.x) * 0.6;
      camera.current.above = Math.max(-85, Math.min(85, from.above + (clientY - from.y) * 0.5));
    };
    element.addEventListener('pointermove', go);
    element.addEventListener('lostpointercapture', () => element.removeEventListener('pointermove', go), {
      once: true,
    });
  };
  const size = isLarge ? { width: 768, height: 432 } : { width: 384, height: 216 };
  return (
    <div className={styles.picture}>
      <canvas
        ref={canvas}
        {...size}
        aria-label={label}
        onPointerDown={turn}
        className={isSolid ? styles.solid : undefined}
      />
      {note && <span className={styles.note}>{note}</span>}
    </div>
  );
}

/** One channel is a line of its last seconds, a few are lines together, and many are bars of what they are now. */
function SignalChart({ node, output = 0, viewer = node, label, isLarge }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const session = useSession();
  const [state, setState] = useState<{ text: string; isEmpty: boolean }>({ text: '', isEmpty: true });
  /** What each channel is called, and what it is now. */
  const [channels, setChannels] = useState<[string, string][]>([]);
  useShown(
    () => {
      let chart: ChartHandle<any> | null = null;
      let shape = '';
      return {
        node,
        output,
        viewer,
        onSummary: (s: Summary) => {
          if (s.type !== 'signal') return setState((old) => (old.isEmpty ? old : { text: '', isEmpty: true }));
          const text = s.count === 1 ? short(s.last[0]) : `${s.count} channels`;
          setState((old) => (old.text === text && !old.isEmpty ? old : { text, isEmpty: false }));
          if (isLarge) {
            const names = s.count > 1 && s.count <= 8 ? namesOf(session, { node, output, viewer }).split('\n') : [];
            setChannels(names.map((name, c) => [name, short(s.last[c])]));
          }
          if (!box.current) return;
          const wanted = s.count > 8 ? 'bars' : s.count > 1 ? 'lines' : 'line';
          if (wanted !== shape) {
            box.current.replaceChildren();
            chart = null;
          }
          shape = wanted;
          const plain = {
            label,
            animate: false,
            legend: false,
            renderer: 'canvas' as const,
            height: isLarge ? 180 : 78,
          };
          const [def, props] =
            wanted === 'lines'
              ? [
                  lineDef,
                  {
                    ...plain,
                    data: s.lines.flatMap((line, c) => line.map((y, x) => ({ x, y, series: String(c + 1) }))),
                    series: 'series',
                    formatX: () => '',
                    yDomain: domain(s.lines.flat()),
                  },
                ]
              : wanted === 'bars' && isLarge
                ? [barDef, { ...plain, data: s.last.map((y, i) => ({ x: String(i + 1), y })) }]
                : [
                    sparklineDef,
                    {
                      ...plain,
                      variant: wanted === 'bars' ? 'bar' : 'area',
                      data: wanted === 'bars' ? s.last : (s.lines[0] ?? s.last),
                      domain: domain(wanted === 'bars' ? s.last : (s.lines[0] ?? s.last)),
                    },
                  ];
          if (chart) chart.update(props);
          else chart = mountChart(box.current, def as any, props as any);
        },
      };
    },
    box,
    `${node}.${output} ${viewer} ${label} ${isLarge}`,
  );
  return (
    <div className={styles.signal} data-large={isLarge || undefined}>
      <div ref={box} className={styles.chart} />
      {state.isEmpty ? (
        <Empty>Nothing yet</Empty>
      ) : (
        !channels.length && <span className={styles.note}>{state.text}</span>
      )}
      {!state.isEmpty && channels.length > 0 && (
        <ul className={styles.channels}>
          {channels.map(([name, value], c) => (
            <li key={c}>
              <i style={{ background: `var(--yggc-series-${c + 1})` }} />
              <Text as="span" size="small">
                {name}
              </Text>
              <Text as="span" size="small" tone="muted" numeric>
                {value}
              </Text>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
/** From 0 to 1 if the numbers are in there, so that a small wobble doesn't look like a storm. */
function domain(list: number[]): [number, number] {
  let low = 0;
  let high = 1;
  for (const it of list) {
    if (it < low) low = it;
    if (it > high) high = it;
  }
  return [low, high];
}

function Events({ node, output = 0, viewer = node }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useShown(
    () => ({ node, output, viewer, onSummary: (s) => setCount(s.type === 'event' ? s.count : 0) }),
    box,
    `${node}.${output} ${viewer}`,
  );
  return (
    <div ref={box} className={styles.events}>
      <span key={count} className={styles.flash} data-on={count > 0 || undefined} />
      <Text size="small" tone="muted" numeric>
        {count === 1 ? '1 event' : `${count.toLocaleString()} events`}
      </Text>
    </div>
  );
}

function Rows({ node, output = 0, viewer = node, isLarge }: Props) {
  const session = useSession();
  const box = useRef<HTMLDivElement>(null);
  const [table, setTable] = useState<{ rows: string[][]; count: number }>({ rows: [], count: 0 });
  useShown(
    () => {
      let last = '';
      return {
        node,
        output,
        viewer,
        onSummary: (s) => {
          const text = s.type === 'table' ? `${s.rows}\x1d${namesOf(session, { node, output, viewer })}` : '';
          if (text === last) return;
          last = text;
          setTable({
            count: s.type === 'table' ? s.rows : 0,
            rows: text
              ? text
                  .slice(text.indexOf('\x1d') + 1)
                  .split('\x1e')
                  .map((it) => it.split('\x1f'))
              : [],
          });
        },
      };
    },
    box,
    `${node}.${output} ${viewer}`,
  );
  const [head, ...rows] = table.rows;
  return (
    <div ref={box} className={styles.table} data-large={isLarge || undefined}>
      {head ? (
        <SimpleTable density="compact" bordered={false}>
          <thead>
            <tr>
              {head.map((it, i) => (
                <th key={i}>{it}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, isLarge ? 50 : 4).map((row, i) => (
              <tr key={i}>
                {row.map((it, c) => (
                  <td key={c}>{it}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </SimpleTable>
      ) : (
        <Empty>Nothing yet</Empty>
      )}
      {head && <span className={styles.note}>{table.count.toLocaleString()} rows</span>}
    </div>
  );
}
