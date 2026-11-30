'use client';

import Link from 'next/link';
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react';

import { useMessages } from '@/lib/i18n/client';
import type { PayoutMethod, WorkerOverview, WorkerProfile } from '@/lib/types';

import messages from '../_messages';
import { setupSteps } from './setup-steps';
import { isProfileComplete, useWorkerOverview } from './worker-context';

export function SetupChecklist({ overview }: { overview: WorkerOverview }) {
  const t = useMessages(messages).home;
  const { checklist } = overview;
  const items = setupSteps(checklist).map((s) => ({ ...s, label: t.checklist[s.key] }));
  return (
    <ol className="space-y-2">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-3 text-base">
          {item.done ? (
            <CheckCircle2 className="h-6 w-6 shrink-0 text-pine" aria-hidden="true" />
          ) : (
            <Circle className="h-6 w-6 shrink-0 text-sage" aria-hidden="true" />
          )}
          {/* Open documents step: lead straight to the upload page */}
          {!item.done && item.key === 'documents' ? (
            <Link
              href={item.href}
              className="flex min-h-[44px] flex-1 items-center gap-1 font-medium text-pine-dark underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {item.label}
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          ) : (
            <span className={item.done ? 'text-charcoal' : 'font-medium text-charcoal'}>{item.label}</span>
          )}
          <span className="sr-only">{item.done ? t.itemDone : t.itemOpen}</span>
        </li>
      ))}
    </ol>
  );
}

/** Keep the shared overview in sync after saving profile or bank details */
export function useOverviewUpdaters() {
  const { setData } = useWorkerOverview();
  return {
    profileSaved: (workerProfile: WorkerProfile) =>
      setData((prev) =>
        prev
          ? {
              ...prev,
              worker: { ...prev.worker, workerProfile },
              checklist: { ...prev.checklist, profileComplete: isProfileComplete(workerProfile) },
            }
          : prev
      ),
    payoutMethodSaved: (payoutMethod: PayoutMethod) =>
      setData((prev) => (prev ? { ...prev, worker: { ...prev.worker, payoutMethod } } : prev)),
    bankSaved: (bank: { accountHolder: string; iban: string }) =>
      setData((prev) =>
        prev
          ? {
              ...prev,
              worker: { ...prev.worker, bankDetails: { ...prev.worker.bankDetails, ...bank } },
              checklist: { ...prev.checklist, bankDetailsComplete: true },
            }
          : prev
      ),
  };
}
