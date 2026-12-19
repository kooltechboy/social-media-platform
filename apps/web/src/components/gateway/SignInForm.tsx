'use client';

import React, { useState, useEffect, useTransition } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Mail, Lock, Eye, EyeOff, AlertCircle, ArrowRight } from 'lucide-react';
import { SocialAuthButtons } from './SocialAuthButtons';
import { MagicLinkForm } from './MagicLinkForm';
import { signInAction } from '../../lib/auth/actions';
import { useTranslation } from '@caribbean/localization';

export function SignInForm() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const [authMode, setAuthMode] = useState<'password' | 'magic_link'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const errorParam = searchParams.get('error');
    if (errorParam) {
      setErrorMessage(decodeURIComponent(errorParam));
    }
  }, [searchParams]);

  const handlePasswordSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Please provide both email/phone and password.');
      return;
    }

    const formData = new FormData();
    formData.set('email', email.trim());
    formData.set('password', password);
    formData.set('rememberMe', rememberMe ? 'true' : 'false');
    formData.set('redirectTo', searchParams.get('next') || '/');

    startTransition(async () => {
      try {
        const result = await signInAction({ error: null, info: null }, formData);
        if (result?.error) {
          setErrorMessage(result.error);
        }
      } catch (err: any) {
        if (err?.digest?.includes('NEXT_REDIRECT')) {
          return;
        }
        setErrorMessage(err?.message || 'Authentication failed. Please verify your credentials.');
      }
    });
  };

  return (
    <div className="bg-[#FFFDF9]/[0.95] backdrop-blur-2xl border border-white/90 rounded-[28px] p-7 sm:p-9 shadow-[0_32px_70px_-16px_rgba(4,18,36,0.55),0_4px_16px_-4px_rgba(4,18,36,0.2)] relative overflow-hidden text-[#0B1B3B]">
      {/* Official TUKUBI Caribbean Spectrum Accent Ribbon */}
      <div
        className="absolute top-0 inset-x-0 h-1.5"
        style={{
          background:
            'linear-gradient(90deg, #00C2A8 0%, #0EA5E9 28%, #8B5CF6 58%, #FF7A59 82%, #F59E0B 100%)',
        }}
        aria-hidden="true"
      />

      {/* Heading */}
      <div className="mb-6 pt-1 text-left">
        <h2 className="font-serif text-3xl sm:text-[2.15rem] font-bold text-[#0B1B3B] tracking-tight leading-tight">
          {t('auth.welcome_back') || 'Welcome back'}
        </h2>
        <p className="text-xs sm:text-sm text-[#3B5278] mt-1.5 font-medium">
          Sign in to TUKUBI — The Caribbean Connected.
        </p>
      </div>

      {authMode === 'magic_link' ? (
        <MagicLinkForm variant="daylight" onBackToPassword={() => setAuthMode('password')} />
      ) : (
        <form
          onSubmit={handlePasswordSubmit}
          className="space-y-4"
          noValidate
          aria-describedby={errorMessage ? 'signin-error-banner' : undefined}
        >
          {/* Email / Phone Field */}
          <div className="space-y-1.5">
            <label htmlFor="signin-email" className="block text-xs font-semibold text-[#1E3354]">
              Email or phone
            </label>
            <div className="relative flex items-center">
              <Mail className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
              <input
                id="signin-email"
                name="email"
                type="text"
                required
                autoComplete="username email tel"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="you@example.com"
                aria-invalid={errorMessage ? 'true' : 'false'}
                className="w-full min-h-[46px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-4 py-3 text-sm text-[#0B1B3B] placeholder-[#64748B] transition-all focus:outline-none"
              />
            </div>
          </div>

          {/* Password Field */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="signin-password" className="block text-xs font-semibold text-[#1E3354]">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-[#0E7490] hover:text-[#C2410C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] rounded-md px-1"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative flex items-center">
              <Lock className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
              <input
                id="signin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="••••••••••••"
                aria-invalid={errorMessage ? 'true' : 'false'}
                className="w-full min-h-[46px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-11 py-3 text-sm text-[#0B1B3B] placeholder-[#64748B] tracking-widest transition-all focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3.5 text-[#475569] hover:text-[#0B1B3B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] rounded-lg p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Remember Me & Magic Link Switcher */}
          <div className="flex items-center justify-between pt-0.5">
            <label className="flex items-center gap-2 cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-[#94A3B8] bg-white text-[#00A892] accent-[#00A892] focus:ring-[#0EA5E9]/30 cursor-pointer"
              />
              <span className="text-xs text-[#334155] group-hover:text-[#0B1B3B] transition-colors font-medium">
                Remember me
              </span>
            </label>

            <button
              type="button"
              onClick={() => setAuthMode('magic_link')}
              className="text-xs font-semibold text-[#0E7490] hover:text-[#C2410C] transition-colors underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] rounded-md px-1 cursor-pointer"
            >
              Email magic link
            </button>
          </div>

          {/* Error Message with WCAG live region */}
          {errorMessage && (
            <div
              id="signin-error-banner"
              role="alert"
              aria-live="polite"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2.5 animate-fadeIn"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600" />
              <span className="leading-snug font-medium">{errorMessage}</span>
            </div>
          )}

          {/* Sign In CTA Button — Vibrant Caribbean Sunrise Coral to Golden Hour */}
          <button
            type="submit"
            disabled={isPending}
            className="w-full min-h-[48px] py-3.5 px-4 rounded-xl text-sm font-extrabold tracking-wide text-[#0B1B3B] bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] hover:brightness-[1.04] shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1B3B] focus-visible:ring-offset-2 cursor-pointer mt-2"
          >
            {isPending ? (
              <>
                <span className="w-4 h-4 border-2 border-[#0B1B3B] border-t-transparent rounded-full animate-spin" />
                <span>SIGNING IN…</span>
              </>
            ) : (
              <>
                <span>SIGN IN</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </>
            )}
          </button>
        </form>
      )}

      {/* Social Logins Divider */}
      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[#E2E8F0]" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-[#FFFDF9] px-3 text-[#64748B] font-semibold tracking-widest text-[11px]">
            OR
          </span>
        </div>
      </div>

      {/* Social OAuth Buttons */}
      <SocialAuthButtons variant="daylight" onError={(err) => setErrorMessage(err)} />

      {/* Create Account Link */}
      <div className="mt-6 text-center space-y-3">
        <p className="text-xs text-[#475569] font-medium">
          Don&apos;t have an account?{' '}
          <Link
            href="/signup"
            className="font-bold text-[#0E7490] hover:text-[#C2410C] hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] rounded-md px-1 transition-colors"
          >
            Create your account
          </Link>
        </p>
        <p className="text-xs text-[#475569]">
          <Link
            href="/download"
            className="inline-flex items-center gap-1.5 font-semibold text-[#0B1B3B] bg-[#00C2A8]/15 hover:bg-[#00C2A8]/25 border border-[#00C2A8]/40 rounded-full px-4 py-2 transition-colors min-h-[38px]"
          >
            Get TUKUBI App (Android APK or PWA)
          </Link>
        </p>
      </div>
    </div>
  );
}
