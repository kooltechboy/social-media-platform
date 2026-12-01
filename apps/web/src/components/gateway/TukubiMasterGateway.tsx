'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../auth-provider';
import { sanitizeRedirectUrl } from '../../lib/auth/redirect-utils';
import {
  UserPlus,
  ShieldCheck,
  Music,
  MapPin,
  Sun,
} from 'lucide-react';
import { LanguageDropdown } from './LanguageDropdown';
import { SignInForm } from './SignInForm';
import { TukubiLogo } from '../brand/tukubi-logo';
import { CaribbeanAtmosphere } from './CaribbeanAtmosphere';
import { useTranslation } from '@caribbean/localization';

const CULTURAL_DESTINATIONS = [
  { city: 'Kingston', color: '#10B981' },
  { city: 'Port of Spain', color: '#FF7A59' },
  { city: 'Bridgetown', color: '#0EA5E9' },
  { city: 'Port-au-Prince', color: '#00E5C9' },
  { city: 'Santo Domingo', color: '#F59E0B' },
  { city: 'Nassau', color: '#38BDF8' },
  { city: 'Castries', color: '#A78BFA' },
  { city: 'Miami', color: '#FF7A59' },
  { city: 'Toronto', color: '#00C2A8' },
  { city: 'London', color: '#FBBF24' },
];

export function TukubiMasterGateway() {
  const { isAuthenticated, loading } = useAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!loading && isAuthenticated) {
      const rawNext = searchParams.get('next') || searchParams.get('redirect');
      const safeNext = sanitizeRedirectUrl(rawNext);
      router.replace(safeNext);
    }
  }, [isAuthenticated, loading, router, searchParams]);

  return (
    <div className="min-h-screen w-full bg-[#07223B] text-[#FFFDF9] relative flex flex-col justify-between selection:bg-[#FF7A59]/30 selection:text-white overflow-x-hidden">
      {/* ── 1. Sunlit Caribbean Atmosphere (Photography & Golden-Hour Reef Grading) ── */}
      <CaribbeanAtmosphere />

      {/* ── 2. Top Navigation Bar (Frosted Oceanic Glass) ── */}
      <header className="relative z-30 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-[max(0.875rem,env(safe-area-inset-top))] pb-2">
        <div className="w-full px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-2xl bg-[#071D34]/55 backdrop-blur-2xl border border-white/20 shadow-[0_14px_38px_-14px_rgba(4,18,36,0.5)] flex items-center justify-between gap-2 relative overflow-hidden">
          {/* Subtle top Tukubi spectrum thread linking the header to the brand mark */}
          <div
            className="absolute top-0 inset-x-0 h-[2px] opacity-85"
            style={{
              background:
                'linear-gradient(90deg, #00C2A8 0%, #0EA5E9 30%, #8B5CF6 60%, #FF7A59 82%, #F59E0B 100%)',
            }}
            aria-hidden="true"
          />

          {/* Left Brand Lockup — Official Logo Preserved */}
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 sm:gap-3 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5C9] rounded-xl group"
          >
            <TukubiLogo variant="symbol" size="sm" href={null} priority />
            <div className="h-6 w-[1px] bg-white/25 hidden sm:block" />
            <div className="flex flex-col leading-tight text-left">
              <span className="font-display text-base sm:text-xl font-extrabold text-white tracking-wider group-hover:text-[#7FF6E4] transition-colors">
                TUKUBI
              </span>
              <span className="hidden sm:inline text-[10.5px] font-medium text-[#DCEAF7]">
                The Caribbean Connected.
              </span>
            </div>
          </Link>

          {/* Right Top Actions */}
          <div className="flex items-center gap-2 sm:gap-3.5 shrink-0">
            <LanguageDropdown variant="pill" />

            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[40px] px-3.5 sm:px-5 py-2 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap bg-[#FFFDF9] text-[#0B1B3B] hover:bg-white transition-all shadow-[0_8px_22px_-6px_rgba(4,18,36,0.45)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC857]"
            >
              <UserPlus className="w-4 h-4 text-[#E05A3B] stroke-[2.2] shrink-0" />
              <span className="sm:hidden">Sign up</span>
              <span className="hidden sm:inline">{t('gateway.create_account') || 'Create your account'}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* ── 3. Main Hero & Sunlit Auth Pavilion ── */}
      <main className="relative z-20 flex-1 flex items-center justify-center w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-12">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Lush Caribbean Story & Cultural Provenance */}
          <div className="lg:col-span-6 space-y-5 sm:space-y-6 text-center lg:text-left">
            <div className="space-y-3 sm:space-y-4">
              <h1 className="font-serif text-[2.65rem] sm:text-6xl xl:text-[4.25rem] font-bold text-[#FFFDF9] tracking-[-0.02em] leading-[1.04] drop-shadow-[0_6px_26px_rgba(4,18,36,0.5)]">
                The Caribbean
                <span className="block italic text-[#FFC857] mt-1">
                  Connected.
                </span>
              </h1>

              {/* Origin statement + crisp Caribbean spectrum horizon rule */}
              <div className="flex flex-col items-center lg:items-start gap-2 pt-0.5">
                <p className="inline-flex items-center gap-2 text-xs sm:text-base font-semibold tracking-wide text-[#7FF6E4] drop-shadow-[0_2px_10px_rgba(4,18,36,0.45)]">
                  <Sun className="w-4 h-4 text-[#FFC857] shrink-0" />
                  <span>Born in the Caribbean. Built for the World.</span>
                </p>
                <div
                  className="h-[3px] w-20 rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, #00E5C9 0%, #0EA5E9 35%, #8B5CF6 65%, #FF7A59 85%, #F59E0B 100%)',
                  }}
                  aria-hidden="true"
                />
              </div>

              <p className="text-sm sm:text-lg text-[#F1F5F9]/95 leading-relaxed max-w-lg mx-auto lg:mx-0 font-normal drop-shadow-[0_2px_12px_rgba(4,18,36,0.5)]">
                Connect with Caribbean people, culture, music, businesses, and creators across the islands and the global diaspora.
              </p>
            </div>

            {/* 3 Jewel-Toned Cultural Pillars */}
            <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 sm:gap-x-6 gap-y-2.5 text-xs sm:text-sm text-[#FFFDF9]">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#00C2A8]/25 border border-[#5EFCE4]/50 flex items-center justify-center text-[#5EFCE4] shadow-sm backdrop-blur-sm shrink-0">
                  <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
                <span className="font-semibold drop-shadow-sm">30+ Islands &amp; Territories</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FF7A59]/25 border border-[#FFB347]/55 flex items-center justify-center text-[#FFC857] shadow-sm backdrop-blur-sm shrink-0">
                  <Music className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
                <span className="font-semibold drop-shadow-sm">Authentic Stems &amp; Sounds</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#0EA5E9]/25 border border-[#A78BFA]/55 flex items-center justify-center text-[#93C5FD] shadow-sm backdrop-blur-sm shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
                <span className="font-semibold drop-shadow-sm">Sovereign Privacy</span>
              </div>
            </div>

            {/* Island & Diaspora Cultural Bridge Strip */}
            <div className="pt-1">
              <div className="inline-flex flex-wrap items-center justify-center lg:justify-start gap-x-3.5 gap-y-1.5 px-4 py-2.5 rounded-2xl bg-[#062038]/55 border border-white/15 backdrop-blur-md text-[11px] font-medium text-[#EBF4FC] shadow-sm max-w-xl">
                {CULTURAL_DESTINATIONS.map((item) => (
                  <span key={item.city} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.city}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Sunlit Porcelain Auth Pavilion */}
          <div className="lg:col-span-6 relative flex justify-center lg:justify-end">
            <div className="relative w-full max-w-[440px]">
              <SignInForm />
            </div>
          </div>
        </div>
      </main>

      {/* ── 4. Clean Legal & Safety Footer ── */}
      <footer className="relative z-20 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-4 pt-2">
        <div className="w-full px-5 py-3.5 rounded-2xl bg-[#061A2E]/65 backdrop-blur-xl border border-white/15 shadow-[0_12px_32px_-12px_rgba(4,18,36,0.5)] flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#DCEAF7]">
          <div className="flex items-center gap-2.5 text-center md:text-left">
            <TukubiLogo variant="symbol" size="xs" href="/" />
            <span className="font-bold text-white tracking-wide">TUKUBI</span>
            <span className="text-white/35">|</span>
            <span>&copy; {new Date().getFullYear()} TUKUBI. The Caribbean Connected. All rights reserved.</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[11px] text-[#E2EEF9]">
            <Link href="/privacy" className="hover:text-[#FFC857] transition-colors">
              Privacy Policy
            </Link>
            <span className="text-white/30">•</span>
            <Link href="/terms" className="hover:text-[#FFC857] transition-colors">
              Terms of Service
            </Link>
            <span className="text-white/30">•</span>
            <Link href="/safety" className="hover:text-[#FFC857] transition-colors">
              Safety
            </Link>
            <span className="text-white/30">•</span>
            <Link href="/help" className="hover:text-[#FFC857] transition-colors">
              Help Center
            </Link>
            <span className="text-white/30">•</span>
            <Link href="/learn" className="hover:text-[#FFC857] transition-colors">
              Learn More
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
