import { useCallback, useEffect, useState } from 'react';
import { keep, kept } from './browser.ts';

/** Which parts of the window are open, and whether nodes show what they make. It is kept for the next visit. */
const PANELS = { library: true, settings: true, timeline: true, backdrop: true, previews: true };
export type Panels = typeof PANELS;
export type Panel = keyof Panels;
/** On a phone, the library and the settings go over the graph, so they start closed on each visit. */
const CLOSED = { library: false, settings: false };
const PHONE_PANELS: Panels = { ...CLOSED, timeline: false, backdrop: true, previews: false };

export function usePanels(isPhone: boolean): [Panels, (which: Panel, to?: boolean) => void] {
  const [wide, setWide] = useState(() => ({ ...PANELS, ...kept('panels', {}) }));
  const [phone, setPhone] = useState(() => ({ ...PHONE_PANELS, ...kept('panels.phone', {}), ...CLOSED }));
  useEffect(() => keep('panels', wide), [wide]);
  useEffect(() => keep('panels.phone', phone), [phone]);
  const set = isPhone ? setPhone : setWide;
  return [
    isPhone ? phone : wide,
    useCallback((which, to) => set((old) => ({ ...old, [which]: to ?? !old[which] })), [set]),
  ];
}
