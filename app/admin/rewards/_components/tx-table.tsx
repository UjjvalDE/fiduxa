'use client';

// Ledger entries as a table (md+) or cards (phones), with the admin actions
// release (pending → available), reverse and correct (= reverse + new credit).
import { useId, useState } from 'react';
import Link from 'next/link';
import { Hourglass, RotateCcw, Undo2, Wrench } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { ApiError, api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import rewardsMessages from '../_messages';
import { REVERSIBLE_TYPES, type RewardTx } from '../_types';
import { ActionDialog } from './action-dialog';
import { PersonLabel, PointsCell, TxStatusPill, useDay, usePoints } from './rewards-ui';

const parseIntStrict = (raw: string) => (/^\s*\d+\s*$/.test(raw) ? Number(raw.trim()) : NaN);
const ALREADY = 'This correction was already processed.';

function canRelease(tx: RewardTx) {
  return tx.status === 'pending' && tx.points > 0;
}
function canReverse(tx: RewardTx) {
  return REVERSIBLE_TYPES.includes(tx.type) && tx.points > 0 && (tx.status === 'available' || tx.status === 'pending');
}

function TxDetails({ tx }: { tx: RewardTx }) {
  const t = useMessages(rewardsMessages);
  const pts = usePoints();
  return (
    <div className="space-y-0.5 text-xs text-muted-grey">
      {tx.description && <p className="text-charcoal">{t.txDescription[tx.description] ?? tx.description}</p>}
      {tx.reason && (
        <p className="break-words">
          <span className="font-medium">{t.tx.reasonPrefix}</span> {tx.reason}
        </p>
      )}
      {tx.remainingPoints != null && tx.remainingPoints !== tx.points && tx.remainingPoints > 0 && <p>{t.tx.remaining(pts(tx.remainingPoints))}</p>}
      {tx.shortfallPoints > 0 && <p className="text-amber-800">{t.tx.shortfall(pts(tx.shortfallPoints))}</p>}
      {tx.reversalOf && <p>{t.tx.reversalOf}</p>}
      {tx.referral && (
        <p>
          <Link href={`/admin/rewards/empfehlungen/${tx.referral}`} className="text-pine hover:underline">
            {t.common.viewReferral}
          </Link>
        </p>
      )}
    </div>
  );
}

function BookingRef({ tx }: { tx: RewardTx }) {
  if (!tx.booking && !tx.bookingRef) return <span className="text-muted-grey">–</span>;
  return tx.booking ? (
    <Link href={`/admin/buchungen/${tx.booking}`} className="whitespace-nowrap font-mono text-xs text-pine hover:underline">
      {tx.bookingRef || tx.booking.slice(-6)}
    </Link>
  ) : (
    <span className="whitespace-nowrap font-mono text-xs">{tx.bookingRef}</span>
  );
}

export function TxActions({ tx, onChanged }: { tx: RewardTx; onChanged: () => void }) {
  const t = useMessages(rewardsMessages);
  const pts = usePoints();
  const f = useFormat();
  const [dialog, setDialog] = useState<null | 'release' | 'reverse' | 'correct'>(null);
  const [mode, setMode] = useState<'whole' | 'partial'>('whole');
  const [amount, setAmount] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [reversedDone, setReversedDone] = useState(false);
  const ids = { amount: useId(), mode: useId(), newAmount: useId() };

  const remaining = tx.remainingPoints ?? tx.points;
  const reverseN = mode === 'whole' ? tx.points : parseIntStrict(amount);
  const shortfall = Number.isFinite(reverseN) ? Math.max(0, reverseN - remaining) : 0;
  const newN = parseIntStrict(newAmount);
  const customerName = tx.customer?.name ?? t.common.unknownCustomer;

  const open = (d: 'release' | 'reverse' | 'correct') => {
    setMode('whole');
    setAmount('');
    setNewAmount('');
    setReversedDone(false);
    setDialog(d);
  };

  const releasable = canRelease(tx);
  const reversible = canReverse(tx);
  if (!releasable && !reversible) return <span className="text-xs text-muted-grey">–</span>;

  const shortfallNote =
    shortfall > 0 ? (
      <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{t.tx.reverseDialog.shortfallWarning(pts(shortfall))}</p>
    ) : null;

  const doReverse = async (reason: string, requestId: string, points?: number) => {
    try {
      await api.post(`/admin/rewards/transactions/${tx.id}/reverse`, { reason, requestId, ...(points ? { points } : {}) }, { idempotent: true });
    } catch (err) {
      // Same dialog session sent twice (e.g. retry after a timeout) – already booked
      if (!(err instanceof ApiError && err.status === 409 && err.message === ALREADY)) throw err;
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {releasable &&
        (tx.holdReason === 'suspended' ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-grey">
            <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />
            {t.tx.suspendedHold}
          </span>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => open('release')}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t.tx.release}
          </Button>
        ))}
      {reversible && (
        <>
          <Button type="button" size="sm" variant="outline" onClick={() => open('reverse')}>
            <Undo2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t.tx.reverse}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => open('correct')}>
            <Wrench className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t.tx.correct}
          </Button>
        </>
      )}

      {/* Release pending → available */}
      <ActionDialog
        open={dialog === 'release'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.tx.releaseDialog.title}
        description={tx.holdReason === 'cash' ? t.tx.releaseDialog.descriptionCash : t.tx.releaseDialog.description}
        preview={[
          [t.common.customer, customerName],
          [t.tx.colType, t.txType[tx.type] ?? tx.type],
          [t.tx.releaseDialog.previewPoints, pts(remaining)],
          [t.tx.releaseDialog.previewStatus, `${t.txStatus.pending} → ${t.txStatus.available}`],
          ...(tx.bookingRef ? ([[t.common.booking, tx.bookingRef]] as [string, string][]) : []),
        ]}
        onConfirm={async ({ reason }) => {
          await api.post(`/admin/rewards/transactions/${tx.id}/release`, { reason });
          toast.success(t.tx.releaseDialog.done);
          onChanged();
        }}
      />

      {/* Reverse (whole or part) */}
      <ActionDialog
        open={dialog === 'reverse'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.tx.reverseDialog.title}
        description={t.tx.reverseDialog.description}
        destructive
        validate={() => (mode === 'partial' && (!Number.isInteger(reverseN) || reverseN < 1 || reverseN > tx.points) ? t.tx.reverseDialog.invalidAmount(f.number(tx.points)) : null)}
        preview={[
          [t.common.customer, customerName],
          [t.tx.reverseDialog.previewOriginal, `${t.txType[tx.type] ?? tx.type} · ${pts(tx.points, true)}`],
          [t.tx.reverseDialog.previewOpen, pts(remaining)],
          [t.tx.reverseDialog.previewReverse, pts(-(Number.isFinite(reverseN) ? Math.min(reverseN, remaining) : 0), true)],
        ]}
        previewNote={shortfallNote}
        onConfirm={async ({ reason, requestId }) => {
          await doReverse(reason, requestId, mode === 'partial' ? reverseN : undefined);
          toast.success(t.tx.reverseDialog.done);
          onChanged();
        }}
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t.tx.reverseDialog.amount}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['whole', 'partial'] as const).map((m) => (
              <label
                key={m}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
                  mode === m ? 'border-pine bg-mint text-pine-dark' : 'border-border text-charcoal hover:bg-cream'
                )}
              >
                <input type="radio" name={ids.mode} checked={mode === m} onChange={() => setMode(m)} className="accent-[#174D3A]" />
                {m === 'whole' ? `${t.tx.reverseDialog.whole} (${pts(tx.points)})` : t.tx.reverseDialog.partial}
              </label>
            ))}
          </div>
          {mode === 'partial' && (
            <div className="space-y-1.5">
              <Label htmlFor={ids.amount} className="sr-only">
                {t.tx.reverseDialog.amount}
              </Label>
              <Input id={ids.amount} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`1 – ${tx.points}`} />
            </div>
          )}
        </fieldset>
      </ActionDialog>

      {/* Correct = reverse whole + new admin credit */}
      <ActionDialog
        open={dialog === 'correct'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.tx.correctDialog.title}
        description={t.tx.correctDialog.description}
        validate={() => (!Number.isInteger(newN) || newN < 0 || newN > 1_000_000 ? t.tx.correctDialog.invalidAmount : null)}
        preview={[
          [t.common.customer, customerName],
          [t.tx.reverseDialog.previewOriginal, `${t.txType[tx.type] ?? tx.type} · ${pts(tx.points, true)}`],
          [t.tx.reverseDialog.previewReverse, pts(-Math.min(tx.points, remaining), true)],
          [t.tx.correctDialog.previewNew, pts(Number.isFinite(newN) ? newN : 0, true)],
          [t.tx.correctDialog.previewNet, pts((Number.isFinite(newN) ? newN : 0) - Math.min(tx.points, remaining), true)],
        ]}
        previewNote={tx.points > remaining ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{t.tx.reverseDialog.shortfallWarning(pts(tx.points - remaining))}</p> : null}
        onConfirm={async ({ reason, requestId }) => {
          if (!reversedDone) {
            await doReverse(reason, requestId);
            setReversedDone(true);
          }
          if (newN > 0) {
            try {
              await api.post(`/admin/rewards/customers/${tx.customer.id}/adjust`, { points: newN, reason, requestId: `${requestId}-c` }, { idempotent: true });
            } catch (err) {
              onChanged();
              throw Object.assign(new Error(t.tx.correctDialog.partial), { localized: true, cause: err });
            }
          }
          toast.success(t.tx.correctDialog.done);
          onChanged();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor={ids.newAmount}>{t.tx.correctDialog.newAmount}</Label>
          <Input id={ids.newAmount} inputMode="numeric" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} aria-describedby={`${ids.newAmount}-hint`} />
          <p id={`${ids.newAmount}-hint`} className="text-xs text-muted-grey">
            {t.tx.correctDialog.newAmountHint}
          </p>
        </div>
      </ActionDialog>
    </div>
  );
}

export function TransactionList({
  items,
  showCustomer = true,
  onChanged,
}: {
  items: RewardTx[];
  showCustomer?: boolean;
  onChanged: () => void;
}) {
  const t = useMessages(rewardsMessages);
  const f = useFormat();
  const day = useDay();
  if (items.length === 0) return <p className="text-sm text-muted-grey">{t.tx.empty}</p>;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-white md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">{t.tx.caption}</caption>
          <thead>
            <tr className="border-b border-border bg-cream/60 text-left text-xs font-medium text-muted-grey">
              <th scope="col" className="px-3 py-2.5">{t.tx.colDate}</th>
              {showCustomer && <th scope="col" className="px-3 py-2.5">{t.tx.colCustomer}</th>}
              <th scope="col" className="px-3 py-2.5">{t.tx.colType}</th>
              <th scope="col" className="px-3 py-2.5 text-right">{t.tx.colPoints}</th>
              <th scope="col" className="px-3 py-2.5">{t.tx.colStatus}</th>
              <th scope="col" className="px-3 py-2.5">{t.tx.colBooking}</th>
              <th scope="col" className="px-3 py-2.5">{t.tx.colExpires}</th>
              <th scope="col" className="px-3 py-2.5">{t.tx.colDetails}</th>
              <th scope="col" className="px-3 py-2.5">{t.tx.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border align-top">
            {items.map((tx) => (
              <tr key={tx.id}>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-grey">{f.dateTime(tx.createdAt)}</td>
                {showCustomer && (
                  <td className="max-w-[200px] px-3 py-2.5">
                    <PersonLabel person={tx.customer} href={`/admin/rewards/kunden/${tx.customer.id}`} />
                  </td>
                )}
                <td className="px-3 py-2.5 text-charcoal">{t.txType[tx.type] ?? tx.type}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <PointsCell value={tx.points} signed />
                </td>
                <td className="px-3 py-2.5">
                  <TxStatusPill status={tx.status} holdReason={tx.holdReason} />
                </td>
                <td className="px-3 py-2.5">
                  <BookingRef tx={tx} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-grey">{tx.expiresAt ? day(tx.expiresAt) : '–'}</td>
                <td className="max-w-[240px] px-3 py-2.5">
                  <TxDetails tx={tx} />
                </td>
                <td className="px-3 py-2.5">
                  <TxActions tx={tx} onChanged={onChanged} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 md:hidden">
        {items.map((tx) => (
          <li key={tx.id} className="rounded-xl border border-border bg-white p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-charcoal">{t.txType[tx.type] ?? tx.type}</p>
                <p className="text-xs text-muted-grey">{f.dateTime(tx.createdAt)}</p>
              </div>
              <PointsCell value={tx.points} signed />
            </div>
            {showCustomer && (
              <div className="mt-2">
                <PersonLabel person={tx.customer} href={`/admin/rewards/kunden/${tx.customer.id}`} />
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <TxStatusPill status={tx.status} holdReason={tx.holdReason} />
              <BookingRef tx={tx} />
              {tx.expiresAt && (
                <span className="text-xs text-muted-grey">
                  {t.tx.colExpires}: {day(tx.expiresAt)}
                </span>
              )}
            </div>
            <div className="mt-2">
              <TxDetails tx={tx} />
            </div>
            {(canRelease(tx) || canReverse(tx)) && (
              <div className="mt-3">
                <TxActions tx={tx} onChanged={onChanged} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
