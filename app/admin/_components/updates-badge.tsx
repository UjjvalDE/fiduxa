'use client';

// "Neuigkeiten" menu badge: how many new things happened since this admin last
// looked. Refreshes every minute and right after "mark as read".
import { useEffect, useState } from 'react';

import { api } from '@/lib/api';
import { defineMessages } from '@/lib/i18n/config';
import { useMessages } from '@/lib/i18n/client';

export const UPDATES_SEEN_EVENT = 'fiduxa:updates-seen';

const messages = defineMessages({
  de: { sr: (n: number) => `${n} neu` },
  en: { sr: (n: number) => `${n} new` },
  pl: { sr: (n: number) => `${n} nowych` },
});

export function UpdatesBadge() {
  const t = useMessages(messages);
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .get<{ newCount: number }>('/admin/updates/count', { retries: 0 })
        .then((r) => alive && setCount(r.newCount ?? 0))
        .catch(() => undefined);
    load();
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    window.addEventListener(UPDATES_SEEN_EVENT, load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(UPDATES_SEEN_EVENT, load);
    };
  }, []);

  if (count <= 0) return null;
  return (
    <span className="ml-auto inline-flex min-w-[22px] items-center justify-center rounded-full bg-pine px-1.5 text-xs font-bold text-white">
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t.sr(count)}</span>
    </span>
  );
}
