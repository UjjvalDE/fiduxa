'use client';

// Admin overview: the visual dashboard (welcome, 30-day KPI trends, completion,
// Berlin booking map, revenue), marketing teaser and the latest bookings.
// To-dos and new events live in "Neuigkeiten" (/admin/neuigkeiten).
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';

import { StatusBadge } from '@/componets/site/status-badge';
import { useFormat, useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';
import type { Booking, Pagination } from '@/lib/types';

import dashboardMessages from './_dashboard-messages';
import { MarketingTeaser } from './_components/marketing-teaser';
import { StuckJobsSection } from './_components/stuck-jobs';
import { DashboardOverviewSection } from './_components/dashboard-overview';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, SectionCard } from './_components/states';
import { useApi } from './_components/use-api';

export default function AdminDashboardPage() {
  const t = useMessages(dashboardMessages);
  const c = useMessages(common);
  const f = useFormat();
  const latest = useApi<{ bookings: Booking[]; pagination: Pagination }>('/admin/bookings?limit=5');

  return (
    <>
      <PageHeader title={t.title} description={t.description} />

      <StuckJobsSection />

      {/* Trends (30 days), completion, Berlin map, revenue */}
      <DashboardOverviewSection />

      <MarketingTeaser />

      <SectionCard
        id="neueste-buchungen"
        title={t.latest.title}
        description={t.latest.description}
        actions={
          <Link
            href="/admin/buchungen"
            className="inline-flex items-center gap-1 rounded text-sm font-semibold text-pine hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t.latest.all} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      >
        {latest.error && !latest.data ? (
          <ErrorState message={latest.error} onRetry={latest.reload} />
        ) : !latest.data ? (
          <ListSkeleton rows={5} />
        ) : latest.data.bookings.length === 0 ? (
          <EmptyState icon={Sparkles} title={t.latest.emptyTitle} description={t.latest.emptyText} />
        ) : (
          <ul className="divide-y divide-border">
            {latest.data.bookings.map((b) => (
              <li key={b._id}>
                <Link
                  href={`/admin/buchungen/${b._id}`}
                  className="flex flex-col gap-1 rounded-lg px-2 py-3 hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-charcoal">
                      {b.customerDetails.name}{' '}
                      <span className="font-mono text-xs font-normal text-muted-grey">{b.reference}</span>
                    </p>
                    <p className="text-sm text-muted-grey">
                      {c.services[b.serviceId] ?? b.serviceId} · {b.areaM2} m² · {f.dateShort(b.preferredDate)},{' '}
                      {f.slot(b.slot, b.slotEnd)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-pine-dark">
                      {f.euro(b.payment?.amountCents ?? b.estimate?.totalCents)}
                    </span>
                    <StatusBadge kind="booking" status={b.status} />
                    {b.payment && <StatusBadge kind="payment" status={b.payment.status} />}
                    <span className="hidden text-xs text-muted-grey md:inline">{f.dateTime(b.createdAt)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </>
  );
}
