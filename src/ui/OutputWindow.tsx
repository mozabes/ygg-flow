import { useEffect } from 'react';
import { useStore } from '../flow/store.ts';
import { useSession } from './session.ts';

/**
 * The output in a window of its own, for a second screen. It draws with the same graphics card, so nothing is copied.
 */
export function OutputWindow({ window: other, onClose }: { window: Window; onClose(): void }) {
  const { store, engine, screens } = useSession();
  const width = useStore(store, (it) => it.flow.width);
  const height = useStore(store, (it) => it.flow.height);
  const name = useStore(store, (it) => it.flow.name);

  useEffect(() => {
    other.document.title = name;
  }, [other, name]);
  useEffect(() => {
    const { document } = other;
    const canvas = document.createElement('canvas');
    const { mouse } = engine.sources.inputs;
    Object.assign(canvas, { width, height });
    document.body.style.cssText = 'margin: 0; background: black; overflow: hidden;';
    canvas.style.cssText = 'display: block; width: 100vw; height: 100vh; object-fit: contain;';
    document.body.replaceChildren(canvas);
    const it = engine.gpu.openScreen(canvas, other);
    screens.add(it);
    const stop = () => {
      it.close();
      screens.delete(it);
    };
    other.addEventListener('pagehide', stop);
    canvas.onpointermove = (e) => {
      // The picture keeps its shape, with black beside it.
      const k = Math.min(other.innerWidth / width, other.innerHeight / height);
      mouse.x = (e.clientX - other.innerWidth / 2) / ((width * k) / 2);
      mouse.y = (other.innerHeight / 2 - e.clientY) / ((height * k) / 2);
    };
    canvas.onpointerdown = () => {
      mouse.isDown = true;
      mouse.presses++;
      engine.sound.allow();
    };
    canvas.onpointerup = () => {
      mouse.isDown = false;
    };
    canvas.ondblclick = () =>
      void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
    return () => {
      mouse.isDown = false;
      stop();
      other.removeEventListener('pagehide', stop);
    };
  }, [other, engine, screens, width, height]);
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
