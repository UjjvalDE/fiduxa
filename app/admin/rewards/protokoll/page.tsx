'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Filter, ScrollText } from 'lucide-react';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, PaginationBar } from '../../_components/states';
import { useApi, useQueryParams } from '../../_components/use-api';
import { AuditChange, auditReason } from '../_components/audit-change';
import { DateRangeBar, resolveRange } from '../_components/rewards-ui';
import rewardsMessages from '../_messages';
import type { AuditEntry, Pagination } from '../_types';

const KEYS = ['action', 'entityId', 'range', 'from', 'to', 'page'] as const;
const SELF_ACTIONS = ['rewards.transactions_exported', 'rewards.report_exported'];

function entityHref(e: AuditEntry): string | null {
  if (!e.entityId) return null;
  switch (e.entityType) {
    case 'User':
      return SELF_ACTIONS.includes(e.action) ? null : `/admin/rewards/kunden/${e.entityId}`;
    case 'RewardTransaction':
      return `/admin/rewards/transaktionen?search=${e.entityId}`;
    case 'Referral':
      return `/admin/rewards/empfehlungen/${e.entityId}`;
    case 'RewardCampaign':
      return '/admin/rewards/kampagnen';
    case 'RewardFlag':
      return '/admin/rewards/pruefung';
    default:
      return null;
  }
}

function AuditList() {
  const t = useMessages(rewardsMessages);
  const ta = t.audit;
  const f = useFormat();
  const router = useRouter();
  const { values, setParams } = useQueryParams(KEYS);
  const [entityDraft, setEntityDraft] = useState(values.entityId);
  useEffect(() => setEntityDraft(values.entityId), [values.entityId]);
  const ids = { action: useId(), entity: useId() };
  const range = values.range ? resolveRange(values) : null;
  const { data, error, loading, reload } = useApi<{ entries: AuditEntry[]; pagination: Pagination }>(
    `/admin/rewards/audit${qs({ action: values.action, entityId: values.entityId, from: range?.from, to: range?.to, page: values.page, limit: 50 })}`
  );
  const hasFilters = Boolean(values.action || values.entityId || values.range);

  return (
    <>
      <PageHeader title={ta.title} description={ta.description} />

      <div className="mb-4 space-y-3 rounded-2xl border border-border bg-white p-4">
        <form
          role="search"
          className="grid gap-3 md:grid-cols-[1fr_280px_auto] md:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ entityId: entityDraft.trim() });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={ids.entity}>{ta.entityLabel}</Label>
            <Input id={ids.entity} value={entityDraft} onChange={(e) => setEntityDraft(e.target.value)} placeholder={ta.entityPlaceholder} className="font-mono" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.action}>{ta.actionLabel}</Label>
            <NativeSelect id={ids.action} value={values.action} onChange={(e) => setParams({ action: e.target.value })}>
              <option value="">{ta.actionAll}</option>
              {Object.entries(ta.actions)
                .sort(([, a], [, b]) => a.localeCompare(b))
                .map(([key, label]) => (
                  <option key={key} value={key.replace(/^rewards\./, '')}>
                    {label}
                  </option>
                ))}
            </NativeSelect>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="outline">
              <Filter className="mr-2 h-4 w-4" aria-hidden="true" />
              {t.common.filter}
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={() => router.replace('/admin/rewards/protokoll')}>
                {t.common.reset}
              </Button>
            )}
          </div>
        </form>
        {range ? (
          <div className="flex flex-wrap items-end gap-2">
            <DateRangeBar preset={range.preset} from={range.from} to={range.to} onChange={(n) => setParams({ range: n.range, from: n.from ?? null, to: n.to ?? null })} />
            <Button type="button" variant="ghost" size="sm" onClick={() => setParams({ range: null, from: null, to: null })}>
              {t.common.reset}
            </Button>
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="px-0 text-pine" onClick={() => setParams({ range: 'd30' })}>
            + {t.range.label}
          </Button>
        )}
      </div>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.entries.length === 0 ? (
        <EmptyState icon={ScrollText} title={ta.emptyTitle} description={hasFilters ? ta.emptyFiltered : undefined} />
      ) : (
        <div aria-busy={loading}>
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-white md:block">
            <table className="w-full min-w-[900px] text-sm">
              <caption className="sr-only">{ta.caption}</caption>
              <thead>
                <tr className="border-b border-border bg-cream/60 text-left text-xs font-medium text-muted-grey">
                  <th scope="col" className="px-3 py-3">{ta.colTime}</th>
                  <th scope="col" className="px-3 py-3">{ta.colAdmin}</th>
                  <th scope="col" className="px-3 py-3">{ta.colAction}</th>
                  <th scope="col" className="px-3 py-3">{ta.colEntity}</th>
                  <th scope="col" className="px-3 py-3">{ta.colChange}</th>
                  <th scope="col" className="px-3 py-3">{ta.colReason}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border align-top">
                {data.entries.map((e) => {
                  const href = entityHref(e);
                  return (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-grey">{f.dateTime(e.at)}</td>
                      <td className="max-w-[180px] px-3 py-3">
                        {e.actor ? (
                          <>
                            <span className="text-charcoal">{e.actor.name}</span>
                            <span className="block break-all text-xs text-muted-grey">{e.actor.email}</span>
                          </>
                        ) : (
                          <span className="text-muted-grey">{t.common.system}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="text-charcoal">{ta.actions[e.action] ?? e.action}</span>
                        <span className="block font-mono text-[11px] text-muted-grey">{e.action}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="text-charcoal">{SELF_ACTIONS.includes(e.action) ? t.common.admin : ta.entities[e.entityType ?? ''] ?? e.entityType}</span>
                        <span className="block font-mono text-[11px]">
                          {href ? (
                            <Link href={href} className="text-pine hover:underline">
                              {e.entityId}
                            </Link>
                          ) : (
                            <span className="text-muted-grey">{e.entityId}</span>
                          )}
                        </span>
                      </td>
                      <td className="max-w-[320px] px-3 py-3">
                        <AuditChange before={e.before} after={e.after} />
                      </td>
                      <td className="max-w-[260px] break-words px-3 py-3 text-charcoal">{auditReason(e.after) || <span className="text-muted-grey">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {data.entries.map((e) => {
              const href = entityHref(e);
              const reason = auditReason(e.after);
              return (
                <li key={e.id} className="rounded-2xl border border-border bg-white p-4">
                  <p className="font-semibold text-charcoal">{ta.actions[e.action] ?? e.action}</p>
                  <p className="text-xs text-muted-grey">
                    {f.dateTime(e.at)} · {e.actor?.name ?? t.common.system}
                  </p>
                  <p className="mt-2 text-xs">
                    <span className="text-muted-grey">{SELF_ACTIONS.includes(e.action) ? t.common.admin : ta.entities[e.entityType ?? ''] ?? e.entityType}: </span>
                    {href ? (
                      <Link href={href} className="break-all font-mono text-pine hover:underline">
                        {e.entityId}
                      </Link>
                    ) : (
                      <span className="break-all font-mono text-muted-grey">{e.entityId}</span>
                    )}
                  </p>
                  <div className="mt-2">
                    <AuditChange before={e.before} after={e.after} />
                  </div>
                  {reason && <p className="mt-2 break-words text-sm text-charcoal">{reason}</p>}
                </li>
              );
            })}
          </ul>

          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={(page) => setParams({ page })} />
        </div>
      )}
    </>
  );
}

export default function RewardsAuditPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <AuditList />
    </Suspense>
  );
}
