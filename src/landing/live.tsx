/** What the page has running: projects on the real engine, which stop while nobody sees them. */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { Engine } from '../engine/engine.ts';
import * as edits from '../flow/edits.ts';
import { Store, useStore } from '../flow/store.ts';
import type { Flow } from '../flow/types.ts';
import { Graph, type GraphEvents } from '../ui/graph/Graph.tsx';
import { Session } from '../ui/session.ts';
import { heightOf } from '../ui/graph/wires.ts';

/** `null` while it opens, and `'none'` in a browser that can't run it. */
export type Live = Session | 'none' | null;
export const sessionOf = (it: Live) => (it instanceof Session ? it : null);

const withVolume = (flow: Flow, isLoud: boolean) =>
  flow.nodes
    .filter((it) => it.kind === 'speaker')
    .reduce((it, { id }) => edits.set(it, id, 'volume', isLoud ? 0.7 : 0), flow);

/**
 * Opens a project when `region` comes near, and runs it while `region` can be seen. Only the one in the middle of the
 * window is heard.
 */
export function useLive(region: RefObject<HTMLElement | null>, load: () => Promise<Flow>, isLoud: boolean): Live {
  const [live, setLive] = useState<Live>(null);
  const [isNear, setIsNear] = useState(false);
  const [isSeen, setIsSeen] = useState(false);
  const [isMiddle, setIsMiddle] = useState(false);
  useEffect(() => {
    const watch = (rootMargin: string, tell: (is: boolean) => void) => {
      const it = new IntersectionObserver(([entry]) => tell(entry.isIntersecting), { rootMargin });
      it.observe(region.current!);
      return it;
    };
    const all = [
      watch('100% 0px', (is) => {
        if (is) setIsNear(true);
      }),
      watch('0px', setIsSeen),
      watch('-50% 0px', setIsMiddle),
    ];
    return () => all.forEach((it) => it.disconnect());
  }, [region]);
  const loadFirst = useEffectEvent(load);
  useEffect(() => {
    if (!isNear) return;
    let session: Session | null = null;
    let isGone = false;
    void (async () => {
      const flow = withVolume(await loadFirst(), false);
      const engine = await Engine.open(flow, './engine.wasm');
      if (isGone) return;
      if (!engine) return setLive('none');
      const store = new Store();
      store.open(flow);
      session = new Session(store, engine);
      void engine.gpu.device.lost.then(() => {
        session?.close();
        if (!isGone) setLive('none');
      });
      setLive(session);
    })().catch((error) => {
      console.error(error);
      if (!isGone) setLive('none');
    });
    return () => {
      isGone = true;
      session?.close();
    };
  }, [isNear]);
  useEffect(() => {
    const it = sessionOf(live);
    it?.pause(!isSeen);
  }, [live, isSeen]);

  const session = sessionOf(live);
  const isHeard = isLoud && isMiddle;
  useEffect(() => {
    if (!session) return;
    const set = () => {
      const { store } = session;
      const volume = isHeard ? 0.7 : 0;
      if (store.flow.nodes.some((it) => it.kind === 'speaker' && it.settings.volume !== volume))
        store.edit((it) => withVolume(it, isHeard), 'volume');
    };
    set();
    if (!isHeard) session.engine.sound.hush();
    // Another project, or another step, starts silent.
    return session.store.subscribe(set);
  }, [session, isHeard]);
  return live;
}

/** What Screen gets, over the whole box. It reads the pointer wherever that is on the page. */
export function Picture({ session, className }: { session: Session; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useStore(session.store, (it) => it.flow.width);
  const height = useStore(session.store, (it) => it.flow.height);
  useEffect(() => {
    const element = canvas.current!;
    const it = session.engine.gpu.openScreen(element);
    session.screens.add(it);
    const move = (e: PointerEvent) => {
      const at = element.getBoundingClientRect();
      const k = Math.max(at.width / width, at.height / height);
      const { mouse } = session.engine.sources.inputs;
      mouse.point(e, [at.left + at.width / 2, at.top + at.height / 2], [width * k, height * k]);
    };
    addEventListener('pointermove', move);
    return () => {
      it.close();
      session.screens.delete(it);
      removeEventListener('pointermove', move);
    };
  }, [session, width, height]);
  return <canvas ref={canvas} width={width} height={height} className={className} aria-hidden="true" />;
}

export interface Extent {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** The room that the nodes take, with a border around it. */
const BORDER = 48;
export function extentOf(flow: Flow): Extent {
  const nodes = edits.byId(flow);
  const all = flow.nodes.filter((it) => it.within === undefined);
  const left = Math.min(...all.map((it) => it.x));
  const top = Math.min(...all.map((it) => it.y));
  return {
    left: left - BORDER,
    top: top - BORDER,
    width: Math.max(...all.map((it) => it.x + edits.WIDTH)) - left + 2 * BORDER,
    height: Math.max(...all.map((it) => it.y + heightOf(nodes, it))) - top + 2 * BORDER,
  };
}

const NOTHING: GraphEvents = { onAdd: () => {}, onDrive: () => {} };
/**
 * The editor's own graph, to look at. It is as large as `whole`, so its place 0, 0 is at `-left, -top`, and whoever
 * shows it moves it around.
 */
export function StillGraph({ whole }: { whole: Extent }) {
  return (
    <div inert style={{ width: whole.width, height: whole.height }}>
      <Graph events={NOTHING} isClear />
    </div>
  );
}
