'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Sparkles, CheckCircle2, ArrowRight, AlertCircle } from 'lucide-react';
import { GatewayShell } from '../../../components/gateway/GatewayShell';
import { GatewayCard } from '../../../components/gateway/GatewayCard';
import { TukubiCulturalPassport } from '../../../components/gateway/TukubiCulturalPassport';
import { getSignupSession, clearSignupSession, type SignupState } from '../../../lib/auth/signup-session';
import { completeFullRegistrationAction } from '../../../lib/auth/actions';
import { createSupabaseBrowserClient } from '../../../lib/supabase/browser';

interface TaskStatus {
  label: string;
  status: 'pending' | 'in-progress' | 'complete';
}

export default function SignupCompletePage() {
  const router = useRouter();
  const [session, setSession] = useState<SignupState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const [setupTasks, setSetupTasks] = useState<TaskStatus[]>([
    { label: 'Preparing your Tukubi Cultural Passport', status: 'in-progress' },
    { label: 'Connecting origin roots to the Caribbean diaspora network', status: 'pending' },
    { label: 'Initializing multi-currency ledger & creator tools', status: 'pending' },
    { label: 'Calibrating your cultural Home Feed & CaribAI recommendations', status: 'pending' },
  ]);

  useEffect(() => {
    const data = getSignupSession();
    if (!data.email || !data.password || !data.username) {
      router.replace('/signup');
      return;
    }
    setSession(data);

    async function executeRegistration() {
      try {
        const res = await completeFullRegistrationAction({
          email: data.email!,
          password: data.password!,
          username: data.username!,
          displayName: data.displayName || data.username!,
          accountType: (data.intent as any) || 'personal',
          originCountryIso: data.originCountryIso,
          isDiaspora: data.isDiaspora,
          diasporaCountryIso: data.diasporaCountryIso,
          interests: data.interests || [],
          dateOfBirth: data.dateOfBirth,
          marketingConsent: data.marketingConsent,
          termsVersion: data.termsVersion || '2026.1',
          privacyVersion: data.privacyVersion || '2026.1',
        });

        if (res.error) {
          setError(res.error);
          return;
        }

        if (res.requiresEmailConfirmation) {
          setError(
            'Your account was created! Please check your email and click the confirmation link to activate your account, then sign in.'
          );
          clearSignupSession();
          return;
        }

        const browserClient = createSupabaseBrowserClient();
        if (browserClient) {
          await browserClient.auth.getSession().catch(() => {});
        }
        clearSignupSession();

        setTimeout(() => {
          setSetupTasks((prev) => [
            { ...prev[0], status: 'complete' },
            { ...prev[1], status: 'in-progress' },
            prev[2],
            prev[3],
          ]);
        }, 500);

        setTimeout(() => {
          setSetupTasks((prev) => [
            prev[0],
            { ...prev[1], status: 'complete' },
            { ...prev[2], status: 'in-progress' },
            prev[3],
          ]);
        }, 1100);

        setTimeout(() => {
          setSetupTasks((prev) => [
            prev[0],
            prev[1],
            { ...prev[2], status: 'complete' },
            { ...prev[3], status: 'in-progress' },
          ]);
        }, 1700);

        setTimeout(() => {
          setSetupTasks((prev) => [
            prev[0],
            prev[1],
            prev[2],
            { ...prev[3], status: 'complete' },
          ]);
          setIsSuccess(true);
          clearSignupSession();
        }, 2300);
      } catch (err: any) {
        setError(err?.message || 'Failed to complete registration');
      }
    }

    executeRegistration();
  }, [router]);

  return (
    <GatewayShell activeIslandIso={session?.originCountryIso}>
      <GatewayCard className="text-center">
        {error ? (
          <div className="space-y-4 py-4 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
              <AlertCircle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="font-serif text-2xl font-bold text-[#0B1B3B] tracking-tight">
                Registration Note
              </h2>
              <p className="text-xs text-rose-700 max-w-sm mx-auto leading-relaxed font-medium">
                {error}
              </p>
            </div>

            <div className="pt-3 flex flex-col gap-2">
              <Link
                href="/signup/account"
                className="w-full min-h-[46px] py-3 px-4 rounded-xl font-bold text-sm bg-[#0B1B3B] hover:bg-[#13294B] text-white transition-colors text-center flex items-center justify-center"
              >
                Review Account Details
              </Link>
              <Link
                href="/login"
                className="text-xs text-[#475569] hover:text-[#0B1B3B] transition-colors font-semibold"
              >
                Back to Sign In
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {isSuccess ? (
              <div className="space-y-4 animate-fadeIn">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Sparkles className="w-3 h-3 text-[#D97706]" />
                  <span>Passport Issued &amp; Activated</span>
                </div>

                <TukubiCulturalPassport
                  displayName={session?.displayName || `${session?.firstName} ${session?.lastName}`}
                  username={session?.username}
                  originCountryName={session?.originCountryName || 'Caribbean'}
                  originCountryIso={session?.originCountryIso || 'TKB'}
                  originFlag={session?.originFlag || '🌴'}
                  diasporaCountryName={session?.diasporaCountryName || (session?.isDiaspora ? 'Global Diaspora' : 'Caribbean Basin')}
                  diasporaFlag={session?.diasporaFlag || '🌎'}
                  accountType={session?.intent ? `${session.intent.toUpperCase()} MEMBER` : 'MEMBER'}
                  interestsCount={session?.interests?.length || 5}
                />

                <div className="space-y-1 pt-2">
                  <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#0B1B3B] tracking-tight">
                    Welcome to TUKUBI.
                  </h2>
                  <p className="text-xs text-[#3B5278] max-w-sm mx-auto font-medium">
                    Your Caribbean is ready. One community, one culture, one digital home.
                  </p>
                </div>

                <div className="pt-3">
                  <Link
                    href="/"
                    className="w-full min-h-[48px] py-3.5 px-6 rounded-2xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2"
                  >
                    <span>ENTER YOUR HOME FEED</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-6 py-4">
                <div className="relative w-16 h-16 mx-auto my-2">
                  <div className="w-full h-full rounded-full bg-gradient-to-tr from-[#00C2A8] via-[#0EA5E9] to-[#FF7A59] p-[2.5px]">
                    <div className="w-full h-full rounded-full bg-[#FFFDF9] flex items-center justify-center">
                      <Sparkles className="w-7 h-7 text-[#E05A3B] animate-pulse" />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <h2 className="font-serif text-2xl font-bold text-[#0B1B3B] tracking-tight">
                    Personalizing your Tukubi…
                  </h2>
                  <p className="text-xs text-[#3B5278] max-w-sm mx-auto font-medium">
                    Establishing your cultural profile, interests, and home feed.
                  </p>
                </div>

                <div className="space-y-2.5 bg-[#F4F7FB] border border-[#CBD5E1] p-4 rounded-2xl text-left">
                  {setupTasks.map((task, idx) => (
                    <div key={idx} className="flex items-center gap-3 text-xs">
                      {task.status === 'complete' && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      )}
                      {task.status === 'in-progress' && (
                        <span className="w-4 h-4 border-2 border-[#0EA5E9] border-t-transparent rounded-full animate-spin flex-shrink-0" />
                      )}
                      {task.status === 'pending' && (
                        <div className="w-4 h-4 rounded-full border border-[#CBD5E1] flex-shrink-0" />
                      )}
                      <span
                        className={
                          task.status === 'complete'
                            ? 'text-[#0B1B3B] font-semibold'
                            : task.status === 'in-progress'
                            ? 'text-[#0E7490] font-bold'
                            : 'text-[#64748B]'
                        }
                      >
                        {task.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </GatewayCard>
    </GatewayShell>
  );
}
