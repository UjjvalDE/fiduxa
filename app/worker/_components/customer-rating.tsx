'use client';

// "Kundschaft bewerten": the assigned cleaner rates the customer once after a
// completed job (#kundschaft-bewerten – the end-of-shift e-mail links here).
// INTERNAL – the customer never sees it.
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Label } from '@/componets/ui/lable';
import { Textarea } from '@/componets/ui/tesxtarea';
import { StarDisplay, StarInput } from '@/componets/site/star-rating';
import { ApiError, api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import messages from '../_customer-rating-messages';
import { useWorkerErrorText } from './job-flow';

export const CUSTOMER_RATING_ANCHOR = 'kundschaft-bewerten';
const MAX_COMMENT = 1000;

export type WorkerCustomerRating = { rating: number; comment?: string; createdAt?: string };

export function CustomerRatingCard({
  jobId,
  rating,
  onSaved,
}: {
  jobId: string;
  rating: WorkerCustomerRating | null;
  onSaved: (rating: WorkerCustomerRating) => void;
}) {
  const t = useMessages(messages);
  const f = useFormat();
  const errorText = useWorkerErrorText();
  const sectionRef = useRef<HTMLElement>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  // The page loads client-side: jump to the card when opened from the e-mail link
  useEffect(() => {
    if (window.location.hash === `#${CUSTOMER_RATING_ANCHOR}`) {
      sectionRef.current?.scrollIntoView({ block: 'start' });
    }
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    if (stars < 1) {
      setError(t.ratingRequired);
      return;
    }
    setError(null);
    setSending(true);
    try {
      const res = await api.post<{ customerRating: WorkerCustomerRating }>(`/worker/jobs/${jobId}/customer-rating`, {
        rating: stars,
        comment: comment.trim(),
      });
      setJustSaved(true);
      toast.success(t.saved);
      onSaved(res.customerRating);
    } catch (err) {
      const already = err instanceof ApiError && err.body?.code === 'ALREADY_RATED';
      setError(already ? t.alreadyRated : errorText(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      id={CUSTOMER_RATING_ANCHOR}
      aria-labelledby="customer-rating-title"
      className="scroll-mt-24 rounded-2xl border border-border bg-white p-5 shadow-sm"
    >
      <h2 id="customer-rating-title" className="mb-1 flex items-center gap-2 text-base font-semibold text-pine-dark">
        <Star className="h-5 w-5 fill-amber-400 text-amber-400" aria-hidden="true" />
        {t.title}
      </h2>
      {rating ? (
        <div className="mt-3">
          {justSaved && (
            <p role="status" className="mb-3 flex items-center gap-2 rounded-xl border border-sage bg-mint p-3 text-sm text-pine-dark">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              {t.saved}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <StarDisplay value={rating.rating} size={22} />
            <span className="text-sm font-bold text-pine-dark">{rating.rating}/5</span>
            {rating.createdAt && <span className="text-xs text-muted-grey">{t.savedAt(f.dateTime(rating.createdAt))}</span>}
          </div>
          {rating.comment && (
            <p className="mb-0 mt-3 whitespace-pre-line rounded-xl border border-border p-3 text-sm text-charcoal">{rating.comment}</p>
          )}
          <p className="mb-0 mt-2 text-xs text-muted-grey">{t.internal}</p>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-2 space-y-4">
          <p className="text-sm text-muted-grey">{t.intro}</p>
          <StarInput value={stars} onChange={setStars} label={t.stars} name={`customer-rating-${jobId}`} />
          <div>
            <Label htmlFor={`customer-rating-comment-${jobId}`}>{t.comment}</Label>
            <Textarea
              id={`customer-rating-comment-${jobId}`}
              value={comment}
              maxLength={MAX_COMMENT}
              rows={3}
              onChange={(e) => setComment(e.target.value)}
              aria-describedby={`customer-rating-hint-${jobId}`}
              className="mt-1"
            />
            <p id={`customer-rating-hint-${jobId}`} className="mt-1 text-xs text-muted-grey">
              {t.commentHint(MAX_COMMENT)}
            </p>
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}
          <Button type="submit" disabled={sending} className="h-12 w-full text-base sm:w-auto">
            {sending ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />
                {t.sending}
              </>
            ) : (
              t.submit
            )}
          </Button>
        </form>
      )}
    </section>
  );
}
