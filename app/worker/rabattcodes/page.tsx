'use client';

// "Rabattcodes": a cleaner's own discount codes for their customers. Bookings
// with a code go only to this cleaner; the discount comes out of their share.
// GET/POST /worker/discount-codes, PATCH /worker/discount-codes/:id { active: false }.
import { useState } from 'react';
import { BadgePercent, Copy, Info, Link2, Loader2, Plus, PowerOff } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { ApiError, api } from '@/lib/api';
import { RequireRole } from '@/lib/auth';
import { useFormat, useMessages } from '@/lib/i18n/client';
import type { CleanerCodeRules, CleanerCodeStatus, CleanerDiscountCode } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ConfirmAction } from '@/app/admin/_components/confirm-action';
import { ErrorState } from '@/app/admin/_components/states';
import { useApi, useErrorText } from '@/app/admin/_components/use-api';

import portalMessages from '../_portal-messages';
import { ChipGroup, NotAvailable, PageSkeleton, PageTitle, PortalCard, useBerlinDate } from '../_components/portal-ui';
import { useWorkerOverview } from '../_components/worker-context';
import messages from './_messages';

interface CodesResponse {
  data: CleanerDiscountCode[];
  rules: CleanerCodeRules;
}

const DEFAULT_RULES: CleanerCodeRules = { allowedPct: [5, 10, 15, 20], maxActivePerCleaner: 5, validityDays: 180, perCustomerLimit: 1 };

const STATUS_CLASSES: Record<CleanerCodeStatus, string> = {
  active: 'border-sage bg-mint text-pine-dark',
  inactive: 'border-gray-200 bg-gray-100 text-gray-700',
  expired: 'border-amber-200 bg-amber-50 text-amber-900',
};

async function copyText(text: string, ok: string, failed: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(ok);
  } catch {
    toast.error(failed);
  }
}

function CreateCode({ rules, activeCount, onCreated }: { rules: CleanerCodeRules; activeCount: number; onCreated: (c: CleanerDiscountCode) => void }) {
  const t = useMessages(messages).create;
  const f = useFormat();
  const errorText = useErrorText();
  const [pct, setPct] = useState<number>(rules.allowedPct[0] ?? 10);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = activeCount >= rules.maxActivePerCleaner;

  const create = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await api.post<{ data: CleanerDiscountCode }>('/worker/discount-codes', { discountPct: pct });
      onCreated(res.data);
      toast.success(t.created(res.data.code));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CLEANER_CODE_LIMIT') setError(t.limit(rules.maxActivePerCleaner));
      else if (err instanceof ApiError && err.status === 422) setError(t.invalidPct);
      else setError(errorText(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <PortalCard title={t.title}>
      <p className="mb-2 text-sm font-medium text-charcoal">{t.label}</p>
      <ChipGroup
        options={rules.allowedPct.map((v) => ({ value: String(v), label: t.pct(f.number(v)) }))}
        selected={[String(pct)]}
        onToggle={(v) => {
          setPct(Number(v));
          setError(null);
        }}
        disabled={pending || full}
      />
      {(full || error) && (
        <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error ?? t.limit(rules.maxActivePerCleaner)}
        </p>
      )}
      <Button type="button" className="mt-4 min-h-[44px]" onClick={create} disabled={pending || full}>
        {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="mr-2 h-4 w-4" aria-hidden="true" />}
        {pending ? t.creating : t.submit}
      </Button>
    </PortalCard>
  );
}

function CodeRow({ code: c, onChanged }: { code: CleanerDiscountCode; onChanged: (c: CleanerDiscountCode) => void }) {
  const t = useMessages(messages);
  const tl = t.list;
  const f = useFormat();
  const date = useBerlinDate();
  const isActive = c.status === 'active';

  const deactivate = async () => {
    const res = await api.patch<{ data: CleanerDiscountCode }>(`/worker/discount-codes/${encodeURIComponent(c.id)}`, { active: false });
    onChanged(res.data ?? { ...c, active: false, status: 'inactive' });
    toast.success(tl.deactivated(c.code));
  };

  return (
    <li className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <code className={cn('break-all font-mono text-base font-bold tracking-wider', isActive ? 'text-pine-dark' : 'text-muted-grey')}>{c.code}</code>
          <span className={cn('inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold', STATUS_CLASSES[c.status])}>{t.status[c.status]}</span>
        </div>
        <span className="text-sm font-semibold text-pine-dark">{tl.discount(f.number(c.discountPct))}</span>
      </div>
      <p className="mt-1 text-xs text-muted-grey">
        {[
          tl.uses(c.usedCount),
          c.expiresAt ? (c.status === 'expired' ? tl.expired(date(c.expiresAt)) : tl.expires(date(c.expiresAt))) : null,
          tl.created(date(c.createdAt)),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {isActive && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => void copyText(c.code, tl.copiedCode, tl.copyFailed)}>
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            {tl.copyCode}
          </Button>
          <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => void copyText(c.shareUrl, tl.copiedLink, tl.copyFailed)}>
            <Link2 className="mr-2 h-4 w-4" aria-hidden="true" />
            {tl.copyLink}
          </Button>
          <ConfirmAction
            trigger={
              <>
                <PowerOff className="mr-2 h-4 w-4" aria-hidden="true" />
                {tl.deactivate}
              </>
            }
            triggerSize="sm"
            triggerClassName="min-h-[44px] text-red-700"
            title={tl.deactivateTitle(c.code)}
            description={tl.deactivateText}
            confirmLabel={tl.deactivateConfirm}
            destructive
            onConfirm={deactivate}
          />
        </div>
      )}
    </li>
  );
}

function DiscountCodes() {
  const t = useMessages(messages);
  const { data, error, reload, setData } = useApi<CodesResponse>('/worker/discount-codes');

  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageSkeleton label={t.loading} />;

  const rules = data.rules ?? DEFAULT_RULES;
  const codes = data.data;
  const activeCount = codes.filter((c) => c.status === 'active').length;
  const replace = (next: CleanerDiscountCode) =>
    setData((d) => (d ? { ...d, data: d.data.map((c) => (c.id === next.id ? next : c)) } : d));

  return (
    <div className="space-y-5">
      <PageTitle title={t.title} subtitle={t.subtitle} />

      <PortalCard title={t.how.title} className="border-sage bg-mint/40">
        <ul className="space-y-1.5 text-sm text-charcoal">
          {[t.how.discount, t.how.share, t.how.once(rules.perCustomerLimit), t.how.validity(rules.validityDays), t.how.limit(rules.maxActivePerCleaner)].map(
            (line) => (
              <li key={line} className="flex items-start gap-2">
                <BadgePercent className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
                {line}
              </li>
            )
          )}
        </ul>
      </PortalCard>

      <CreateCode
        rules={rules}
        activeCount={activeCount}
        onCreated={(c) => setData((d) => (d ? { ...d, data: [c, ...d.data] } : d))}
      />

      <PortalCard title={t.list.title}>
        {codes.length === 0 ? (
          <p className="text-sm text-muted-grey">{t.list.empty}</p>
        ) : (
          <ul className="space-y-3">
            {codes.map((c) => (
              <CodeRow key={c.id} code={c} onChanged={replace} />
            ))}
          </ul>
        )}
      </PortalCard>
    </div>
  );
}

function DiscountCodesPage() {
  const { common: t } = useMessages(portalMessages);
  const { data, error, reload } = useWorkerOverview();
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageSkeleton label={t.loading} />;
  if (!data.canAccessJobs) return <NotAvailable text={t.approvedOnly} />;
  return <DiscountCodes />;
}

export default function WorkerDiscountCodesPage() {
  return (
    <RequireRole roles={['worker']}>
      <DiscountCodesPage />
    </RequireRole>
  );
}
