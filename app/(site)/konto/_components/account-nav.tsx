'use client';

// Account page heading. The account sections + log out live in ONE place:
// the site header's "Mein Konto" menu (componets/site/account-menu.tsx).
import { useAuth } from '@/lib/auth';
import { useMessages } from '@/lib/i18n/client';
import messages from '../_messages';
import { firstName } from './booking-helpers';

export function AccountNav() {
  const { user } = useAuth();
  const t = useMessages(messages).nav;

  return (
    <div className="border-b border-border pb-5">
      <div className="eyebrow">
        <span className="eyebrow-dot" aria-hidden="true" /> {t.eyebrow}
      </div>
      <p className="mb-0 mt-3 text-2xl font-bold tracking-tight text-pine-dark sm:text-3xl">{t.hello(firstName(user?.name))}</p>
    </div>
  );
}
