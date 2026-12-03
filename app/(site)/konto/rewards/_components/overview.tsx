'use client';

// Rewards page: A overview (balance + recent activity), B how to earn,
// F points expiring soon, G how it works.
import Link from 'next/link';
import { ArrowRight, Award, CalendarClock, CalendarPlus, CircleAlert, ExternalLink, Hourglass, Info, ListChecks, Sparkles, Wallet } from 'lucide-react';

import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import type { MyRewards, RewardsProgram } from '@/lib/types';
import { formatBerlinDate } from '../../../_shared/promotions';
import rewardsMessages from '../../../_shared/rewards-messages';
import messages from '../_messages';
import { TransactionRow } from './activity';

export const cardClass = 'rounded-2xl border border-border bg-white p-5 sm:p-6';
export const headingClass = 'm-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark';

/* ---------- A: overview ---------- */
export function RewardsOverview({ data }: { data: MyRewards }) {
  const t = useMessages(messages);
  const pts = useMessages(rewardsMessages).points;
  const f = useFormat();
  const { locale } = useLocale();
  const { account, expiringSoon, recent, program } = data;
  const firstExpiry = expiringSoon.lots[0]?.expiresAt ?? null;
  const lastExpiry = expiringSoon.lots[expiringSoon.lots.length - 1]?.expiresAt ?? firstExpiry;

  const stats = [
    { key: 'pending', label: t.overview.pending, hint: t.overview.pendingHint, value: account.pendingPoints, icon: Hourglass },
    { key: 'reserved', label: t.overview.reserved, hint: t.overview.reservedHint, value: account.reservedPoints, icon: CalendarClock },
    { key: 'earned', label: t.overview.earned, value: account.lifetimeEarnedPoints, icon: Sparkles },
    { key: 'redeemed', label: t.overview.redeemed, value: account.lifetimeRedeemedPoints, icon: Wallet },
  ];

  return (
    <section aria-labelledby="rewards-title" className="overflow-hidden rounded-2xl border border-border bg-white">
      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <div className="grid content-start gap-5">
          <div>
            <h1 id="rewards-title" className="m-0 flex items-center gap-2 text-xl font-bold tracking-tight text-pine-dark sm:text-2xl">
              <Award className="h-6 w-6 text-pine" aria-hidden="true" /> {t.title}
            </h1>
            <p className="mb-0 mt-1 text-sm font-semibold text-muted-grey">{t.tagline}</p>
          </div>

          <div className="rounded-2xl bg-pine p-5 text-white sm:p-6">
            <p className="m-0 text-xs font-bold uppercase tracking-[0.12em] text-white/80">{t.overview.available}</p>
            <p className="m-0 mt-1 break-words text-4xl font-bold tabular-nums tracking-tight sm:text-5xl" data-testid="rewards-balance">
              {pts(account.availablePoints)}
            </p>
            <p className="m-0 mt-1 text-sm font-semibold text-white/90">{t.overview.worth(f.euro(account.availableValueCents))}</p>
            {program.redemptionEnabled && account.availablePoints > 0 && (
              <Link
                href="/buchung"
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-white px-4 py-2.5 text-sm font-bold text-pine-dark transition-colors hover:bg-mint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" /> {t.overview.redeemCta}
              </Link>
            )}
          </div>

          {account.status === 'suspended' && (
            <p className="m-0 flex items-start gap-2 rounded-[12px] border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950" role="status">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {t.overview.suspended}
            </p>
          )}

          {expiringSoon.points > 0 && lastExpiry && (
            <p className="m-0 flex flex-wrap items-start gap-x-2 gap-y-1 rounded-[12px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <strong>{t.overview.expiringSoon(pts(expiringSoon.points), formatBerlinDate(lastExpiry, locale))}</strong>{' '}
                <a href="#rewards-expiry" className="font-bold underline underline-offset-2">
                  {t.overview.expiringLink}
                </a>
              </span>
            </p>
          )}

          <dl className="m-0 grid grid-cols-2 gap-3">
            {stats.map(({ key, label, hint, value, icon: Icon }) => (
              <div key={key} className="min-w-0 rounded-[12px] border border-border bg-cream p-3">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-grey">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-pine" aria-hidden="true" /> {label}
                </dt>
                <dd className="m-0 mt-1 text-lg font-bold tabular-nums text-pine-dark">{f.number(value)}</dd>
                {hint && <dd className="m-0 text-[11px] leading-snug text-muted-grey">{hint}</dd>}
              </div>
            ))}
          </dl>
        </div>

        <div className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={headingClass}>
              <ListChecks className="h-5 w-5 text-pine" aria-hidden="true" /> {t.overview.recent}
            </h2>
            {recent.length > 0 && (
              <a href="#rewards-activity" className="text-link min-h-[44px]">
                {t.overview.allActivity} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
          {recent.length ? (
            <ul className="m-0 grid list-none gap-0 p-0">
              {recent.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} />
              ))}
            </ul>
          ) : (
            <p className="m-0 rounded-[12px] bg-cream p-4 text-sm leading-relaxed text-muted-grey">{t.overview.recentEmpty}</p>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------- B: how to earn ---------- */
export function EarnSteps({ program }: { program: RewardsProgram }) {
  const t = useMessages(messages).earn;
  const pts = useMessages(rewardsMessages).points;
  const f = useFormat();
  // "100 Punkte = 5,00 €" – the programme's own example value from the server rate
  const exampleValue = t.pointValue(pts(program.minRedeemPoints), f.euro(program.minRedeemPoints * program.pointValueCents));
  const texts = [
    t.steps[0].text,
    t.steps[1].text(pts(program.pointsPerEuro)),
    program.redemptionEnabled ? t.steps[2].text(pts(program.minRedeemPoints), exampleValue, f.number(program.maxRedeemPct)) : null,
  ];

  return (
    <section aria-labelledby="rewards-earn" className={cardClass}>
      <h2 id="rewards-earn" className={headingClass}>
        <Sparkles className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <ol className="m-0 mt-4 grid list-none gap-3 p-0">
        {t.steps.map((step, i) =>
          texts[i] ? (
            <li key={step.title} className="flex gap-3 rounded-[12px] bg-cream p-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-pine text-sm font-bold text-white" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-pine-dark">{step.title}</span>
                <span className="block text-sm leading-relaxed text-charcoal">{texts[i]}</span>
              </span>
            </li>
          ) : null
        )}
      </ol>
    </section>
  );
}

/* ---------- F: points expiring within 30 days ---------- */
export function ExpirySection({ data }: { data: MyRewards }) {
  const t = useMessages(messages).expiry;
  const pts = useMessages(rewardsMessages).points;
  const { locale } = useLocale();
  const { lots } = data.expiringSoon;

  return (
    <section id="rewards-expiry" aria-labelledby="rewards-expiry-title" className={`${cardClass} scroll-mt-24`}>
      <h2 id="rewards-expiry-title" className={headingClass}>
        <CalendarClock className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      {lots.length ? (
        <>
          <p className="mb-0 mt-2 text-sm leading-relaxed text-muted-grey">{t.text}</p>
          <ul className="m-0 mt-3 grid list-none gap-2 p-0">
            {lots.map((lot, i) => (
              <li key={`${lot.expiresAt}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                <span className="font-bold tabular-nums">{pts(lot.points)}</span>
                <span>{t.on(formatBerlinDate(lot.expiresAt, locale))}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mb-0 mt-2 text-sm leading-relaxed text-muted-grey">{t.none}</p>
      )}
    </section>
  );
}

/* ---------- G: how it works ---------- */
export function HowItWorks({ program }: { program: RewardsProgram }) {
  const tm = useMessages(messages);
  const t = tm.how;
  const pts = useMessages(rewardsMessages).points;
  const f = useFormat();
  const value = tm.earn.pointValue(pts(program.minRedeemPoints), f.euro(program.minRedeemPoints * program.pointValueCents));
  const items = [
    t.items.earning(pts(program.pointsPerEuro)),
    program.referralsEnabled ? t.items.referrals(pts(program.referrerPoints), pts(program.friendPoints)) : null,
    program.redemptionEnabled ? t.items.redemption(pts(program.minRedeemPoints), f.number(program.maxRedeemPct), value) : null,
    t.items.validity(program.validityMonths),
    t.items.cancellations,
    t.items.cash,
  ].filter((x): x is string => Boolean(x));

  return (
    <section aria-labelledby="rewards-how" className={cardClass}>
      <h2 id="rewards-how" className={headingClass}>
        <Info className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <ul className="m-0 mt-3 grid list-none gap-2 p-0">
        {items.map((item) => {
          const [label, ...rest] = item.split(': ');
          return (
            <li key={item} className="flex items-start gap-2 text-sm leading-relaxed text-charcoal">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-pine" aria-hidden="true" />
              <span className="min-w-0">
                {rest.length ? (
                  <>
                    <strong className="text-pine-dark">{label}:</strong> {rest.join(': ')}
                  </>
                ) : (
                  item
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {program.termsUrl && /^(https:\/\/|\/(?!\/))/.test(program.termsUrl) && (
        <a href={program.termsUrl} target="_blank" rel="noopener noreferrer" className="text-link mt-4 min-h-[44px]">
          {t.terms} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only"> {tm.newWindow}</span>
        </a>
      )}
    </section>
  );
}
