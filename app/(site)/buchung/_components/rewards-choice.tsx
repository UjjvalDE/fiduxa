'use client';

// Fiduxa Rewards at checkout: use points OR the promotion (never both). Every
// number comes from the server quote (`quote.rewards`) – nothing is computed here.
import { useRef } from 'react';
import { Award, Info, LoaderCircle, Tag } from 'lucide-react';

import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import pricingMessages from '../../_shared/pricing-messages';
import rewardsMessages from '../../_shared/rewards-messages';
import { promotionLabel } from '../../_shared/price-breakdown';
import type { QuoteState } from '../_lib/hooks';
import { ChoiceCard } from './choice-card';

export function RewardsChoice({
  quote,
  usePoints,
  onChange,
  authStatus,
  disabled,
  className,
}: {
  className?: string;
  quote: QuoteState;
  usePoints: boolean;
  onChange: (value: boolean) => void;
  authStatus: 'loading' | 'authenticated' | 'anonymous';
  disabled?: boolean;
}) {
  const tr = useMessages(rewardsMessages);
  const t = tr.checkout;
  const tp = useMessages(pricingMessages);
  const { locale } = useLocale();
  const f = useFormat();
  // The promotion's name is only in quotes without points → remember it for the comparison
  const promoLabel = useRef<string | null>(null);

  const q = quote.quote;
  const r = q?.rewards;
  if (q?.promotion && !r?.applied) promoLabel.current = promotionLabel(q.promotion, tp, locale);
  if (!q || !r || !r.enabled || authStatus === 'loading') return null;

  const updating = !quote.isCurrent && quote.loading;
  const pts = tr.points;

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p className="m-0 flex items-center gap-2 text-sm font-bold text-pine-dark">
        <Award className="h-4 w-4 text-pine" aria-hidden="true" /> {t.title}
      </p>
      {r.reason !== 'login' && <p className="m-0 text-xs font-semibold tabular-nums text-muted-grey">{t.balance(pts(r.availablePoints))}</p>}
    </div>
  );

  if (r.reason === 'login') {
    if (authStatus !== 'anonymous') return null;
    return (
      <div className={cn('grid gap-2', className)} data-testid="rewards-choice">
        {header}
        <p className="m-0 flex items-start gap-2 text-xs leading-relaxed text-muted-grey">
          <Info className="mt-px h-3.5 w-3.5 shrink-0 text-pine" aria-hidden="true" /> {t.loginHint}
        </p>
      </div>
    );
  }

  if (!r.eligible) {
    const why =
      r.reason === 'below_minimum'
        ? t.reasons.below_minimum(pts(r.minPoints), pts(r.availablePoints))
        : r.reason === 'price_too_low'
          ? t.reasons.price_too_low(pts(r.minPoints), f.number(r.maxPct))
          : r.reason === 'no_points'
            ? t.reasons.no_points
            : r.reason === 'service'
              ? t.reasons.service
              : r.reason === 'suspended'
                ? t.reasons.suspended
                : null;
    if (!why) return null;
    return (
      <div className={cn('grid gap-2', className)} data-testid="rewards-choice">
        {header}
        <p className="m-0 flex items-start gap-2 rounded-[10px] bg-cream p-3 text-sm leading-relaxed text-charcoal">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" /> {why}
        </p>
      </div>
    );
  }

  const pointsLine = `${t.optionPointsDetail(pts(r.points))} · ${t.remaining(pts(Math.max(0, r.availablePoints - r.points)))}`;
  const footer = (
    <div className="grid gap-1 text-xs leading-relaxed text-muted-grey">
      <p className="m-0">{t.maxNote(f.number(r.maxPct))}</p>
      {usePoints && <p className="m-0">{t.reservedNote}</p>}
      <p className="m-0 min-h-[1rem]" role="status" aria-live="polite">
        {updating ? (
          <span className="inline-flex items-center gap-1.5">
            <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" /> {t.updating}
          </span>
        ) : r.applied ? (
          <span className="font-semibold text-pine">{t.applied(pts(r.points), f.euro(r.discountCents))}</span>
        ) : (
          ''
        )}
      </p>
    </div>
  );

  const badge = (kind: 'points' | 'promotion') =>
    r.better === kind ? (
      <span className="inline-flex w-fit rounded-full bg-pine px-2 py-0.5 text-[11px] font-bold text-white">{t.better}</span>
    ) : r.better === 'equal' ? (
      <span className="inline-flex w-fit rounded-full border border-sage bg-white px-2 py-0.5 text-[11px] font-bold text-pine-dark">{t.equal}</span>
    ) : null;

  // A promotion is available too → pick ONE
  if (r.promotionAlternativeCents > 0) {
    return (
      <div className={cn('grid min-w-0 gap-3', className)} data-testid="rewards-choice">
        {header}
        <div>
          <p id="rewards-choice-title" className="m-0 text-sm font-bold text-pine-dark">
            {t.chooseTitle}
          </p>
          <p id="rewards-choice-hint" className="m-0 text-xs text-muted-grey">
            {t.chooseHint}
          </p>
        </div>
        <div role="radiogroup" aria-labelledby="rewards-choice-title" aria-describedby="rewards-choice-hint" className="grid gap-3 sm:grid-cols-2">
          <ChoiceCard type="radio" name="rewards-choice" value="promotion" checked={!usePoints} onChange={(c) => c && onChange(false)} disabled={disabled}>
            <span className="grid gap-1.5 pr-7">
              <span className="flex items-center gap-2 text-sm font-bold text-pine-dark">
                <Tag className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
                <span className="min-w-0 break-words">{promoLabel.current ?? t.optionPromotionGeneric}</span>
              </span>
              <span className="text-lg font-bold tabular-nums text-pine-dark">−{f.euro(r.promotionAlternativeCents)}</span>
              {badge('promotion')}
            </span>
          </ChoiceCard>
          <ChoiceCard type="radio" name="rewards-choice" value="points" checked={usePoints} onChange={(c) => c && onChange(true)} disabled={disabled}>
            <span className="grid gap-1.5 pr-7">
              <span className="flex items-center gap-2 text-sm font-bold text-pine-dark">
                <Award className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" /> {t.optionPoints}
              </span>
              <span className="text-lg font-bold tabular-nums text-pine-dark">−{f.euro(r.discountCents)}</span>
              <span className="text-xs text-muted-grey">{pointsLine}</span>
              {badge('points')}
            </span>
          </ChoiceCard>
        </div>
        {footer}
      </div>
    );
  }

  // Only points → simple on/off
  return (
    <div className={cn('grid gap-3', className)} data-testid="rewards-choice">
      {header}
      <ChoiceCard type="checkbox" name="use-points" value="points" checked={usePoints} onChange={onChange} disabled={disabled}>
        <span className="grid gap-1 pr-7">
          <span className="flex items-center gap-2 text-sm font-bold text-pine-dark">
            <Award className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" /> {t.use}
          </span>
          <span className="text-sm text-charcoal">{t.useDetail(pts(r.points), f.euro(r.discountCents))}</span>
          <span className="text-xs text-muted-grey">{t.remaining(pts(Math.max(0, r.availablePoints - r.points)))}</span>
        </span>
      </ChoiceCard>
      {footer}
    </div>
  );
}
