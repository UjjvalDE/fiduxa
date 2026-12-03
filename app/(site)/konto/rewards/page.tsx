import type { Metadata } from 'next';

import { getMessages } from '@/lib/i18n/server';
import messages from './_messages';
import { RewardsView } from './_components/rewards-view';

export function generateMetadata(): Metadata {
  return { title: getMessages(messages).metaTitle };
}

export default function RewardsPage() {
  return <RewardsView />;
}
