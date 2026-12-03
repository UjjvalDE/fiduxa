'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Award,
  BadgePercent,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  FileCheck,
  Home,
  Menu,
  UserRound,
  Wallet,
} from 'lucide-react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/componets/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/componets/ui/sheet';
import { useAuth } from '@/lib/auth';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import portalMessages from '../_portal-messages';
import accountMessages from '@/app/_account/messages';
import { canEditProfile, setupComplete, useWorkerOverview } from './worker-context';

/** Slots that fit side by side in the phone bar without cutting labels */
const MAX_FIXED_TABS = 5;

type Item = { href: string; label: string; short?: string; icon: typeof Home; badge?: boolean };

function useNavItems(): Item[] | null {
  const { user } = useAuth();
  const { data } = useWorkerOverview();
  const t = useMessages(portalMessages).nav;
  const docsLabel = useMessages(accountMessages).docs.navLabel;
  if (user?.role !== 'worker' || !data) return null;

  const approved = data.worker.workerStatus === 'approved';
  const complete = setupComplete(data);
  const items: Item[] = [{ href: '/worker', label: t.home, icon: Home }];
  if (!approved || !complete) items.push({ href: '/worker/einrichtung', label: t.setup, icon: ClipboardList, badge: !complete });
  if (approved) {
    items.push({ href: '/worker/kalender', label: t.calendar, icon: CalendarDays });
    items.push({ href: '/worker/verdienst', label: t.earnings, icon: Wallet });
    items.push({ href: '/worker/leistung', label: t.performance, icon: Award });
    items.push({ href: '/worker/rabattcodes', label: t.discountCodes, short: t.discountCodesShort, icon: BadgePercent });
  }
  if (canEditProfile(data)) {
    items.push({ href: '/worker/profil', label: t.profile, icon: UserRound });
    items.push({ href: '/worker/verfuegbarkeit', label: t.availability, short: t.availabilityShort, icon: Clock });
  }
  // Verification checklist (ID / work permit) – always reachable
  items.push({ href: '/worker/dokumente', label: docsLabel, icon: FileCheck });
  return items;
}

const isActive = (pathname: string, href: string) =>
  href === '/worker' ? pathname === '/worker' || pathname.startsWith('/worker/jobs') : pathname.startsWith(href);

/** Main sections + the rest under "Mehr" – the same split on desktop and phone */
const splitItems = (items: Item[]) => {
  const fits = items.length <= MAX_FIXED_TABS;
  const primary = fits ? items : items.filter((i) => PHONE_PRIMARY.includes(i.href)).slice(0, MAX_FIXED_TABS - 1);
  return { primary, rest: fits ? [] : items.filter((i) => !primary.includes(i)) };
};

/** Tab row under the header (≥ sm): main sections as tabs, the rest in a "Mehr ▾" menu */
export function WorkerNavTabs() {
  const items = useNavItems();
  const pathname = usePathname() ?? '';
  const t = useMessages(portalMessages).nav;
  if (!items || items.length < 2) return null;
  const { primary, rest } = splitItems(items);
  const moreActive = rest.some((i) => isActive(pathname, i.href));
  const tabClass = (active: boolean) =>
    cn(
      'relative flex min-h-[48px] items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      active ? 'border-pine text-pine-dark' : 'border-transparent text-muted-grey hover:text-pine-dark'
    );
  return (
    <nav aria-label={t.label} className="hidden border-t border-border sm:block">
      <ul className="mx-auto flex max-w-6xl justify-center gap-x-2 px-4">
        {primary.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link href={item.href} aria-current={active ? 'page' : undefined} className={tabClass(active)}>
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
                {item.badge && (
                  <>
                    <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                    <span className="sr-only">{t.setupOpen}</span>
                  </>
                )}
              </Link>
            </li>
          );
        })}
        {rest.length > 0 && (
          <li>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger className={tabClass(moreActive)}>
                <Menu className="h-4 w-4" aria-hidden="true" />
                {moreActive ? rest.find((i) => isActive(pathname, i.href))?.label : t.more}
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={6} className="w-56 rounded-xl p-1.5">
                {rest.map((item) => {
                  const active = isActive(pathname, item.href);
                  const Icon = item.icon;
                  return (
                    <DropdownMenuItem key={item.href} asChild className="cursor-pointer rounded-lg p-0">
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn('flex min-h-[44px] w-full items-center gap-3 px-3 text-sm font-semibold', active ? 'bg-mint text-pine-dark' : 'text-charcoal')}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
                        <span className="flex-1">{item.label}</span>
                        {item.badge && <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />}
                      </Link>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        )}
      </ul>
    </nav>
  );
}

/** Sections that get their own slot in the phone bar (in this order); the rest go under "Mehr" */
const PHONE_PRIMARY = ['/worker', '/worker/einrichtung', '/worker/kalender', '/worker/verdienst', '/worker/verfuegbarkeit'];

const barLinkClass = (active: boolean) =>
  cn(
    'flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-medium leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
    active ? 'text-pine-dark' : 'text-muted-grey'
  );

function BarIcon({ icon: Icon, active, badge }: { icon: typeof Home; active: boolean; badge?: boolean }) {
  return (
    <span className={cn('relative rounded-full px-3 py-1', active && 'bg-mint')}>
      <Icon className="h-5 w-5" aria-hidden="true" />
      {badge && <span className="absolute right-1.5 top-0.5 h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />}
    </span>
  );
}

/**
 * Fixed bottom bar on phones (< sm): at most 5 slots, all labels readable.
 * With more sections the last slot is "Mehr" – a sheet with the remaining ones.
 */
export function WorkerNavBottom() {
  const items = useNavItems();
  const pathname = usePathname() ?? '';
  const t = useMessages(portalMessages).nav;
  const [moreOpen, setMoreOpen] = useState(false);
  // Close the sheet after navigating
  useEffect(() => setMoreOpen(false), [pathname]);
  if (!items || items.length < 2) return null;

  const { primary, rest } = splitItems(items);
  const moreActive = rest.some((i) => isActive(pathname, i.href));

  return (
    <nav
      aria-label={t.label}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
    >
      <ul className="flex">
        {primary.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link href={item.href} aria-current={active ? 'page' : undefined} className={barLinkClass(active)}>
                <BarIcon icon={item.icon} active={active} badge={item.badge} />
                <span className="w-full truncate text-center">{item.short ?? item.label}</span>
                {item.badge && <span className="sr-only">{t.setupOpen}</span>}
              </Link>
            </li>
          );
        })}
        {rest.length > 0 && (
          <li className="min-w-0 flex-1">
            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
              <SheetTrigger asChild>
                <button type="button" className={barLinkClass(moreActive)} aria-haspopup="dialog">
                  <BarIcon icon={Menu} active={moreActive} badge={rest.some((i) => i.badge)} />
                  <span className="w-full truncate text-center">{t.more}</span>
                </button>
              </SheetTrigger>
              <SheetContent side="bottom" className="rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                <SheetTitle className="text-base text-pine-dark">{t.moreTitle}</SheetTitle>
                <ul className="mt-3 divide-y divide-border">
                  {rest.map((item) => {
                    const active = isActive(pathname, item.href);
                    const Icon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setMoreOpen(false)}
                          className={cn(
                            'flex min-h-[52px] items-center gap-3 rounded-lg px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active ? 'font-semibold text-pine-dark' : 'text-charcoal'
                          )}
                        >
                          <Icon className="h-5 w-5 shrink-0 text-pine" aria-hidden="true" />
                          <span className="flex-1">{item.label}</span>
                          {item.badge && (
                            <>
                              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                              <span className="sr-only">{t.setupOpen}</span>
                            </>
                          )}
                          <ChevronRight className="h-4 w-4 text-muted-grey" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </SheetContent>
            </Sheet>
          </li>
        )}
      </ul>
    </nav>
  );
}
