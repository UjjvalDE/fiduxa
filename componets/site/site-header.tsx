'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, LogOut, Menu, UserRound, X } from 'lucide-react';

import { Logo } from './logo';
import { LanguageSwitcher } from './language-switcher';
import { MobileAccountLinks, useAccountLinks } from './account-menu';
import { PointsBadge } from './points-badge';
import { ThemeSegmented, ThemeToggle } from '@/componets/theme/theme-toggle';
import { homeForRole, useAuth } from '@/lib/auth';
import { useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const { user, status } = useAuth();
  const t = useMessages(common);

  const navLinks = [
    { href: '/leistungen', label: t.nav.services },
    { href: '/preise', label: t.nav.prices },
    { href: '/so-funktioniert-es', label: t.nav.howItWorks },
    { href: '/gutscheine', label: t.nav.giftCards },
    { href: '/fuer-unternehmen', label: t.nav.business },
    { href: '/faq', label: t.nav.faq },
  ];

  const accountHref = user ? homeForRole(user.role) : '/login';
  const accountLabel = user
    ? user.role === 'admin'
      ? t.nav.admin
      : user.role === 'worker'
        ? t.nav.cleanerPortal
        : t.nav.myAccount
    : t.nav.login;

  const isActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`);
  // Customers: one account menu in the header (no second menu on the account pages)
  const customer = user?.role === 'consumer';
  const accountNav = useAccountLinks();

  return (
    <>
      <div className="topline">
        <div className="shell flex items-center justify-between gap-4 py-2 text-[11px] font-semibold tracking-[0.08em] text-white/80">
          <span>{t.topline}</span>
          <div className="flex items-center gap-4">
            <span className="hidden md:inline">{t.toplineRight}</span>
            <LanguageSwitcher tone="light" />
            <ThemeToggle tone="light" className="-my-1" />
          </div>
        </div>
      </div>

      <header className="site-header">
        <div className="shell flex h-[78px] items-center justify-between gap-3">
          <Logo label={t.nav.homeLabel} />

          {customer ? (
            // Logged-in customers: THEIR menu replaces the marketing links (those stay in the footer)
            <nav className="hidden items-center gap-1 xl:flex" aria-label={accountNav.menuLabel}>
              {accountNav.links.map(({ href, label, icon: Icon, active }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`nav-link flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 ${active ? '!text-pine bg-mint' : ''}`}
                >
                  <Icon size={15} aria-hidden="true" /> {label}
                </Link>
              ))}
            </nav>
          ) : (
            <nav className="hidden items-center gap-5 lg:flex xl:gap-7" aria-label={t.nav.mainNavigation}>
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`nav-link ${isActive(link.href) ? '!text-pine' : ''}`}
                  aria-current={isActive(link.href) ? 'page' : undefined}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          )}

          <div className={`hidden items-center gap-4 ${customer ? 'xl:flex' : 'lg:flex'}`}>
            {status !== 'loading' &&
              (customer ? (
                <>
                  <PointsBadge />
                  <button
                    type="button"
                    onClick={accountNav.logout}
                    className="nav-link flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine"
                  >
                    <LogOut size={15} aria-hidden="true" /> {accountNav.logoutLabel}
                  </button>
                </>
              ) : (
                <Link href={accountHref} className="nav-link flex items-center gap-2">
                  <UserRound size={15} aria-hidden="true" /> {accountLabel}
                </Link>
              ))}
            <Link href="/buchung" className="button button-small">
              {t.nav.bookNow} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <div className={`flex items-center gap-2 ${customer ? 'xl:hidden' : 'lg:hidden'}`}>
            {/* Phones/tablets: the points stay visible next to the menu button */}
            {customer && status !== 'loading' && <PointsBadge />}
            <button
              type="button"
              className="menu-button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? t.nav.closeMenu : t.nav.openMenu}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={23} /> : <Menu size={23} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav className={`mobile-nav ${customer ? 'xl:hidden' : 'lg:hidden'}`} aria-label={t.nav.mobileNavigation}>
            {customer ? (
              <MobileAccountLinks onNavigate={() => setMenuOpen(false)} />
            ) : (
              <>
                {navLinks.map((link) => (
                  <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)}>
                    {link.label}
                  </Link>
                ))}
                <Link href="/kontakt" onClick={() => setMenuOpen(false)}>
                  {t.nav.contact}
                </Link>
                <Link href={accountHref} onClick={() => setMenuOpen(false)}>
                  {accountLabel}
                </Link>
              </>
            )}
            <ThemeSegmented className="my-2" />
            <Link className="button justify-center" href="/buchung" onClick={() => setMenuOpen(false)}>
              {t.nav.bookNow} <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </nav>
        )}
      </header>
    </>
  );
}
