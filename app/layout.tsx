import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';

import { AuthProvider } from '@/lib/auth';
import { LocaleProvider } from '@/lib/i18n/client';
import { getLocale } from '@/lib/i18n/server';
import { Toaster } from '@/componets/ui/sonner';
import { NetworkStatusProvider } from '@/componets/resilience/network-status';
import { Suspense } from 'react';
import { NavProgress } from '@/componets/site/nav-progress';
import { ThemeProvider } from '@/componets/theme/theme-provider';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  // Absolute URLs for og:image / canonical (social previews pointed to localhost)
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://fiduxa-cleaning.com'),
  title: {
    default: 'Fiduxa | Reinigung in Berlin',
    template: '%s | Fiduxa',
  },
  description: 'Zuverlässige Wohnungs- und Büroreinigung in Berlin. Transparent kalkuliert, einfach angefragt.',
  // Google Search Console ownership (meta tag method) – keep, Google re-checks it.
  // The file method is public/google86662f621d511a0d.html.
  verification: { google: 'eu-W2Bu-MMJPYXyPSESoYKrz7y20PCUSX0Uyf_w8bKE' },
};

// Browser translation (Chrome/Google Translate, Edge, Safari) replaces text
// nodes with <font> elements. React then crashes with
// "Failed to execute 'insertBefore'/'removeChild' on 'Node'" when it updates
// the original node. This guard (the workaround from facebook/react#11538)
// makes those two DOM calls tolerant, so translated pages keep working.
const translationGuard = `
(function () {
  if (typeof Node !== 'function' || !Node.prototype) return;
  var originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function (child) {
    if (child.parentNode !== this) {
      if (child.parentNode) return child.parentNode.removeChild(child);
      return child;
    }
    return originalRemoveChild.apply(this, arguments);
  };
  var originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function (newNode, referenceNode) {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (referenceNode.parentNode) {
        return referenceNode.parentNode.insertBefore(newNode, referenceNode);
      }
      return this.appendChild(newNode);
    }
    return originalInsertBefore.apply(this, arguments);
  };
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Language from the fiduxa_locale cookie – German by default
  const locale = getLocale();

  return (
    // suppressHydrationWarning: next-themes sets class/style on <html> before React hydrates
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: translationGuard }} />
      </head>
      <body className={inter.className}>
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <ThemeProvider>
          <LocaleProvider initialLocale={locale}>
            <NetworkStatusProvider>
              <AuthProvider>{children}</AuthProvider>
            </NetworkStatusProvider>
          </LocaleProvider>
          <Toaster richColors position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
