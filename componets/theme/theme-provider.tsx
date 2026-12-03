'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

/** Storage key for the per-device choice (light / dark / system) */
export const THEME_STORAGE_KEY = 'fiduxa_theme';

/**
 * Light / dark mode for the whole app. Follows the device setting until the
 * visitor picks a mode with the ThemeToggle; next-themes stores that choice in
 * localStorage and sets the `dark` class on <html> before the first paint.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange storageKey={THEME_STORAGE_KEY}>
      {children}
    </NextThemesProvider>
  );
}
