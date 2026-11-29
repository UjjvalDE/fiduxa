'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Thin progress bar at the top of the page. Starts the moment an internal
 * link is clicked and finishes when the new route has rendered, so a click
 * always gives instant feedback even while the next page is still loading.
 */
export function NavProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const doneTimer = useRef<ReturnType<typeof setTimeout>>();
  const safetyTimer = useRef<ReturnType<typeof setTimeout>>();

  // Route changed → finish the bar
  useEffect(() => {
    clearTimeout(safetyTimer.current);
    setState((s) => (s === 'loading' ? 'done' : s));
    doneTimer.current = setTimeout(() => setState('idle'), 300);
    return () => clearTimeout(doneTimer.current);
  }, [pathname, searchParams]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      clearTimeout(doneTimer.current);
      setState('loading');
      // Never leave the bar hanging (e.g. navigation cancelled)
      clearTimeout(safetyTimer.current);
      safetyTimer.current = setTimeout(() => setState('idle'), 15000);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  if (state === 'idle') return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        className="h-full bg-pine shadow-[0_0_8px_rgba(0,0,0,0.15)]"
        style={{
          width: state === 'done' ? '100%' : '85%',
          opacity: state === 'done' ? 0 : 1,
          transition: state === 'done' ? 'width 150ms ease-out, opacity 250ms ease 100ms' : 'width 8s cubic-bezier(0.1, 0.7, 0.2, 1)',
          animation: state === 'loading' ? 'fx-nav-start 8s cubic-bezier(0.1, 0.7, 0.2, 1)' : undefined,
        }}
      />
      <style>{'@keyframes fx-nav-start { from { width: 0% } to { width: 85% } }'}</style>
    </div>
  );
}
