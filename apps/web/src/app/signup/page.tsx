'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../components/auth-provider';
import { User, Palette, Store, Building2, Mic, Users, ShoppingBag, ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { GatewayShell } from '../../components/gateway/GatewayShell';
import { GatewayCard } from '../../components/gateway/GatewayCard';
import { StepProgress } from '../../components/gateway/signup/StepProgress';
import { getSignupSession, saveSignupSession, clearSignupSession, type AccountIntent, type SignupState } from '../../lib/auth/signup-session';

interface IntentOption {
  id: AccountIntent;
  title: string;
  desc: string;
  iconBg: string;
  icon: React.ReactNode;
  badge?: string;
}

const INTENTS: IntentOption[] = [
  {
    id: 'personal',
    title: 'Personal',
    desc: 'Connect with friends, family & diaspora',
    iconBg: 'bg-[#0EA5E9]/12 text-[#0284C7]',
    icon: <User className="w-4 h-4" />,
  },
  {
    id: 'creator',
    title: 'Creator / Artist',
    desc: 'Share music, video, art & earn from fans',
    iconBg: 'bg-[#FF7A59]/15 text-[#D9482B]',
    icon: <Palette className="w-4 h-4" />,
    badge: 'Monetize',
  },
  {
    id: 'business',
    title: 'Business',
    desc: 'Grow your enterprise locally & globally',
    iconBg: 'bg-[#F59E0B]/15 text-[#B45309]',
    icon: <Store className="w-4 h-4" />,
  },
  {
    id: 'organization',
    title: 'Organization',
    desc: 'Cultural groups, NGOs & associations',
    iconBg: 'bg-[#00C2A8]/15 text-[#0E7490]',
    icon: <Building2 className="w-4 h-4" />,
  },
  {
    id: 'media',
    title: 'Media & Podcast',
    desc: 'Publish podcasts, journalism & live shows',
    iconBg: 'bg-[#8B5CF6]/15 text-[#6D28D9]',
    icon: <Mic className="w-4 h-4" />,
  },
  {
    id: 'community',
    title: 'Community Leader',
    desc: 'Host island hubs & cultural networks',
    iconBg: 'bg-[#EC4899]/15 text-[#BE185D]',
    icon: <Users className="w-4 h-4" />,
  },
  {
    id: 'seller',
    title: 'Marketplace Seller',
    desc: 'Sell artisan goods, culinary flavors, fashion & island services',
    iconBg: 'bg-[#10B981]/15 text-[#047857]',
    icon: <ShoppingBag className="w-4 h-4" />,
    badge: 'Storefront',
  },
];

export default function SignupIntentPage() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const [selectedIntent, setSelectedIntent] = useState<AccountIntent>('personal');
  const [draftSession, setDraftSession] = useState<SignupState | null>(null);

  useEffect(() => {
    if (!loading && isAuthenticated) {
      router.replace('/');
      return;
    }

    const session = getSignupSession();
    if (session.intent) {
      setSelectedIntent(session.intent);
    }
    if (session.username || session.email || session.originCountryIso) {
      setDraftSession(session);
    }
  }, [isAuthenticated, loading, router]);

  const handleContinue = () => {
    saveSignupSession({ intent: selectedIntent });
    router.push('/signup/caribbean');
  };

  const handleStartOver = () => {
    clearSignupSession();
    setDraftSession(null);
    setSelectedIntent('personal');
  };

  return (
    <GatewayShell>
      <GatewayCard>
        <StepProgress currentStep={1} totalSteps={5} />

        {/* Draft Resume Banner */}
        {draftSession && (
          <div className="mb-4 p-3 rounded-2xl bg-[#ECFDFB] border border-[#00C2A8]/35 flex items-center justify-between gap-2 text-xs text-[#0B1B3B] animate-fadeIn">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#D97706] flex-shrink-0" />
              <span className="truncate">
                Draft in progress for{' '}
                <strong className="font-bold">
                  {draftSession.displayName || draftSession.username || 'your profile'}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Link
                href={
                  draftSession.interests && draftSession.interests.length > 0
                    ? '/signup/complete'
                    : draftSession.username
                    ? '/signup/interests'
                    : draftSession.originCountryIso
                    ? '/signup/account'
                    : '/signup/caribbean'
                }
                className="px-2.5 py-1 rounded-lg bg-[#00A892] text-white font-bold text-[11px] hover:bg-[#0E7490] transition-colors"
              >
                Resume
              </Link>
              <button
                type="button"
                onClick={handleStartOver}
                title="Start over from Step 1"
                aria-label="Start over from Step 1"
                className="p-1 rounded-lg hover:bg-black/5 text-[#475569] hover:text-[#0B1B3B] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="mb-5">
          <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight leading-tight">
            What brings you to Tukubi?
          </h2>
          <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
            Choose your primary experience. You can unlock all features anytime.
          </p>
        </div>

        {/* All 7 Intent Cards Visible Without Clipping */}
        <div
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 select-none"
          role="radiogroup"
          aria-label="Account intent"
        >
          {INTENTS.map((item, idx) => {
            const isSelected = selectedIntent === item.id;
            const isLastOdd = idx === INTENTS.length - 1;
            return (
              <div
                key={item.id}
                role="radio"
                aria-checked={isSelected}
                tabIndex={0}
                onClick={() => setSelectedIntent(item.id)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setSelectedIntent(item.id);
                  }
                }}
                className={`flex items-start gap-3 p-3 rounded-2xl border transition-all cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] ${
                  isLastOdd ? 'sm:col-span-2' : ''
                } ${
                  isSelected
                    ? 'bg-[#ECFDFB] border-[#00A892] shadow-[0_6px_18px_-6px_rgba(0,168,146,0.28)] ring-1 ring-[#00C2A8]/40'
                    : 'bg-[#F4F7FB] border-[#CBD5E1]/80 hover:border-[#94A3B8] hover:bg-white'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${item.iconBg}`}
                >
                  {item.icon}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span className="font-bold text-[13px] text-[#0B1B3B] leading-tight">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B]/30">
                          {item.badge}
                        </span>
                      )}
                    </div>

                    <div
                      className={`w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors ${
                        isSelected
                          ? 'border-[#00A892] bg-[#00A892]'
                          : 'border-[#94A3B8] bg-white'
                      }`}
                    >
                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </div>
                  <p className="text-[11.5px] text-[#475569] leading-snug mt-1">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Button */}
        <div className="mt-5 pt-4 border-t border-[#E2E8F0] space-y-3">
          <button
            type="button"
            onClick={handleContinue}
            className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1B3B] focus-visible:ring-offset-2 cursor-pointer"
          >
            <span>CONTINUE</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </button>

          <p className="text-center text-xs text-[#475569] font-medium">
            Already have an account?{' '}
            <Link
              href="/login"
              className="text-[#0E7490] hover:text-[#C2410C] font-bold hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] rounded-md px-1 transition-colors"
            >
              Sign In
            </Link>
          </p>
        </div>
      </GatewayCard>
    </GatewayShell>
  );
}
