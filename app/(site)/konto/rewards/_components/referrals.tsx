'use client';

// Rewards page D: refer a friend (code, link, copy/share – never sent
// automatically) + "a friend invited me" code form; E: referral tracking.
import { useEffect, useState } from 'react';
import { Check, CircleCheck, CircleDashed, Copy, Gift, LoaderCircle, Mail, MessageCircle, Share2, UserPlus, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { useApi, useErrorText } from '@/app/admin/_components/use-api';
import { Input } from '@/componets/ui/input';
import { api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import type { MyReferrals, RewardsProgram } from '@/lib/types';
import { cn } from '@/lib/utils';
import { formatBerlinDate } from '../../../_shared/promotions';
import rewardsMessages from '../../../_shared/rewards-messages';
import { normalizeReferralCode } from '../../../_shared/referral-storage';
import { ErrorBox, FieldError, inputClass } from '../../../buchung/_components/form-field';
import messages from '../_messages';
import { cardClass, headingClass } from './overview';

const actionButton =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border border-pine bg-white px-3.5 text-sm font-bold text-pine transition-colors hover:bg-mint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / insecure context
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function CopyField({ id, label, value, copyLabel, mono }: { id: string; label: string; value: string; copyLabel: string; mono?: boolean }) {
  const t = useMessages(messages).refer;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const onCopy = async () => {
    if (await copyText(value)) setCopied(true);
    else toast.error(t.copyFailed);
  };

  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className="text-xs font-bold text-muted-grey">
        {label}
      </label>
      <div className="flex min-w-0 gap-2">
        <input
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(
            'h-11 min-w-0 flex-1 rounded-[10px] border border-border bg-cream px-3 text-pine-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-pine',
            mono ? 'font-mono text-base font-bold tracking-[0.15em]' : 'text-sm'
          )}
        />
        <button type="button" onClick={onCopy} className={cn(actionButton, 'shrink-0')} aria-label={`${copyLabel}: ${value}`}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          <span className="hidden sm:inline">{copied ? t.copied : copyLabel}</span>
        </button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t.copied : ''}
      </span>
    </div>
  );
}

/* ---------- D: refer a friend ---------- */
export function ReferFriend({ program, referral }: { program: RewardsProgram; referral: { code: string; link: string } | null }) {
  const tm = useMessages(messages);
  const t = tm.refer;
  const pts = useMessages(rewardsMessages).points;
  const [canShare, setCanShare] = useState(false);
  const [messageCopied, setMessageCopied] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function'), []);

  if (!referral) {
    return (
      <section aria-labelledby="rewards-refer" className={cardClass}>
        <h2 id="rewards-refer" className={headingClass}>
          <Gift className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
        </h2>
        <p className="mb-0 mt-2 text-sm text-muted-grey">{t.disabled}</p>
        <EnterReferralCode />
      </section>
    );
  }

  const message = t.message(referral.link, program.friendPoints, program.referrerPoints);
  const share = async () => {
    try {
      await navigator.share({ title: t.emailSubject, text: message });
    } catch {
      /* cancelled by the user – nothing to do */
    }
  };
  const copyMessage = async () => {
    if (await copyText(message)) {
      setMessageCopied(true);
      window.setTimeout(() => setMessageCopied(false), 2500);
    } else toast.error(t.copyFailed);
  };

  return (
    <section aria-labelledby="rewards-refer" className={cardClass}>
      <h2 id="rewards-refer" className={headingClass}>
        <Gift className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <p className="mb-0 mt-2 text-sm leading-relaxed text-charcoal">{t.text(pts(program.referrerPoints), pts(program.friendPoints))}</p>

      <div className="mt-4 grid gap-3">
        <CopyField id="referral-code" label={t.code} value={referral.code} copyLabel={t.copyCode} mono />
        <CopyField id="referral-link" label={t.link} value={referral.link} copyLabel={t.copyLink} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        {canShare && (
          <button type="button" onClick={share} className={cn(actionButton, 'border-pine bg-pine text-white hover:bg-pine-dark')}>
            <Share2 className="h-4 w-4" aria-hidden="true" /> {t.share}
          </button>
        )}
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={actionButton}>
          <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t.whatsapp}
          <span className="sr-only"> {tm.newWindow}</span>
        </a>
        <a href={`mailto:?subject=${encodeURIComponent(t.emailSubject)}&body=${encodeURIComponent(message)}`} className={actionButton}>
          <Mail className="h-4 w-4" aria-hidden="true" /> {t.email}
        </a>
        <button type="button" onClick={copyMessage} className={actionButton}>
          {messageCopied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {messageCopied ? t.copied : t.copyMessage}
        </button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {messageCopied ? t.copied : ''}
      </span>

      <figure className="m-0 mt-4">
        <figcaption className="text-xs font-bold text-muted-grey">{t.messageLabel}</figcaption>
        <blockquote className="m-0 mt-1.5 break-words rounded-[12px] border border-border bg-cream p-3 text-sm leading-relaxed text-charcoal">{message}</blockquote>
      </figure>
      <p className="mb-0 mt-3 text-xs leading-relaxed text-muted-grey">{t.privacy}</p>

      <EnterReferralCode />
    </section>
  );
}

/* ---------- "A friend invited me" (only before the first booking; the server enforces the rules) ---------- */
function EnterReferralCode() {
  const t = useMessages(messages).enterCode;
  const errorText = useErrorText();
  const bookings = useApi<{ bookings: { status: string }[] }>('/bookings/my-bookings');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const hasBooking = bookings.data?.bookings.some((b) => ['confirmed', 'in_progress', 'completed'].includes(b.status)) ?? true;
  if (!done && (bookings.loading || hasBooking)) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = normalizeReferralCode(code);
    if (!value) {
      setError(t.empty);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post('/rewards/me/referral-code', { code: value });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 border-t border-border pt-5">
      <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-pine-dark">
        <UserPlus className="h-4 w-4 text-pine" aria-hidden="true" /> {t.title}
      </h3>
      {done ? (
        <p className="mb-0 mt-2 flex items-start gap-2 rounded-[12px] bg-mint p-3 text-sm font-semibold text-pine-dark" role="status">
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" /> {t.success}
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="mt-2 grid gap-2">
          <p className="m-0 text-xs leading-relaxed text-muted-grey">{t.text}</p>
          <label htmlFor="enter-referral-code" className="sr-only">
            {t.label}
          </label>
          <div className="flex gap-2">
            <Input
              id="enter-referral-code"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setError(null);
              }}
              placeholder={t.label}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={20}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'enter-referral-code-error' : undefined}
              className={cn(inputClass, 'min-w-0 flex-1 uppercase placeholder:normal-case')}
            />
            <button type="submit" disabled={busy} className={cn(actionButton, 'shrink-0 disabled:opacity-60')}>
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {busy ? t.busy : t.submit}
            </button>
          </div>
          {error && <FieldError id="enter-referral-code-error">{error}</FieldError>}
        </form>
      )}
    </div>
  );
}

/* ---------- E: referral tracking ---------- */
export function ReferralTracking() {
  const t = useMessages(messages).referrals;
  const pts = useMessages(rewardsMessages).points;
  const f = useFormat();
  const { locale } = useLocale();
  const data = useApi<MyReferrals>('/rewards/me/referrals');
  const steps = t.steps;

  return (
    <section aria-labelledby="rewards-referrals" className={cardClass}>
      <h2 id="rewards-referrals" className={headingClass}>
        <Users className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      {data.error ? (
        <div className="mt-3">
          <ErrorBox message={data.error} onRetry={data.reload} />
        </div>
      ) : !data.data ? (
        <p className="mb-0 mt-3 flex items-center gap-2 text-sm text-muted-grey" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.loading}
        </p>
      ) : (
        <>
          <dl className="m-0 mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ['invited', data.data.totals.registered],
                ['successful', data.data.totals.successful],
                ['pending', data.data.totals.pending],
                ['points', data.data.totals.points],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="min-w-0 rounded-[12px] bg-cream p-3">
                <dt className="text-xs font-semibold leading-snug text-muted-grey">{t.totals[key]}</dt>
                <dd className="m-0 mt-1 text-lg font-bold tabular-nums text-pine-dark">{f.number(value)}</dd>
              </div>
            ))}
          </dl>
          {data.data.referrals.length === 0 ? (
            <p className="mb-0 mt-4 text-sm text-muted-grey">{t.empty}</p>
          ) : (
            <ul className="m-0 mt-4 grid list-none gap-3 p-0">
              {data.data.referrals.map((r) => {
                const rejected = r.step < 0;
                const current = Math.max(0, Math.min(r.step, steps.length - 1));
                return (
                  <li key={r.id} className="rounded-[12px] border border-border p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="m-0 text-sm font-bold text-pine-dark">{r.friend}</p>
                      {r.registeredAt && <p className="m-0 text-xs text-muted-grey">{t.registeredAt(formatBerlinDate(r.registeredAt, locale))}</p>}
                    </div>
                    {rejected ? (
                      <p className="mb-0 mt-2 flex items-start gap-2 text-sm text-charcoal">
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-grey" aria-hidden="true" />
                        <span>
                          <strong>{t.notEligible}</strong> – {t.reasons[r.notEligibleReason ?? ''] ?? t.reasons.default}
                        </span>
                      </p>
                    ) : (
                      <>
                        <p className="mb-0 mt-1 text-xs font-semibold text-pine-dark">{t.stepOf(current + 1, steps.length, steps[current])}</p>
                        <ol className="m-0 mt-2 grid list-none grid-cols-5 gap-1 p-0" aria-label={t.stepOf(current + 1, steps.length, steps[current])}>
                          {steps.map((label, i) => {
                            const reached = i <= current;
                            return (
                              <li key={label} className="grid min-w-0 justify-items-center gap-1 text-center">
                                <span className={cn('h-1.5 w-full rounded-full', reached ? 'bg-pine' : 'bg-border')} aria-hidden="true" />
                                {reached ? (
                                  <CircleCheck className="h-4 w-4 text-pine" aria-hidden="true" />
                                ) : (
                                  <CircleDashed className="h-4 w-4 text-muted-grey" aria-hidden="true" />
                                )}
                                <span className={cn('text-[10px] leading-tight [hyphens:auto]', reached ? 'font-semibold text-pine-dark' : 'text-muted-grey')} lang={locale}>
                                  {label}
                                  <span className="sr-only"> – {reached ? t.done : t.open}</span>
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                        {r.pointsEarned > 0 && <p className="mb-0 mt-2 text-sm font-bold text-pine">{t.earned(pts(r.pointsEarned))}</p>}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
