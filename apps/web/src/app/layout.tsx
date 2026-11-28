import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import AppShell from '../components/app-shell';
import CaribbeanSunsetBackground from '../components/caribbean-sunset-background';
import { AuthProvider } from '../components/auth-provider';
import { getCurrentUser } from '../lib/supabase/server';
import {
  I18nProvider,
  Locale,
  isLocale,
  DEFAULT_LOCALE,
  LOCALE_DETAILS,
} from '@caribbean/localization';

import { PwaProvider } from '../components/pwa/pwa-provider';
import { NotificationsRealtimeProvider } from '../components/notifications-realtime-provider';
import { createSupabaseServerClient } from '../lib/supabase/server';
import { PostHogProvider } from '../components/posthog-provider';
import localFont from 'next/font/local';

// Fonts are vendored in ./fonts (latin subset variable woff2, SIL OFL 1.1) and
// loaded via next/font/local. This removes the build-time network fetch to
// Google Fonts that next/font/google performs, which made CI/Vercel builds fail
// whenever fonts.googleapis.com was slow, rate-limited, or unreachable.
const fontSans = localFont({
  src: './fonts/Inter-Latin-Variable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-sans',
});
const fontDisplay = localFont({
  src: './fonts/PlusJakartaSans-Latin-Variable.woff2',
  weight: '200 800',
  style: 'normal',
  display: 'swap',
  variable: '--font-display',
});
const fontSerif = localFont({
  src: './fonts/PlayfairDisplay-Latin-Variable.woff2',
  weight: '400 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-serif',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://www.tukubi.com'),
  title: 'TUKUBI — The Caribbean Connected.',
  description:
    'The premier platform for Caribbean culture, community, creators, businesses, and the global diaspora. The Caribbean Connected. Born in the Caribbean. Built for the World.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://www.tukubi.com',
    siteName: 'TUKUBI',
    title: 'TUKUBI — The Caribbean Connected.',
    description:
      'The premier platform for Caribbean culture, community, creators, businesses, and the global diaspora. Born in the Caribbean. Built for the World.',
    images: [
      {
        url: '/brand/tukubi-og-card.png',
        width: 1200,
        height: 630,
        alt: 'TUKUBI — The Caribbean Connected.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    site: '@tukubiofficial',
    title: 'TUKUBI — The Caribbean Connected.',
    description:
      'Born in the Caribbean. Built for the World. The Caribbean Connected.',
    images: ['/brand/tukubi-og-card.png'],
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'TUKUBI',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: 'cover',
  themeColor: '#070D1A',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  const cookieLocale = cookieStore.get('tukubi_locale')?.value;
  const userLocale = user?.language_preference;
  const rawLocale = cookieLocale || userLocale || DEFAULT_LOCALE;
  const activeLocale: Locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const dir = LOCALE_DETAILS[activeLocale]?.dir || 'ltr';

  const rawTheme = cookieStore.get('tukubi_theme')?.value || user?.theme_preference || 'island-vibes';
  const activeTheme =
    rawTheme === 'island-daylight' || rawTheme === 'light' ? 'island-daylight' : 'island-vibes';
  const isDaylight = activeTheme === 'island-daylight';

  let unreadNotificationsCount = 0;
  let unreadMessagesCount = 0;
  if (user) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const [allRes, msgRes] = await Promise.all([
        supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('recipient_id', user.id)
          .is('read_at', null),
        supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('recipient_id', user.id)
          .eq('kind', 'message')
          .is('read_at', null),
      ]);
      unreadNotificationsCount = allRes.count || 0;
      unreadMessagesCount = msgRes.count || 0;
    }
  }

  return (
    <html
      lang={activeLocale}
      dir={dir}
      data-theme={activeTheme}
      className={`${isDaylight ? '' : 'dark '}${fontSans.variable} ${fontDisplay.variable} ${fontSerif.variable} overflow-x-hidden max-w-full`}
      suppressHydrationWarning
    >
      <body
        className="min-h-screen relative overflow-x-clip max-w-full antialiased text-white selection:bg-[#0EA5E9]/30 selection:text-white"
        suppressHydrationWarning
      >
        {/* Full-screen Caribbean background — always fills the entire viewport */}
        <CaribbeanSunsetBackground />

        {/* Global Localization, Auth, and PWA Installation Providers */}
        <I18nProvider initialLocale={activeLocale}>
          <AuthProvider initialUser={user}>
            <PwaProvider>
              <NotificationsRealtimeProvider
                initialUnreadCount={unreadNotificationsCount}
                initialUnreadMessagesCount={unreadMessagesCount}
              >
                <PostHogProvider>
                  {/* App shell with gateway page isolation */}
                  <AppShell>{children}</AppShell>
                </PostHogProvider>
              </NotificationsRealtimeProvider>
            </PwaProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
