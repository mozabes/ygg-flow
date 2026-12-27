import { useEffect } from 'react';
import { useSession } from './session.ts';

/** Tells the Keyboard node which keys are down. */
export function useKeyboardNode() {
  const { engine } = useSession();
  useEffect(() => {
    const { inputs } = engine.sources;
    const stop = new AbortController();
    const { signal } = stop;
    const down = (e: KeyboardEvent) => {
      const isTyping = (e.target as Element).closest?.('input, textarea, select, [contenteditable]');
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (!e.repeat) inputs.pressed.push(key);
      inputs.keys.add(key);
    };
    addEventListener('keydown', down, { signal });
    addEventListener('keyup', (e) => inputs.keys.delete(e.key.toLowerCase()), { signal });
    addEventListener('blur', () => inputs.keys.clear(), { signal });
    return () => stop.abort();
  }, [engine]);
}
