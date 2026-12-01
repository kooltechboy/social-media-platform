'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowLeft, CheckCircle2, AlertCircle, KeyRound } from 'lucide-react';
import { GatewayShell } from '../../components/gateway/GatewayShell';
import { GatewayCard } from '../../components/gateway/GatewayCard';
import { requestPasswordResetAction } from '../../lib/auth/recovery-actions';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    setError(null);

    const res = await requestPasswordResetAction(email.trim());
    setLoading(false);

    if (res.error) {
      setError(res.error);
    } else {
      setSent(true);
    }
  };

  return (
    <GatewayShell>
      <GatewayCard>
        {sent ? (
          <div className="text-center space-y-4 py-4 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-600">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="font-serif text-2xl font-bold text-[#0B1B3B] tracking-tight">
                Recovery email sent
              </h2>
              <p className="text-xs text-[#3B5278] max-w-sm mx-auto leading-relaxed">
                If an account exists for{' '}
                <span className="text-[#0E7490] font-semibold">{email}</span>, you will receive
                password reset instructions shortly.
              </p>
            </div>

            <div className="pt-4 flex flex-col gap-2.5">
              <Link
                href="/login"
                className="w-full min-h-[46px] py-3 px-4 rounded-xl font-bold text-sm bg-[#0B1B3B] hover:bg-[#13294B] text-white transition-colors text-center flex items-center justify-center"
              >
                Return to sign in
              </Link>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="text-xs text-[#475569] hover:text-[#0B1B3B] transition-colors cursor-pointer"
              >
                Try another email
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[#0EA5E9]/12 border border-[#0EA5E9]/30 flex items-center justify-center text-[#0284C7] mb-3">
                <KeyRound className="w-5 h-5" />
              </div>
              <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight">
                Reset your password
              </h2>
              <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
                Enter your verified email address and we&apos;ll send you a secure link to reset your account credentials.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="recovery-email" className="block text-xs font-semibold text-[#1E3354]">
                  Email address
                </label>
                <div className="relative flex items-center">
                  <Mail className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
                  <input
                    id="recovery-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[46px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-4 py-3 text-sm text-[#0B1B3B] placeholder-[#64748B] focus:outline-none transition-all"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 animate-fadeIn"
                >
                  <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !email.trim()}
                className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <span className="w-4 h-4 border-2 border-[#0B1B3B] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <span>SEND RESET LINK</span>
                )}
              </button>
            </form>

            <div className="pt-2 text-center border-t border-[#E2E8F0]">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-xs text-[#3B5278] hover:text-[#0B1B3B] transition-colors font-semibold"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </Link>
            </div>
          </div>
        )}
      </GatewayCard>
    </GatewayShell>
  );
}
