import { useEffect } from 'react';
import { useStore } from '../flow/store.ts';
import { useSession, type Session } from './session.ts';

/** Puts the output into a window. Gives what takes it away again. */
function fill(other: Window, { engine, screens }: Session, width: number, height: number) {
  const { document } = other;
  const { mouse } = engine.sources.inputs;
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  document.body.style.cssText = 'margin: 0; background: black; overflow: hidden;';
  canvas.style.cssText = 'display: block; width: 100vw; height: 100vh; object-fit: contain;';
  document.body.replaceChildren(canvas);
  const screen = engine.gpu.openScreen(canvas, other);
  screens.add(screen);

  canvas.onpointermove = (e) => {
    // The picture keeps its shape, with black beside it.
    const k = Math.min(other.innerWidth / width, other.innerHeight / height);
    mouse.point(e, [other.innerWidth / 2, other.innerHeight / 2], [width * k, height * k]);
  };
  canvas.onpointerdown = () => {
    mouse.press();
    engine.sound.allow();
  };
  canvas.onpointerup = () => mouse.release();
  canvas.ondblclick = () =>
    void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());

  const stop = () => {
    screen.close();
    screens.delete(screen);
  };
  other.addEventListener('pagehide', stop);
  return () => {
    mouse.release();
    stop();
    other.removeEventListener('pagehide', stop);
  };
}
const setTitle = ({ document }: Window, title: string) => Object.assign(document, { title });

/**
 * The output in a window of its own, for a second screen. It draws with the same graphics card, so nothing is copied.
 */
export function OutputWindow({ window: other, onClose }: { window: Window; onClose(): void }) {
  const session = useSession();
  const { store } = session;
  const width = useStore(store, (it) => it.flow.width);
  const height = useStore(store, (it) => it.flow.height);
  const name = useStore(store, (it) => it.flow.name);

  useEffect(() => void setTitle(other, name), [other, name]);
  useEffect(() => fill(other, session, width, height), [other, session, width, height]);
  useEffect(() => {
    // A closed window doesn't always say so.
    const timer = setInterval(() => {
      if (other.closed) onClose();
    }, 300);
    const close = () => other.close();
    addEventListener('pagehide', close);
    return () => {
      clearInterval(timer);
      removeEventListener('pagehide', close);
    };
  }, [other, onClose]);
  return null;
}
