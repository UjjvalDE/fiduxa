'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ListOrdered, Search } from 'lucide-react';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { qs } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';

import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, PaginationBar } from '../../_components/states';
import { berlinToday, useApi, useQueryParams } from '../../_components/use-api';
import { DateRangeBar, ExportCsvButton, resolveRange } from '../_components/rewards-ui';
import { TransactionList } from '../_components/tx-table';
import rewardsMessages from '../_messages';
import { REWARD_TX_TYPES, type Pagination, type RewardTx } from '../_types';

const KEYS = ['search', 'group', 'type', 'status', 'range', 'from', 'to', 'page'] as const;
const GROUPS = ['earned', 'redeemed', 'admin', 'reversed', 'expired'] as const;

function Ledger() {
  const t = useMessages(rewardsMessages);
  const tl = t.ledger;
  const router = useRouter();
  const { values, setParams } = useQueryParams(KEYS);
  const [draft, setDraft] = useState(values.search);
  useEffect(() => setDraft(values.search), [values.search]);
  const ids = { search: useId(), group: useId(), type: useId(), status: useId() };
  const range = values.range ? resolveRange(values) : null;
  const filters = { search: values.search, group: values.group, type: values.type, status: values.status, from: range?.from, to: range?.to };
  const { data, error, loading, reload } = useApi<{ transactions: RewardTx[]; pagination: Pagination }>(
    `/admin/rewards/transactions${qs({ ...filters, page: values.page, limit: 50 })}`
  );
  const hasFilters = Boolean(values.search || values.group || values.type || values.status || values.range);

  return (
    <>
      <PageHeader
        title={tl.title}
        description={tl.description}
        actions={<ExportCsvButton path={`/admin/rewards/transactions/export.csv${qs(filters)}`} filename={`fiduxa-rewards-transaktionen-${berlinToday()}.csv`} />}
      />

      <div className="mb-4 space-y-3 rounded-2xl border border-border bg-white p-4">
        <form
          role="search"
          className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_180px_200px_160px_auto] xl:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ search: draft.trim() });
          }}
        >
          <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
            <Label htmlFor={ids.search}>{tl.searchLabel}</Label>
            <Input id={ids.search} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={tl.searchPlaceholder} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.group}>{tl.groupLabel}</Label>
            <NativeSelect id={ids.group} value={values.group} onChange={(e) => setParams({ group: e.target.value, type: null })}>
              <option value="">{tl.groupAll}</option>
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {t.txGroup[g]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.type}>{tl.typeLabel}</Label>
            <NativeSelect id={ids.type} value={values.type} onChange={(e) => setParams({ type: e.target.value, group: null })}>
              <option value="">{tl.typeAll}</option>
              {REWARD_TX_TYPES.map((ty) => (
                <option key={ty} value={ty}>
                  {t.txType[ty]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.status}>{tl.statusLabel}</Label>
            <NativeSelect id={ids.status} value={values.status} onChange={(e) => setParams({ status: e.target.value })}>
              <option value="">{tl.statusAll}</option>
              {(['pending', 'available', 'posted'] as const).map((s) => (
                <option key={s} value={s}>
                  {t.txStatus[s]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="outline">
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              {t.common.search}
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={() => router.replace('/admin/rewards/transaktionen')}>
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
      ) : data.transactions.length === 0 ? (
        <EmptyState icon={ListOrdered} title={tl.emptyTitle} description={hasFilters ? tl.emptyFiltered : tl.emptyAll} />
      ) : (
        <div aria-busy={loading} className="rounded-2xl border border-border bg-white p-3 md:border-0 md:bg-transparent md:p-0">
          <TransactionList items={data.transactions} onChanged={reload} />
          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={(page) => setParams({ page })} />
        </div>
      )}
    </>
  );
}

export default function RewardsLedgerPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Ledger />
    </Suspense>
  );
}
