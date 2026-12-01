import type { Metadata } from 'next';
import { Suspense } from 'react';

import { RequireRole } from '@/lib/auth';
import { getMessages } from '@/lib/i18n/server';
import messages from '../_messages';
import { MollieReturn } from '../_components/mollie-return';

export function generateMetadata(): Metadata {
  const t = getMessages(messages);
  return { title: t.meta.status, robots: { index: false } };
}

// Mollie sends the customer back here after every payment (booking, gift card,
// tip, price adjustment): /zahlung/mollie?payment=<our Payment id>
export default function MollieReturnPage() {
  return (
    <RequireRole roles={['consumer']}>
      <Suspense>
        <MollieReturn />
      </Suspense>
    </RequireRole>
  );
}
