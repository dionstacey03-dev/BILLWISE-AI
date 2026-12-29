import { useEffect, useState } from 'react';
import { ThemePreference } from '../types';

const STORAGE_KEY = 'billwise_theme';

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    if (preference === 'dark') return 'dark';
    if (preference === 'light') return 'light';
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const next: 'light' | 'dark' =
        preference === 'system' ? (media.matches ? 'dark' : 'light') : preference;
      setResolvedTheme(next);
      if (next === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    };

    applyTheme();
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // Ignore
    }

    if (preference === 'system') {
      media.addEventListener('change', applyTheme);
      return () => media.removeEventListener('change', applyTheme);
    }
  }, [preference]);

  const toggleTheme = () => {
    setPreferenceState(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return {
    theme: resolvedTheme,
    preference,
    setPreference: setPreferenceState,
    toggleTheme,
  };
}
