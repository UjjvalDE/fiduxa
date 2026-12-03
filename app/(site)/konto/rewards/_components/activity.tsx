'use client';

// Rewards page C: full points history with filters and pagination.
import { useState } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, History, LoaderCircle } from 'lucide-react';

import { useApi } from '@/app/admin/_components/use-api';
import { qs } from '@/lib/api';
import { useLocale, useMessages } from '@/lib/i18n/client';
import type { RewardTransaction, RewardTransactionsPage, RewardsFilter } from '@/lib/types';
import { cn } from '@/lib/utils';
import { formatBerlinDate } from '../../../_shared/promotions';
import rewardsMessages from '../../../_shared/rewards-messages';
import { ErrorBox } from '../../../buchung/_components/form-field';
import messages from '../_messages';

const FILTERS: RewardsFilter[] = ['all', 'earned', 'redeemed', 'pending', 'expired'];

const STATUS_TONE: Record<string, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-900',
  available: 'border-sage bg-mint text-pine-dark',
  posted: 'border-border bg-cream text-charcoal',
  void: 'border-border bg-cream text-muted-grey',
};

/** One ledger entry: what happened, booking, status, points (+/−), expiry */
export function TransactionRow({ tx }: { tx: RewardTransaction }) {
  const t = useMessages(messages).activity;
  const pts = useMessages(rewardsMessages).points;
  const { locale } = useLocale();
  const credit = tx.points > 0;
  const status = tx.status === 'pending' && tx.holdReason && t.hold[tx.holdReason] ? t.hold[tx.holdReason] : t.status[tx.status] ?? tx.status;
  const openLot = tx.status === 'available' && tx.remainingPoints != null && tx.remainingPoints > 0;
  const partlyUsed = openLot && tx.remainingPoints !== tx.points;
  const Icon = credit ? ArrowDownLeft : ArrowUpRight;
  // Campaign bonuses carry the campaign's name; other descriptions are internal English texts
  const detail = tx.type === 'campaign_bonus' && tx.description ? tx.description : null;

  return (
    <li className="flex items-start gap-3 border-b border-border py-3 last:border-0">
      <span
        className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full', credit ? 'bg-mint text-pine' : 'bg-cream text-muted-grey')}
        aria-hidden="true"
      >
        <Icon className="h-4 w-4" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="m-0 min-w-0 text-sm font-bold text-pine-dark">
            {t.types[tx.type] ?? tx.type}
            {detail && <span className="font-semibold text-muted-grey"> · {detail}</span>}
          </p>
          <p className={cn('m-0 shrink-0 text-sm font-bold tabular-nums', credit ? 'text-pine' : 'text-charcoal', tx.status === 'void' && 'line-through opacity-60')}>
            {credit ? '+' : '−'}
            {pts(Math.abs(tx.points))}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-grey">
          <span>{formatBerlinDate(tx.createdAt, locale)}</span>
          {tx.bookingRef &&
            (tx.booking ? (
              <Link href={`/konto/buchungen/${encodeURIComponent(tx.booking)}`} className="font-semibold text-pine underline underline-offset-2">
                {t.booking(tx.bookingRef)}
              </Link>
            ) : (
              <span>{t.booking(tx.bookingRef)}</span>
            ))}
          <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold', STATUS_TONE[tx.status] ?? STATUS_TONE.posted)}>{status}</span>
          {partlyUsed && <span>{t.left(pts(tx.remainingPoints ?? 0))}</span>}
          {openLot && tx.expiresAt && <span>{t.expires(formatBerlinDate(tx.expiresAt, locale))}</span>}
        </div>
      </div>
    </li>
  );
}

export function ActivitySection() {
  const t = useMessages(messages).activity;
  const [filter, setFilter] = useState<RewardsFilter>('all');
  const [page, setPage] = useState(1);
  const list = useApi<RewardTransactionsPage>(`/rewards/me/transactions${qs({ filter, page })}`);
  const items = list.data?.transactions ?? null;
  const pages = list.data?.pagination.pages ?? 1;

  return (
    <section id="rewards-activity" aria-labelledby="rewards-activity-title" className="scroll-mt-24 rounded-2xl border border-border bg-white p-5 sm:p-6">
      <h2 id="rewards-activity-title" className="m-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark">
        <History className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <div role="group" aria-label={t.filterLabel} className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((key) => {
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilter(key);
                setPage(1);
              }}
              className={cn(
                'inline-flex min-h-[44px] items-center rounded-[10px] border px-3.5 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine',
                active ? 'border-pine bg-mint text-pine-dark' : 'border-border bg-white text-muted-grey hover:text-pine'
              )}
            >
              {t.filters[key]}
            </button>
          );
        })}
      </div>

      <div className="mt-3" aria-live="polite" aria-busy={list.loading}>
        {list.error ? (
          <ErrorBox message={list.error} onRetry={list.reload} />
        ) : items === null ? (
          <p className="m-0 flex items-center gap-2 py-3 text-sm text-muted-grey" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.loading}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 rounded-[12px] bg-cream p-4 text-sm text-muted-grey">{filter === 'all' ? t.empty : t.emptyFiltered}</p>
        ) : (
          <ul className={cn('m-0 list-none p-0 transition-opacity', list.loading && 'opacity-60')}>
            {items.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} />
            ))}
          </ul>
        )}
      </div>

      {pages > 1 && (
        <nav aria-label={t.page(page, pages)} className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || list.loading}
            className="button button-quiet button-small min-h-[44px] disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> {t.prev}
          </button>
          <span className="text-sm font-semibold text-muted-grey" aria-live="polite">
            {t.page(page, pages)}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(pages, p + 1))}
            disabled={page >= pages || list.loading}
            className="button button-quiet button-small min-h-[44px] disabled:opacity-50"
          >
            {t.next} <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
