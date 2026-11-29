'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { useAuth } from '@/lib/auth';

/**
 * Logged-in cleaners never see the customer homepage: opening "/" sends them
 * straight to their portal. While the redirect runs, a plain cover hides the
 * homepage so it doesn't flash. Visitors and customers see the page as usual.
 */
export function CleanerRedirect() {
  const { user, status } = useAuth();
  const router = useRouter();
  const isCleaner = status === 'authenticated' && user?.role === 'worker';

  useEffect(() => {
    if (isCleaner) router.replace('/worker');
  }, [isCleaner, router]);

  if (!isCleaner) return null;
  return <div className="fixed inset-0 z-[100] bg-cream" aria-hidden="true" />;
}
