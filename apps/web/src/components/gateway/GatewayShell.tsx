'use client';

import React from 'react';
import Link from 'next/link';
import { CaribbeanMapCanvas } from './CaribbeanMapCanvas';
import { CaribbeanAtmosphere } from './CaribbeanAtmosphere';
import { RotatingTaglines } from './RotatingTaglines';
import { LanguageDropdown } from './LanguageDropdown';
import { TukubiLogo } from '../brand/tukubi-logo';

interface GatewayShellProps {
  children: React.ReactNode;
  activeIslandIso?: string;
  onSelectIsland?: (iso: string) => void;
}

const CULTURAL_DESTINATIONS = [
  { city: 'Kingston', color: '#10B981' },
  { city: 'Santo Domingo', color: '#F59E0B' },
  { city: 'Port of Spain', color: '#FF7A59' },
  { city: 'Bridgetown', color: '#0EA5E9' },
  { city: 'Havana', color: '#00E5C9' },
  { city: 'San Juan', color: '#A78BFA' },
  { city: 'Miami', color: '#FF7A59' },
  { city: 'Toronto', color: '#00C2A8' },
  { city: 'London', color: '#FFC857' },
];

export function GatewayShell({ children, activeIslandIso, onSelectIsland }: GatewayShellProps) {
  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#07223B] text-[#FFFDF9] relative overflow-x-hidden selection:bg-[#FF7A59]/30">
      {/* ── Lush Caribbean Sunlit Coastline Backdrop (Shared with /login) ── */}
      <CaribbeanAtmosphere />

      {/* ── LEFT PANEL: Collision-Free Header, Interactive Map & Editorial Story ── */}
      <div className="hidden lg:flex lg:flex-1 relative flex-col justify-between gap-6 p-8 xl:p-11 z-10 min-w-0">
        {/* Zone A: Clean Top Navigation */}
        <div className="flex items-center justify-between gap-4 px-4 py-2.5 rounded-2xl bg-[#071D34]/55 backdrop-blur-2xl border border-white/20 shadow-[0_14px_38px_-14px_rgba(4,18,36,0.5)] relative overflow-hidden">
          <div
            className="absolute top-0 inset-x-0 h-[2px] opacity-85"
            style={{
              background:
                'linear-gradient(90deg, #00C2A8 0%, #0EA5E9 30%, #8B5CF6 60%, #FF7A59 82%, #F59E0B 100%)',
            }}
            aria-hidden="true"
          />
          <TukubiLogo variant="horizontal" size="md" href="/" priority />

          <div className="flex items-center gap-2.5">
            <LanguageDropdown variant="pill" />
            <Link
              href="/login"
              className="inline-flex items-center min-h-[40px] px-4 py-2 rounded-full text-xs font-bold bg-[#FFFDF9] text-[#0B1B3B] hover:bg-white transition-all shadow-sm"
            >
              Sign in
            </Link>
          </div>
        </div>

        {/* Zone B: Dedicated Unobstructed Interactive Caribbean & Diaspora Map */}
        <CaribbeanMapCanvas highlightIso={activeIslandIso} onSelectIsland={onSelectIsland} />

        {/* Zone C: Bottom Editorial Headline & Cultural Strip */}
        <div className="space-y-4 max-w-2xl">
          <div className="space-y-2.5">
            <h1 className="font-serif text-4xl xl:text-[2.85rem] font-bold text-[#FFFDF9] tracking-[-0.02em] leading-[1.08] drop-shadow-[0_4px_20px_rgba(4,18,36,0.5)]">
              One Caribbean.{' '}
              <span className="italic text-[#FFC857]">One Community.</span>{' '}
              One Digital Home.
            </h1>

            <p className="text-sm xl:text-base text-[#F1F5F9]/95 font-normal leading-relaxed max-w-xl drop-shadow-[0_2px_10px_rgba(4,18,36,0.45)]">
              Connect with your people, culture, creators, businesses, music, and opportunities—wherever you are in the world.
            </p>
          </div>

          <RotatingTaglines />

          {/* Clean Destination Bridge Strip (replaces clipped ticker) */}
          <div className="pt-1">
            <div className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2 rounded-2xl bg-[#062038]/55 border border-white/15 backdrop-blur-md text-[10.5px] font-medium text-[#EBF4FC] shadow-sm">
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
      </div>

      {/* ── RIGHT PANEL: Sunlit Porcelain Onboarding / Recovery Pavilion ── */}
      <div className="flex-1 lg:max-w-[560px] xl:max-w-[600px] flex flex-col items-center justify-center p-4 sm:p-8 lg:p-10 relative z-10">
        <div className="w-full max-w-lg relative z-10">
          {/* Mobile Top Brand Header */}
          <div className="lg:hidden mb-5 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#071D34]/60 backdrop-blur-2xl border border-white/20 shadow-lg">
            <TukubiLogo variant="horizontal" size="sm" href="/" priority />
            <div className="flex items-center gap-2 shrink-0">
              <LanguageDropdown variant="pill" />
              <Link
                href="/login"
                className="inline-flex items-center min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#FFFDF9] text-[#0B1B3B] hover:bg-white transition-all whitespace-nowrap"
              >
                Sign in
              </Link>
            </div>
          </div>

          {/* Children: Auth / Signup Card */}
          {children}

          {/* Footer Privacy & Terms Guarantee */}
          <div className="mt-5 px-4 py-3 rounded-2xl bg-[#061A2E]/65 backdrop-blur-xl border border-white/15 text-center text-xs text-[#DCEAF7] space-y-1.5 shadow-lg">
            <p className="text-[11px] text-[#DCEAF7]/90">
              Caribbean identity is optional and private by default. You control all visibility.
            </p>
            <div className="flex justify-center flex-wrap gap-3 text-[11px] text-[#EBF4FC]">
              <Link href="/privacy" className="hover:text-[#FFC857] transition-colors">
                Privacy Policy
              </Link>
              <span className="text-white/30">•</span>
              <Link href="/terms" className="hover:text-[#FFC857] transition-colors">
                Terms of Service
              </Link>
              <span className="text-white/30">•</span>
              <Link href="/explore" className="text-[#7FF6E4] hover:text-[#FFC857] transition-colors font-semibold">
                Explore First →
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
