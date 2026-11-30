import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoaderCircle } from 'lucide-react';

import { getMessages } from '@/lib/i18n/server';
import messages from './_messages';
import { BookingWizard } from './_components/booking-wizard';

export function generateMetadata(): Metadata {
  const t = getMessages(messages);
  return { title: t.meta.title, description: t.meta.description };
}

export default function BookingPage() {
  const t = getMessages(messages);
  return (
    <Suspense
      fallback={
        // Shown until the interactive wizard is ready (and to crawlers / link previews):
        // the real page heading and the three steps instead of a bare spinner
        <section className="shell py-10 sm:py-14">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            {t.eyebrow}
          </p>
          <h1>{t.heading}</h1>
          <ol className="mt-6 flex flex-wrap gap-x-8 gap-y-2 p-0 text-sm font-semibold text-pine-dark" style={{ listStyle: 'none' }}>
            {[t.steps.postcode, t.steps.details, t.steps.checkout].map((label, i) => (
              <li key={label} className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-full border border-border bg-white text-xs">{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
          <p className="mt-8 flex items-center text-sm text-muted-grey" role="status">
            <LoaderCircle className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> {t.preparing}
          </p>
        </section>
      }
    >
      <BookingWizard />
    </Suspense>
  );
}
