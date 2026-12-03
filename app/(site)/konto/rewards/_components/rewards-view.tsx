'use client';

// /konto/rewards – Fiduxa Rewards for the customer: balance, how to earn,
// referral link + tracking, activity, expiry and the rules. All numbers come
// from GET /rewards/me (no example values).
import { Award, LoaderCircle } from 'lucide-react';

import { useApi } from '@/app/admin/_components/use-api';
import { useMessages } from '@/lib/i18n/client';
import type { MyRewards } from '@/lib/types';
import { ErrorBox } from '../../../buchung/_components/form-field';
import messages from '../_messages';
import { ActivitySection } from './activity';
import { EarnSteps, ExpirySection, HowItWorks, RewardsOverview } from './overview';
import { ReferFriend, ReferralTracking } from './referrals';

export function RewardsView() {
  const t = useMessages(messages);
  const me = useApi<MyRewards & { success?: boolean }>('/rewards/me');

  if (me.errorStatus === 404) {
    return (
      <section aria-labelledby="rewards-title" className="rounded-2xl border border-border bg-white p-5 sm:p-6">
        <h1 id="rewards-title" className="m-0 flex items-center gap-2 text-xl font-bold tracking-tight text-pine-dark">
          <Award className="h-5 w-5 text-pine" aria-hidden="true" /> {t.unavailableTitle}
        </h1>
        <p className="mb-0 mt-2 text-sm leading-relaxed text-muted-grey">{t.unavailableText}</p>
      </section>
    );
  }

  if (!me.data) {
    return (
      <section aria-labelledby="rewards-title" className="rounded-2xl border border-border bg-white p-5 sm:p-6">
        <h1 id="rewards-title" className="m-0 flex items-center gap-2 text-xl font-bold tracking-tight text-pine-dark">
          <Award className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
        </h1>
        {me.error ? (
          <div className="mt-4">
            <ErrorBox message={me.error} onRetry={me.reload} retryLabel={t.retry} />
          </div>
        ) : (
          <p className="mb-0 mt-4 flex items-center gap-2 text-sm text-muted-grey" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.loading}
          </p>
        )}
      </section>
    );
  }

  const data = me.data;
  const { program } = data;

  return (
    <div className="grid gap-6">
      <RewardsOverview data={data} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          {program.referralsEnabled && <ReferFriend program={program} referral={data.referral} />}
          <EarnSteps program={program} />
        </div>
        <div className="grid content-start gap-6">
          <ExpirySection data={data} />
          {program.referralsEnabled && <ReferralTracking />}
        </div>
      </div>
      <ActivitySection />
      <HowItWorks program={program} />
    </div>
  );
}
