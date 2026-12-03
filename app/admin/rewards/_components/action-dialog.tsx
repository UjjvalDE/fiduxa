'use client';

// Dialog for every rewards admin action: required reason, optional extra
// fields, a preview and an explicit confirm step. A fresh `requestId` is
// created each time the dialog opens, so double clicks and retries of the same
// dialog session are booked only once by the API.
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Loader2, ShieldCheck } from 'lucide-react';

import { Button } from '@/componets/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/componets/ui/dialog';
import { Label } from '@/componets/ui/lable';
import { Textarea } from '@/componets/ui/tesxtarea';
import { useMessages } from '@/lib/i18n/client';

import rewardsMessages from '../_messages';
import { newRequestId, useRewardsErrorText } from './rewards-ui';

export interface ActionContext {
  reason: string;
  requestId: string;
}

interface ActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  /** Extra fields shown on the first step */
  children?: React.ReactNode;
  /** Validate the extra fields; return an error text to block "continue" */
  validate?: () => string | null;
  /** Label/value rows shown on the confirm step */
  preview?: [string, React.ReactNode][];
  /** Extra content on the confirm step (warnings) */
  previewNote?: React.ReactNode;
  /** false = note-like single step (no balance change) */
  confirmStep?: boolean;
  withReason?: boolean;
  reasonLabel?: string;
  reasonMin?: number;
  reasonTooShort?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: (ctx: ActionContext) => Promise<void>;
}

export function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  validate,
  preview,
  previewNote,
  confirmStep = true,
  withReason = true,
  reasonLabel,
  reasonMin = 5,
  reasonTooShort,
  confirmLabel,
  destructive,
  onConfirm,
}: ActionDialogProps) {
  const t = useMessages(rewardsMessages);
  const errorText = useRewardsErrorText();
  const reasonId = useId();
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const requestId = useRef<string>('');
  const inFlight = useRef(false);

  useEffect(() => {
    if (open) {
      requestId.current = newRequestId();
      setStep('form');
      setReason('');
      setError(null);
      setPending(false);
      inFlight.current = false;
    }
  }, [open]);

  const checkForm = () => {
    if (withReason && reason.trim().length < reasonMin) return reasonTooShort ?? t.common.reasonTooShort;
    return validate?.() ?? null;
  };

  const run = async () => {
    if (inFlight.current) return;
    const err = checkForm();
    if (err) {
      setError(err);
      setStep('form');
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await onConfirm({ reason: reason.trim(), requestId: requestId.current });
      onOpenChange(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  const next = () => {
    const err = checkForm();
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setStep('confirm');
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="pr-6">{step === 'confirm' ? t.common.confirmHeading : title}</DialogTitle>
          {description && step === 'form' && (
            <DialogDescription asChild>
              <div>{description}</div>
            </DialogDescription>
          )}
          {step === 'confirm' && <DialogDescription>{title}</DialogDescription>}
        </DialogHeader>

        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 'form' && confirmStep) next();
            else void run();
          }}
        >
          {step === 'form' ? (
            <>
              {children}
              {withReason && (
                <div className="space-y-1.5">
                  <Label htmlFor={reasonId}>{reasonLabel ?? t.common.reasonLabel}</Label>
                  <Textarea
                    id={reasonId}
                    value={reason}
                    rows={3}
                    maxLength={1000}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={pending}
                    aria-describedby={`${reasonId}-hint`}
                  />
                  <p id={`${reasonId}-hint`} className="flex justify-between gap-2 text-xs text-muted-grey">
                    <span>{reasonMin >= 5 ? t.common.reasonHint : ''}</span>
                    <span className="tabular-nums">{reason.length}/1000</span>
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {preview && preview.length > 0 && (
                <dl className="divide-y divide-border rounded-xl border border-border bg-cream/40 text-sm">
                  {preview.map(([label, value]) => (
                    <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
                      <dt className="text-muted-grey">{label}</dt>
                      <dd className="text-right font-semibold text-charcoal">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {withReason && (
                <div className="rounded-xl border border-border px-3 py-2 text-sm">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-grey">{t.common.reason}</p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-charcoal">{reason.trim()}</p>
                </div>
              )}
              {previewNote}
              <p className="flex items-center gap-1.5 text-xs text-muted-grey">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-pine" aria-hidden="true" />
                {t.common.onceHint}
              </p>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            {step === 'confirm' ? (
              <Button type="button" variant="ghost" onClick={() => setStep('form')} disabled={pending}>
                <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                {t.common.edit}
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
                {t.common.cancel}
              </Button>
            )}
            <Button type="submit" variant={destructive && (step === 'confirm' || !confirmStep) ? 'destructive' : 'default'} disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {step === 'form' && confirmStep ? t.common.continue : confirmLabel ?? t.common.confirmNow}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
