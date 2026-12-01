'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Eye, EyeOff, CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';
import { GatewayShell } from '../../components/gateway/GatewayShell';
import { GatewayCard } from '../../components/gateway/GatewayCard';
import { updatePasswordAction } from '../../lib/auth/recovery-actions';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError(null);

    const res = await updatePasswordAction(password);
    setLoading(false);

    if (res.error) {
      setError(res.error);
    } else {
      setSuccess(true);
      setTimeout(() => {
        router.push('/');
      }, 2500);
    }
  };

  return (
    <GatewayShell>
      <GatewayCard>
        {success ? (
          <div className="text-center space-y-4 py-4 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-600">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="font-serif text-2xl font-bold text-[#0B1B3B] tracking-tight">
                Password updated
              </h2>
              <p className="text-xs text-[#3B5278] max-w-sm mx-auto leading-relaxed">
                Your password has been changed successfully. Redirecting you to your Caribbean home…
              </p>
            </div>

            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center justify-center px-6 py-2.5 rounded-xl font-bold text-xs bg-[#0B1B3B] text-white hover:bg-[#13294B] transition-colors"
              >
                Go to Home Now
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[#FF7A59]/12 border border-[#FF7A59]/30 flex items-center justify-center text-[#D9482B] mb-3">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight">
                Choose new password
              </h2>
              <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
                Enter your new password below. Make sure it is at least 8 characters long.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="new-password" className="block text-xs font-semibold text-[#1E3354]">
                  New password
                </label>
                <div className="relative flex items-center">
                  <Lock className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full min-h-[46px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-11 py-3 text-sm text-[#0B1B3B] placeholder-[#64748B] focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 text-[#475569] hover:text-[#0B1B3B] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="confirm-password" className="block text-xs font-semibold text-[#1E3354]">
                  Confirm new password
                </label>
                <div className="relative flex items-center">
                  <Lock className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
                  <input
                    id="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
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
                disabled={loading || !password}
                className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading ? (
                  <span className="w-4 h-4 border-2 border-[#0B1B3B] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <span>UPDATE PASSWORD</span>
                )}
              </button>
            </form>
          </div>
        )}
      </GatewayCard>
    </GatewayShell>
  );
}
