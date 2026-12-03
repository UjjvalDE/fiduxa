'use client';

// The customer's account sections – ONE menu, used by the site header
// (desktop dropdown "Mein Konto", phone ☰ menu). The account pages themselves
// no longer show a second row of buttons.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Award, CalendarDays, ChevronDown, FileText, Gift, LogOut, Repeat, UserRound, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/componets/ui/dropdown-menu';
import { useAuth } from '@/lib/auth';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import kontoMessages from '@/app/(site)/konto/_messages';
import serviceMessages from '@/app/(site)/konto/_service-messages';
import { useRewardsProgram } from '@/app/(site)/_shared/use-rewards-program';

type AccountLink = { href: string; label: string; icon: LucideIcon; active: boolean };

/** Account sections with labels and the active state for the current page */
export function useAccountLinks(): { links: AccountLink[]; logoutLabel: string; menuLabel: string; logout: () => void } {
  const pathname = usePathname() ?? '';
  const { logout } = useAuth();
  const t = { ...useMessages(kontoMessages).nav, ...useMessages(serviceMessages).nav };
  // Fiduxa Rewards – only while the programme is switched on
  const rewardsOn = useRewardsProgram()?.enabled === true;
  const links: AccountLink[] = [
    { href: '/konto', label: t.bookings, icon: CalendarDays, active: pathname === '/konto' || pathname.startsWith('/konto/buchungen') },
    { href: '/konto/putzplan', label: t.putzplan, icon: Repeat, active: pathname.startsWith('/konto/putzplan') },
    { href: '/konto/rechnungen', label: t.invoices, icon: FileText, active: pathname.startsWith('/konto/rechnungen') },
    { href: '/konto/gutscheine', label: t.giftCards, icon: Gift, active: pathname.startsWith('/konto/gutscheine') },
    ...(rewardsOn ? [{ href: '/konto/rewards', label: t.rewards, icon: Award, active: pathname.startsWith('/konto/rewards') }] : []),
    { href: '/konto/profil', label: t.profile, icon: UserRound, active: pathname.startsWith('/konto/profil') },
  ];
  return {
    links,
    logoutLabel: t.logout,
    menuLabel: t.eyebrow,
    logout: () => {
      logout();
      toast.success(t.loggedOut);
      // Full navigation so the account guard does not bounce to /login first
      window.location.assign('/');
    },
  };
}

/** Desktop header: "Mein Konto ▾" with every account section + log out */
export function AccountMenu() {
  const { links, logoutLabel, menuLabel, logout } = useAccountLinks();
  const inAccount = links.some((l) => l.active);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className={cn(
          'nav-link flex min-h-[44px] items-center gap-2 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine',
          inAccount && '!text-pine'
        )}
      >
        <UserRound size={15} aria-hidden="true" /> {menuLabel}
        <ChevronDown size={14} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 rounded-xl p-1.5">
        {links.map(({ href, label, icon: Icon, active }) => (
          <DropdownMenuItem key={href} asChild className="cursor-pointer rounded-lg p-0">
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn('flex min-h-[44px] w-full items-center gap-3 px-3 text-sm font-semibold', active ? 'bg-mint text-pine-dark' : 'text-charcoal')}
            >
              <Icon className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logout} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-semibold text-muted-grey">
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          {logoutLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Phone ☰ menu: the same sections under a "Mein Konto" heading */
export function MobileAccountLinks({ onNavigate }: { onNavigate: () => void }) {
  const { links, logoutLabel, menuLabel, logout } = useAccountLinks();
  return (
    <div className="mt-2 border-t border-border pt-3">
      <p className="mb-1 px-1 text-xs font-bold uppercase tracking-wide text-muted-grey">{menuLabel}</p>
      {links.map(({ href, label, icon: Icon, active }) => (
        <Link key={href} href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={cn('flex items-center gap-3', active && '!text-pine')}>
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {label}
        </Link>
      ))}
      <button
        type="button"
        onClick={() => {
          onNavigate();
          logout();
        }}
        className="flex w-full items-center gap-3 py-[11px] text-left text-[14px] font-bold text-muted-grey"
      >
        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
        {logoutLabel}
      </button>
    </div>
  );
}
