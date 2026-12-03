'use client';

// Balance-affecting customer actions: add/remove points, suspend/restore
// rewards, recalculate the cached balance. All go through ActionDialog
// (reason → preview → confirm, one requestId per dialog session).
import { useId, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import rewardsMessages from '../_messages';
import type { AccountView } from '../_types';
import { ActionDialog } from './action-dialog';
import { usePoints } from './rewards-ui';

const parseInt0 = (raw: string) => (/^\s*\d+\s*$/.test(raw) ? Number(raw.trim()) : NaN);

export function AdjustPointsDialog({
  customerId,
  customerName,
  available,
  pointValueCents,
  open,
  onOpenChange,
  onDone,
}: {
  customerId: string;
  customerName: string;
  available: number;
  /** Current point value (for the nominal preview); optional */
  pointValueCents?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const t = useMessages(rewardsMessages);
  const tt = t.customer.adjustDialog;
  const f = useFormat();
  const pts = usePoints();
  const ids = { amount: useId(), dir: useId() };
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [amount, setAmount] = useState('');
  const n = parseInt0(amount);
  const signed = direction === 'add' ? n : -n;

  const reset = (o: boolean) => {
    if (o) {
      setDirection('add');
      setAmount('');
    }
    onOpenChange(o);
  };

  return (
    <ActionDialog
      open={open}
      onOpenChange={reset}
      title={tt.title}
      description={tt.description}
      validate={() => {
        if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return tt.invalidAmount;
        if (direction === 'remove' && n > available) return tt.tooMany;
        return null;
      }}
      preview={[
        [t.common.customer, customerName],
        [tt.previewChange, pts(signed, true)],
        [tt.previewAvailable, `${pts(available)} → ${pts(available + (Number.isFinite(signed) ? signed : 0))}`],
        ...(pointValueCents ? ([[tt.previewValue, f.euro(Math.abs(signed) * pointValueCents)]] as [string, string][]) : []),
      ]}
      previewNote={
        Number.isFinite(n) && n >= 1000 ? (
          <p className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {tt.large}
          </p>
        ) : null
      }
      destructive={direction === 'remove'}
      onConfirm={async ({ reason, requestId }) => {
        const res = await api.post<{ repeated?: boolean }>(`/admin/rewards/customers/${customerId}/adjust`, { points: signed, reason, requestId }, { idempotent: true });
        toast.success(res.repeated ? tt.repeated : tt.done(pts(signed, true)));
        onDone();
      }}
    >
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{tt.direction}</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" id={ids.dir}>
          {(['add', 'remove'] as const).map((d) => (
            <label
              key={d}
              className={cn(
                'flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
                direction === d ? 'border-pine bg-mint text-pine-dark' : 'border-border text-charcoal hover:bg-cream'
              )}
            >
              <input type="radio" name={ids.dir} value={d} checked={direction === d} onChange={() => setDirection(d)} className="accent-[#174D3A]" />
              {d === 'add' ? tt.add : tt.remove}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1.5">
        <Label htmlFor={ids.amount}>{tt.amount}</Label>
        <Input id={ids.amount} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-describedby={`${ids.amount}-hint`} />
        <p id={`${ids.amount}-hint`} className="text-xs text-muted-grey">
          {tt.amountHint(pts(available))}
        </p>
      </div>
    </ActionDialog>
  );
}

export function SuspendDialog({
  customerId,
  customerName,
  mode,
  open,
  onOpenChange,
  onDone,
}: {
  customerId: string;
  customerName: string;
  mode: 'suspend' | 'restore';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (account?: AccountView) => void;
}) {
  const t = useMessages(rewardsMessages);
  const tt = mode === 'suspend' ? t.customer.suspendDialog : t.customer.restoreDialog;
  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tt.title}
      description={tt.description}
      destructive={mode === 'suspend'}
      preview={[
        [t.common.customer, customerName],
        [
          t.customer.suspendDialog.previewStatus,
          mode === 'suspend'
            ? `${t.accountStatus.active} → ${t.accountStatus.suspended}`
            : `${t.accountStatus.suspended} → ${t.accountStatus.active}`,
        ],
      ]}
      onConfirm={async ({ reason }) => {
        const res = await api.post<{ account: AccountView }>(`/admin/rewards/customers/${customerId}/${mode}`, { reason });
        toast.success(tt.done);
        onDone(res.account);
      }}
    />
  );
}

export function RecalcDialog({
  customerId,
  open,
  onOpenChange,
  onDone,
}: {
  customerId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const t = useMessages(rewardsMessages);
  const tt = t.customer.recalcDialog;
  const fieldLabel: Record<string, string> = {
    availablePoints: t.customer.available,
    pendingPoints: t.customer.pending,
    reservedPoints: t.customer.reserved,
    lifetimeEarnedPoints: t.customer.lifetimeEarned,
    lifetimeRedeemedPoints: t.customer.lifetimeRedeemed,
    lifetimeExpiredPoints: t.customer.lifetimeExpired,
    lifetimeReversedPoints: t.customer.lifetimeReversed,
  };
  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tt.title}
      description={tt.description}
      withReason={false}
      confirmStep={false}
      confirmLabel={tt.confirm}
      onConfirm={async () => {
        const res = await api.post<{ diff: Record<string, unknown> }>(`/admin/rewards/customers/${customerId}/recalculate`, {});
        const keys = Object.keys(res.diff ?? {});
        if (keys.length) toast.success(tt.fixed(keys.map((k) => fieldLabel[k] ?? k).join(', ')));
        else toast.success(tt.noDiff);
        onDone();
      }}
    />
  );
}
