'use client';

// Header badge for logged-in customers: points balance + a small progress bar
// to the next reward step (first: the minimum to redeem, then every further
// 100 points = 5 €). Links to the rewards page. Hidden while the programme is off.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Award } from 'lucide-react';

import { api } from '@/lib/api';
import { defineMessages } from '@/lib/i18n/config';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

type Summary = { enabled: boolean; availablePoints?: number; availableValueCents?: number; pendingPoints?: number; minRedeemPoints?: number; pointValueCents?: number };

const messages = defineMessages({
  de: {
    points: (n: string) => `${n} P`,
    untilRedeem: (n: string) => `Noch ${n} Punkte bis zum Einlösen`,
    untilNext: (n: string, euro: string) => `Noch ${n} Punkte bis zu weiteren ${euro}`,
    worth: (euro: string) => `Wert ${euro}`,
    pending: (n: string) => `+${n} ausstehend (z. B. Barzahlung noch nicht bestätigt)`,
    label: (points: string, euro: string, next: string) => `Fiduxa Rewards: ${points} Punkte (${euro}). ${next}. Zu deinen Punkten`,
  },
  en: {
    points: (n: string) => `${n} pts`,
    untilRedeem: (n: string) => `${n} points to go until you can redeem`,
    untilNext: (n: string, euro: string) => `${n} points to go for another ${euro}`,
    worth: (euro: string) => `Worth ${euro}`,
    pending: (n: string) => `+${n} pending (e.g. cash payment not confirmed yet)`,
    label: (points: string, euro: string, next: string) => `Fiduxa Rewards: ${points} points (${euro}). ${next}. Open your points`,
  },
  pl: {
    points: (n: string) => `${n} pkt`,
    untilRedeem: (n: string) => `Jeszcze ${n} pkt do wykorzystania`,
    untilNext: (n: string, euro: string) => `Jeszcze ${n} pkt do kolejnych ${euro}`,
    worth: (euro: string) => `Wartość ${euro}`,
    pending: (n: string) => `+${n} oczekujących (np. płatność gotówką niepotwierdzona)`,
    label: (points: string, euro: string, next: string) => `Fiduxa Rewards: ${points} pkt (${euro}). ${next}. Otwórz punkty`,
  },
});

const STEP = 100; // after the minimum: every 100 points = one more step

export function PointsBadge({ className }: { className?: string }) {
  const pathname = usePathname();
  const t = useMessages(messages);
  const f = useFormat();
  const [summary, setSummary] = useState<Summary | null>(null);

  // Fresh balance on every page change (cheap endpoint)
  useEffect(() => {
    let alive = true;
    api
      .get<Summary>('/rewards/me/summary', { retries: 0 })
      .then((res) => alive && setSummary(res))
      .catch(() => alive && setSummary(null));
    return () => {
      alive = false;
    };
  }, [pathname]);

  if (!summary?.enabled) return null;
  const points = summary.availablePoints ?? 0;
  const min = summary.minRedeemPoints ?? 100;
  const value = summary.pointValueCents ?? 5;
  const below = points < min;
  const progress = below ? points / min : (points % STEP) / STEP;
  const missing = below ? min - points : STEP - (points % STEP);
  const pending = summary.pendingPoints ?? 0;
  const next = below ? t.untilRedeem(f.number(missing)) : t.untilNext(f.number(missing), f.euro(STEP * value));
  const pendingText = pending > 0 ? ` · ${t.pending(f.number(pending))}` : '';

  return (
    <Link
      href="/konto/rewards"
      title={`${t.worth(f.euro(summary.availableValueCents ?? 0))} · ${next}${pendingText}`}
      aria-label={`${t.label(f.number(points), f.euro(summary.availableValueCents ?? 0), next)}${pendingText}`}
      className={cn(
        'flex min-h-[44px] items-center gap-2 rounded-full border border-sage bg-mint/70 px-3 py-1.5 text-pine-dark transition hover:border-pine focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine',
        pathname?.startsWith('/konto/rewards') && 'border-pine',
        className
      )}
    >
      <Award className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
      <span className="flex flex-col gap-1">
        <span className="text-xs font-bold leading-none tabular-nums">
          {t.points(f.number(points))}
          {/* Earned but not usable yet (e.g. cash not confirmed) */}
          {pending > 0 && <span className="ml-1 font-semibold text-muted-grey">+{f.number(pending)}</span>}
        </span>
        {/* Progress to the next reward step */}
        <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-white" aria-hidden="true">
          <span className="block h-full rounded-full bg-pine transition-all" style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }} />
        </span>
      </span>
    </Link>
  );
}
