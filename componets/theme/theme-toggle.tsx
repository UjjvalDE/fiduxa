'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/componets/ui/dropdown-menu';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import messages from './messages';

type Mode = 'light' | 'dark' | 'system';
const MODES: { value: Mode; icon: typeof Sun }[] = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
];

const useThemeChoice = () => {
  const { theme, setTheme, resolvedTheme } = useTheme();
  // The stored choice is only known in the browser: render a neutral state
  // on the server and for the first client render (no hydration mismatch).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const choice: Mode = mounted && (theme === 'light' || theme === 'dark') ? theme : 'system';
  const isDark = mounted && resolvedTheme === 'dark';
  return { mounted, choice, isDark, setTheme };
};

/**
 * Sun / moon button that opens a small menu: light, dark or device setting.
 * `tone="light"` for dark green bars (site topline).
 */
export function ThemeToggle({ className, tone = 'dark' }: { className?: string; tone?: 'dark' | 'light' }) {
  const t = useMessages(messages);
  const { choice, isDark, setTheme } = useThemeChoice();
  const Icon = isDark ? Moon : Sun;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={t.current(t[choice])}
        title={t.current(t[choice])}
        className={cn(
          'inline-flex h-8 min-w-[2rem] items-center justify-center gap-1 rounded-md px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          tone === 'light' ? 'text-white/80 hover:bg-white/15 hover:text-white' : 'text-muted-grey hover:bg-mint hover:text-pine',
          className
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
        {choice === 'system' && <Monitor className="h-3 w-3 opacity-70" aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[11rem]">
        <DropdownMenuLabel className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={choice} onValueChange={(value) => setTheme(value)}>
          {MODES.map(({ value, icon: ItemIcon }) => (
            <DropdownMenuRadioItem key={value} value={value} className="cursor-pointer gap-2">
              <ItemIcon className="h-4 w-4" aria-hidden="true" />
              {t[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Three labelled buttons (light / dark / device) – for the phone menu */
export function ThemeSegmented({ className }: { className?: string }) {
  const t = useMessages(messages);
  const { choice, setTheme } = useThemeChoice();

  return (
    <div role="group" aria-label={t.label} className={cn('grid grid-cols-3 gap-1 rounded-xl border border-border bg-white p-1', className)}>
      {MODES.map(({ value, icon: Icon }) => {
        const active = value === choice;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => setTheme(value)}
            className={cn(
              'flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? 'bg-mint text-pine' : 'text-muted-grey hover:text-pine'
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t[value]}</span>
          </button>
        );
      })}
    </div>
  );
}
