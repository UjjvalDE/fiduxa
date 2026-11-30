import type { Metadata } from 'next';
import { Suspense } from 'react';

import { getMessages } from '@/lib/i18n/server';
import messages from '../../../_components/tip-messages';
import { TipReturn } from '../../../_components/tip-return';

export function generateMetadata(): Metadata {
  return { title: getMessages(messages).meta, robots: { index: false } };
}

// PayPal sends the customer back here after approving a tip: …/trinkgeld?token=<orderId>&PayerID=…
export default function TipReturnPage({ params }: { params: { id: string } }) {
  return (
    <Suspense>
      <TipReturn bookingId={params.id} />
    </Suspense>
  );
}
