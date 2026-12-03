'use client';

// /ref/[code] – a friend's invitation link. Records the visit (POST
// /rewards/ref/visit), remembers code + visit for the sign-up and shows a
// friendly landing. The inviter's name is never shown.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, CircleCheck, Gift, LoaderCircle, UserPlus } from 'lucide-react';

import { api } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';
import type { ReferralVisitResponse } from '@/lib/types';
import rewardsMessages from '../../_shared/rewards-messages';
import { DEFAULT_ATTRIBUTION_DAYS, normalizeReferralCode, readReferral, saveReferral } from '../../_shared/referral-storage';
import { ErrorBox } from '../../buchung/_components/form-field';

type State =
  | { kind: 'loading' }
  | { kind: 'valid'; friendPoints: number; days: number }
  | { kind: 'invalid' }
  | { kind: 'error' };

// One visit per code and page load (React strict mode runs effects twice in dev)
const requests = new Map<string, Promise<ReferralVisitResponse>>();

export function ReferralLanding({ code: rawCode }: { code: string }) {
  const tr = useMessages(rewardsMessages);
  const t = tr.landing;
  const code = normalizeReferralCode(decodeURIComponent(rawCode));
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const check = useCallback(async () => {
    if (!code) {
      setState({ kind: 'invalid' });
      return;
    }
    setState({ kind: 'loading' });
    const key = `${code}:${attempt}`;
    let request = requests.get(key);
    if (!request) {
      request = api.post<ReferralVisitResponse>('/rewards/ref/visit', { code });
      requests.set(key, request);
    }
    try {
      const res = await request;
      if (!res.valid) {
        setState({ kind: 'invalid' });
        return;
      }
      const days = res.attributionDays ?? DEFAULT_ATTRIBUTION_DAYS;
      // Keep an earlier visit of the same code (first touch counts)
      const existing = readReferral(days);
      if (!existing || existing.code !== (res.code ?? code)) saveReferral(res.code ?? code, res.visitId ?? null, days);
      setState({ kind: 'valid', friendPoints: res.friendPoints ?? 0, days });
    } catch {
      requests.delete(key);
      setState({ kind: 'error' });
    }
  }, [code, attempt]);

  useEffect(() => {
    check();
  }, [check]);

  return (
    <section className="bg-cream py-10 sm:py-16">
      <div className="shell">
        <div className="mx-auto w-full max-w-[560px]">
          <div className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" /> {t.eyebrow}
          </div>

          {state.kind === 'loading' && (
            <p className="mt-6 flex items-center gap-2 text-sm text-muted-grey" role="status">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.checking}
            </p>
          )}

          {state.kind === 'error' && (
            <div className="mt-6">
              <ErrorBox message={t.error} onRetry={() => setAttempt((a) => a + 1)} retryLabel={t.retry} />
            </div>
          )}

          {state.kind === 'invalid' && (
            <>
              <h1 className="!mb-3 !mt-4 !text-[30px] !leading-tight sm:!text-[38px]">{t.invalidTitle}</h1>
              <p className="mb-6 text-[15px] leading-relaxed text-muted-grey">{t.invalidText}</p>
              <div className="flex flex-wrap gap-3">
                <Link href="/" className="button">
                  {t.home}
                </Link>
                <Link href="/buchung" className="button button-quiet">
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" /> {t.book}
                </Link>
              </div>
            </>
          )}

          {state.kind === 'valid' && (
            <>
              <h1 className="!mb-3 !mt-4 !text-[34px] !leading-tight sm:!text-[44px]">{t.title}</h1>
              {state.friendPoints > 0 && (
                <p className="m-0 flex items-start gap-3 rounded-[16px] bg-pine p-4 text-lg font-bold leading-snug text-white sm:p-5 sm:text-xl">
                  <Gift className="mt-0.5 h-6 w-6 shrink-0 text-lime" aria-hidden="true" />
                  {t.bonus(tr.points(state.friendPoints))}
                </p>
              )}
              <p className="mb-0 mt-5 text-[15px] leading-relaxed text-charcoal">{t.text}</p>
              <ol className="m-0 mt-5 grid list-none gap-2 p-0">
                {t.steps.map((step, i) => (
                  <li key={step} className="flex items-start gap-3 rounded-[12px] border border-border bg-white p-3 text-sm text-charcoal">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-mint text-xs font-bold text-pine-dark" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="min-w-0 pt-1">{step}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-6 grid gap-3 min-[420px]:grid-cols-2">
                <Link href="/registrieren" className="button w-full justify-center">
                  <UserPlus className="h-4 w-4" aria-hidden="true" /> {t.register}
                </Link>
                <Link href="/buchung" className="button button-quiet w-full justify-center bg-white">
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" /> {t.book}
                </Link>
              </div>
              <p className="mb-0 mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-grey">
                <CircleCheck className="mt-px h-3.5 w-3.5 shrink-0 text-pine" aria-hidden="true" /> {t.saved(state.days)}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
