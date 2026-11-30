'use client';

// "Trinkgeld" on the cleaner earnings page: tips this month (total, number of
// tipping customers), the last 12 months and the latest tips – kept separate
// from the cleaning earnings. GET /worker/tips
import { Coins, HandHeart, Hourglass, Users } from 'lucide-react';

import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';
import type { WorkerTipStats } from '@/lib/types';
import { useApi } from '@/app/admin/_components/use-api';
import { PayoutStatusBadge, PortalCard, StatTile } from '../../_components/portal-ui';
import messages from '../_tip-messages';

const LOCALE_TAGS = { de: 'de-DE', en: 'en-GB', pl: 'pl-PL' } as const;

export function TipsSection() {
  const t = useMessages(messages);
  const c = useMessages(common);
  const f = useFormat();
  const { locale } = useLocale();
  const { data, error } = useApi<WorkerTipStats>('/worker/tips');

  const monthLabel = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(LOCALE_TAGS[locale] ?? 'de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  };

  if (!data) {
    return (
      <PortalCard id="trinkgeld" title={t.title} description={t.description}>
        <p className="text-sm text-muted-grey" role={error ? 'alert' : 'status'}>
          {error ? t.error : t.loading}
        </p>
      </PortalCard>
    );
  }

  // Newest month first in the table
  const history = [...data.months].reverse();

  return (
    <PortalCard id="trinkgeld" title={t.title} description={t.description}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile icon={HandHeart} tone="accent" label={t.thisMonth} value={f.euro(data.thisMonth.cents)} />
        <StatTile icon={Users} label={t.customers} value={t.customersValue(data.thisMonth.customers)} />
        <StatTile icon={Coins} label={t.last12} value={f.euro(data.last12MonthsCents)} />
        <StatTile icon={Hourglass} label={t.open} value={f.euro(data.openCents)} />
      </div>

      {data.allTimeCents === 0 ? (
        <p className="mt-4 text-sm text-muted-grey">{t.none}</p>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="mb-2 text-sm font-bold text-pine-dark">{t.historyTitle}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-grey">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      {t.month}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      {t.count}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      {t.customers}
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      {t.amount}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.map((m) => (
                    <tr key={m.month} className={m.cents === 0 ? 'text-muted-grey' : 'text-charcoal'}>
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {monthLabel(m.month)}
                      </th>
                      <td className="py-2 pr-3 text-right tabular-nums">{m.count}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{m.customers}</td>
                      <td className="py-2 text-right font-semibold tabular-nums">{f.euro(m.cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="min-w-0">
            <h3 className="mb-2 text-sm font-bold text-pine-dark">{t.recentTitle}</h3>
            <ul className="divide-y divide-border">
              {data.recent.map((tip) => (
                <li key={tip._id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-pine-dark">{tip.serviceId ? c.services[tip.serviceId] ?? tip.serviceId : t.title}</p>
                    <p className="text-sm text-muted-grey">
                      {f.dateShort(tip.paidAt)}
                      {tip.reference && (
                        <>
                          {' · '}
                          <span className="font-mono text-xs">{tip.reference}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-base font-bold text-pine-dark">{f.euro(tip.amountCents)}</span>
                    <PayoutStatusBadge status={tip.status} dueAt={tip.dueAt} paidAt={tip.payoutPaidAt} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </PortalCard>
  );
}
