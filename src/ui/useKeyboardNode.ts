import { useEffect } from 'react';
import { useSession } from './session.ts';

/** Tells the Keyboard node which keys are down. */
export function useKeyboardNode() {
  const { engine } = useSession();
  useEffect(() => {
    const { worker } = engine;
    const stop = new AbortController();
    const { signal } = stop;
    const down = (e: KeyboardEvent) => {
      const isTyping = (e.target as Element).closest?.('input, textarea, select, [contenteditable]');
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;
      worker.tell('key', e.key.toLowerCase(), true, !e.repeat);
    };
    addEventListener('keydown', down, { signal });
    addEventListener('keyup', (e) => worker.tell('key', e.key.toLowerCase(), false, false), { signal });
    addEventListener('blur', () => worker.tell('letGoOfKeys'), { signal });
    return () => stop.abort();
  }, [engine]);
}
