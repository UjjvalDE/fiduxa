import type { Metadata } from 'next';

import { getMessages } from '@/lib/i18n/server';
import rewardsMessages from '../../_shared/rewards-messages';
import { ReferralLanding } from './referral-landing';

export function generateMetadata(): Metadata {
  return { title: getMessages(rewardsMessages).landing.metaTitle, robots: { index: false, follow: false } };
}

export default function ReferralPage({ params }: { params: { code: string } }) {
  return <ReferralLanding code={params.code} />;
}
