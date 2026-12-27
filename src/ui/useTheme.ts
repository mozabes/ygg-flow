import { useLayoutEffect, useState } from 'react';

export const THEMES = { dark: 'Dark', light: 'Light', auto: 'Same as the system' };
export type Theme = keyof typeof THEMES;
const KEY = 'ygg-flow.theme';

/** `auto` has no class, and follows the system. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const last = localStorage.getItem(KEY);
      return last && last in THEMES ? (last as Theme) : 'dark';
    } catch {
      return 'dark';
    }
  });
  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    classList.remove('ygg-theme-dark', 'ygg-theme-light');
    if (theme !== 'auto') classList.add(`ygg-theme-${theme}`);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // It is only not kept.
    }
  }, [theme]);
  return [theme, setTheme] as const;
}
