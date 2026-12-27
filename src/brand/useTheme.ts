import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

/** The portfolio stores its choice under the same key on the same address, so both sites agree. */
const KEY = 'theme';

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => stored() ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Only a click is remembered. Someone who never chose keeps following their system.
  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage is turned off; the choice lasts until the page closes.
    }
    setTheme(next);
  }, [theme]);

  return { theme, toggleTheme };
}
