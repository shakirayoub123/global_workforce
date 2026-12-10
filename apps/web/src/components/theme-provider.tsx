'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

/**
 * Minimal light / dark / system theme. Stored in `localStorage` under `theme`,
 * applied as the `dark` class on `<html>`. The anti-FOUC script lives in the
 * server-rendered `<head>` (see `app/layout.tsx`) so this provider doesn't
 * render any `<script>` tags of its own — Next 16 flags scripts inside React
 * components as never executed on the client.
 */
type Theme = 'light' | 'dark' | 'system';
type Resolved = 'light' | 'dark';
type ThemeContextValue = {
  theme: Theme;
  resolvedTheme: Resolved;
  setTheme: (next: Theme) => void;
};

const THEME_STORAGE_KEY = 'theme';
const THEME_EVENT = 'workforce:theme-change';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStored(): Theme {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    /* storage blocked */
  }
  return 'system';
}

function subscribeTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY || e.key === null) onChange();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(THEME_EVENT, onChange);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(THEME_EVENT, onChange);
    mq.removeEventListener('change', onChange);
  };
}

export function ThemeProvider({
  children,
  defaultTheme = 'system',
}: {
  children: ReactNode;
  defaultTheme?: Theme;
}) {
  // `useSyncExternalStore` mirrors the external theme source (localStorage +
  // OS preference) without ever calling `setState` inside an effect.
  const theme = useSyncExternalStore(subscribeTheme, readStored, () => defaultTheme);
  const prefersDark = useSyncExternalStore(
    subscribeTheme,
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
    () => false,
  );
  const resolvedTheme: Resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;

  // Keep `<html>.dark` and `color-scheme` in step with the resolved theme.
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('dark', resolvedTheme === 'dark');
    html.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  const setTheme = useCallback((next: Theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* storage blocked — still fire the event so the UI updates */
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  // Outside a provider (shouldn't happen inside `(app)` / `(auth)` trees):
  // a safe no-op so storybook-like previews never crash.
  return { theme: 'system', resolvedTheme: 'light', setTheme: () => {} };
}

/**
 * The inline script to drop into the server-rendered `<head>` — prevents the
 * flash of wrong theme before React hydrates. Export it as a string so the
 * layout can pass it to `dangerouslySetInnerHTML`.
 */
export const THEME_INIT_SCRIPT = `
(function() {
  try {
    var t = localStorage.getItem('${THEME_STORAGE_KEY}') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var html = document.documentElement;
    if (dark) {
      html.classList.add('dark');
      html.style.colorScheme = 'dark';
    } else {
      html.style.colorScheme = 'light';
    }
  } catch (_) {}
})();
`.trim();
